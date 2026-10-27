import { branchSHA, checks, createPromotion, findPromotion, getRequest, mergeRequest } from './providers.js';
import { schedule, transition } from './store.js';

const terminal = new Set(['done', 'failed', 'stopped', 'needs_confirmation']);
const NO_CI_GRACE_MS = 5 * 60_000;
// Runs created before production branch detection always promoted to prd.
export const prodOf = run => run.prod_branch || 'prd';

// Provider merge states that clear on their own; the desktop engine keeps waiting through them too.
const SETTLING = new Set(['unknown', 'checking', 'unchecked', 'preparing', 'approvals_syncing', 'ci_still_running', 'ci_must_pass', 'draft_status']);

// A reason the request can never merge as it stands, or null when it may merge once checks settle.
export function blocker(item) {
  if (item.draft) return 'This request is a draft. Mark it ready on the provider first.';
  if (item.mergeable !== false || SETTLING.has(item.mergeStatus) || item.mergeStatus === 'blocked') return null;
  return `The provider cannot merge this request (${item.mergeStatus || 'blocked'}).`;
}

export function gate(item, check) {
  const reason = blocker(item);
  if (reason) return reason;
  if (check.state === 'failed') return 'A required check failed. Fix it and push a new commit.';
  if (check.state === 'manual') return 'A manual pipeline action is waiting on the provider.';
  if (check.state === 'skipped') return 'The pipeline was skipped. Verify the provider checks before shipping.';
  if (check.state === 'pending') return 'waiting';
  // Like the desktop engine, a mergeable request with no pipeline merges at once. Otherwise missing
  // checks come before the settling states so a pipeline that never starts still times out.
  if (check.state === 'missing') return item.mergeable === true ? null : 'missing';
  // GitHub reports "blocked" both while required checks run and when an approval is missing.
  if (item.mergeStatus === 'blocked') return 'The provider blocks this merge. It needs an approval or a required check.';
  if (item.mergeable == null || SETTLING.has(item.mergeStatus)) return 'waiting';
  return null;
}

export function makeEngine(ctx) {
  const busy = new Set();
  async function process(run) {
    if (terminal.has(run.state) || busy.has(run.id)) return;
    busy.add(run.id);
    try {
      await advance(ctx, run);
    } catch (error) {
      const message = error.status === 401 || error.status === 403
        ? `Authorization lost. ${error.message} Reconnect the shipping account.`
        : `Could not verify or advance the run: ${error.message}`;
      transition(ctx.db, run.id, 'failed', message, { outcome: 'failed', error: message });
    } finally { busy.delete(run.id); }
  }
  async function due() {
    const rows = ctx.db.prepare("SELECT * FROM runs WHERE state NOT IN ('done','failed','stopped','needs_confirmation') AND next_check_at<=? ORDER BY next_check_at LIMIT 20").all(Date.now());
    await Promise.all(rows.map(process));
  }
  return { process, due };
}

async function advance(ctx, run) {
  const { db } = ctx;
  const owner = run.started_by;
  if (run.stop_requested) {
    transition(db, run.id, 'stopped', 'Stopped before the next provider action. Any merge already accepted by the provider remains in place.', { outcome: 'stopped' });
    return;
  }
  if (run.state === 'waiting_source' || run.state === 'merging_target') {
    const item = await getRequest(ctx, owner, run.provider, run.repo, run.number);
    if (item.merged) {
      if (run.state === 'waiting_source') return confirm(ctx, run, 'The request was merged outside this run. Review the current dev branch before promoting.');
      const current = await branchSHA(ctx, owner, run.provider, run.repo, run.target);
      const sha = run.merged_sha || item.mergeCommitSHA || current;
      if (current !== sha) return confirm(ctx, run, `${run.target} moved after the request merged. Review its current head.`);
      transition(db, run.id, 'waiting_target', `Merged into ${run.target}. Waiting for its checks.`,
        { merged_sha: sha, expected_dev_sha: run.destination === 'prod' ? sha : null, no_ci_since: null });
      return;
    }
    if (item.state !== 'open' && item.state !== 'opened') return fail(ctx, run, 'The request was closed before it could merge.');
    if (item.source !== run.source || item.target !== run.target || item.headSHA !== run.head_sha)
      return confirm(ctx, run, 'The source, target, or head commit changed. Review the request and start a new run.');
    if (run.state === 'merging_target') {
      // An earlier merge response may have been lost. The provider state above is checked first.
      if (uncertainTooLong(ctx, run)) return fail(ctx, run, `Could not confirm whether the provider accepted the merge into ${run.target}. Inspect the request on the provider before starting another run.`);
      schedule(db, run.id, 15_000);
      return;
    }
    const check = await checks(ctx, owner, run.provider, run.repo, run.head_sha);
    const reason = gate(item, check);
    if (reason === 'waiting' || reason === 'missing') {
      if (reason === 'missing' && !stillWaitingForCI(ctx, run)) return fail(ctx, run, 'Source checks have not appeared yet. Verification timed out; inspect the provider.');
      schedule(db, run.id);
      return;
    }
    if (reason) return fail(ctx, run, reason);
    if (run.destination === 'prod') {
      const [devSHA, prodSHA] = await Promise.all(['dev', prodOf(run)].map(b => branchSHA(ctx, owner, run.provider, run.repo, b)));
      if (devSHA !== run.expected_dev_sha || prodSHA !== run.expected_prod_sha)
        return confirm(ctx, run, 'Dev or production changed since the preview. Review a new snapshot before shipping.');
    }
    if (stopBeforeAction(ctx, run)) return;
    transition(db, run.id, 'merging_target', `Checks passed. Requesting merge into ${run.target}.`);
    try {
      const result = await mergeRequest(ctx, owner, item, run.head_sha);
      const sha = result?.sha || result?.merge_commit_sha || await branchSHA(ctx, owner, run.provider, run.repo, run.target);
      transition(db, run.id, 'waiting_target', `Merged into ${run.target}. Waiting for its checks.`,
        { merged_sha: sha, expected_dev_sha: run.destination === 'prod' ? sha : null, no_ci_since: null });
    } catch (error) {
      // A network error can occur after the provider accepts the merge. Keep the run reconcilable.
      if (error.status && error.status < 500) throw error;
      schedule(db, run.id, 15_000);
    }
    return;
  }

  if (run.state === 'waiting_target') {
    const current = await branchSHA(ctx, owner, run.provider, run.repo, run.target);
    if (current !== run.merged_sha) return confirm(ctx, run, `${run.target} moved after the merge. Review the new branch head before continuing.`);
    const check = await checks(ctx, owner, run.provider, run.repo, current);
    if (['failed','manual','skipped'].includes(check.state)) return fail(ctx, run, `${run.target} checks are ${check.state}. The merge remains on ${run.target}; inspect the provider.`);
    // A branch with no pipeline moves on after the grace period, as in the desktop engine.
    if (check.state === 'missing' && stillWaitingForCI(ctx, run)) return;
    if (check.state === 'pending') return schedule(db, run.id);
    const verified = check.state === 'missing' ? 'no pipeline ran' : 'checks passed';
    if (run.destination !== 'prod') {
      transition(db, run.id, 'done', `Merged into ${run.target}; ${verified}.`, { outcome: 'merged' });
      return;
    }
    const devSHA = await branchSHA(ctx, owner, run.provider, run.repo, 'dev');
    if (devSHA !== run.expected_dev_sha) return confirm(ctx, run, 'Dev changed since the production preview. Review and confirm the new snapshot.');
    transition(db, run.id, 'creating_promotion', `On dev; ${verified}. Preparing the production promotion.`);
    run = db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
  }

  if (run.state === 'creating_promotion') {
    const devSHA = await branchSHA(ctx, owner, run.provider, run.repo, 'dev');
    const prodSHA = await branchSHA(ctx, owner, run.provider, run.repo, prodOf(run));
    if (devSHA !== run.expected_dev_sha || prodSHA !== run.expected_prod_sha)
      return confirm(ctx, run, 'Dev or production changed since confirmation. Review a fresh production preview.');
    if (stopBeforeAction(ctx, run)) return;
    let promotion = await findPromotion(ctx, owner, run.provider, run.repo, run.id, prodOf(run));
    if (!promotion) {
      if (stopBeforeAction(ctx, run)) return;
      try { promotion = await createPromotion(ctx, owner, run.provider, run.repo, `Promote dev to ${prodOf(run)} [Weaver ${run.id}]`, prodOf(run)); }
      catch (error) {
        if (error.status && error.status < 500) throw error;
        schedule(db, run.id, 15_000);
        return;
      }
    }
    if (promotion.headSHA !== devSHA) return confirm(ctx, run, 'The promotion head changed. Review it before shipping.');
    transition(db, run.id, 'waiting_promotion', `Promotion #${promotion.number} is open. Waiting for its checks.`, { promotion_number: promotion.number, promotion_sha: promotion.headSHA });
    return;
  }

  if (run.state === 'waiting_promotion' || run.state === 'merging_prod') {
    const promotion = await getRequest(ctx, owner, run.provider, run.repo, run.promotion_number);
    if (promotion.merged) {
      const sha = await branchSHA(ctx, owner, run.provider, run.repo, prodOf(run));
      transition(db, run.id, 'waiting_prod', `Merged into ${prodOf(run)}. Waiting for its checks.`, { promotion_sha: sha, no_ci_since: null });
      return;
    }
    if (promotion.headSHA !== run.expected_dev_sha || promotion.target !== prodOf(run) || promotion.source !== 'dev')
      return confirm(ctx, run, 'The production promotion changed. Review it again.');
    if (run.state === 'merging_prod') {
      if (uncertainTooLong(ctx, run)) return fail(ctx, run, 'Could not confirm whether the provider accepted the production merge. Inspect the promotion on the provider.');
      return schedule(db, run.id, 15_000);
    }
    const devSHA = await branchSHA(ctx, owner, run.provider, run.repo, 'dev');
    const prodSHA = await branchSHA(ctx, owner, run.provider, run.repo, prodOf(run));
    if (devSHA !== run.expected_dev_sha || prodSHA !== run.expected_prod_sha)
      return confirm(ctx, run, 'Dev or production changed since confirmation. Review a fresh production preview.');
    const check = await checks(ctx, owner, run.provider, run.repo, promotion.headSHA);
    const reason = gate(promotion, check);
    if (reason === 'waiting' || reason === 'missing') return schedule(db, run.id);
    if (reason) return fail(ctx, run, reason);
    if (stopBeforeAction(ctx, run)) return;
    transition(db, run.id, 'merging_prod', 'Promotion checks passed. Requesting the production merge.');
    try {
      await mergeRequest(ctx, owner, promotion, promotion.headSHA);
      const sha = await branchSHA(ctx, owner, run.provider, run.repo, prodOf(run));
      transition(db, run.id, 'waiting_prod', `Merged into ${prodOf(run)}. Waiting for its checks.`, { promotion_sha: sha, no_ci_since: null });
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      schedule(db, run.id, 15_000);
    }
    return;
  }

  if (run.state === 'waiting_prod') {
    const current = await branchSHA(ctx, owner, run.provider, run.repo, prodOf(run));
    if (current !== run.promotion_sha) return confirm(ctx, run, `${prodOf(run)} moved after the merge. Verify its current head.`);
    const check = await checks(ctx, owner, run.provider, run.repo, current);
    if (['failed','manual','skipped'].includes(check.state)) return fail(ctx, run, `${prodOf(run)} checks are ${check.state}. The merge remains on ${prodOf(run)}; inspect the provider.`);
    if (check.state === 'missing' && stillWaitingForCI(ctx, run)) return;
    if (check.state === 'pending') return schedule(db, run.id);
    transition(db, run.id, 'done', `Live on ${prodOf(run)}; ${check.state === 'missing' ? 'no pipeline ran' : 'checks passed'}.`, { outcome: 'live_prod' });
  }
}

// Reschedules and returns true until checks have been missing for the whole grace period.
function stillWaitingForCI(ctx, run) {
  const since = run.no_ci_since || Date.now();
  if (Date.now() - since > NO_CI_GRACE_MS) return false;
  ctx.db.prepare('UPDATE runs SET no_ci_since=? WHERE id=?').run(since, run.id);
  schedule(ctx.db, run.id);
  return true;
}

function fail(ctx, run, message) { transition(ctx.db, run.id, 'failed', message, { outcome: 'failed', error: message }); }
function confirm(ctx, run, message) { transition(ctx.db, run.id, 'needs_confirmation', message, { outcome: 'needs_confirmation', error: message }); }
function stopBeforeAction(ctx, run) {
  if (!ctx.db.prepare('SELECT stop_requested FROM runs WHERE id=?').get(run.id)?.stop_requested) return false;
  transition(ctx.db, run.id, 'stopped', 'Stopped before the next provider action. Earlier merges remain in place.', { outcome: 'stopped' });
  return true;
}
function uncertainTooLong(ctx, run) {
  const event = ctx.db.prepare('SELECT at FROM run_events WHERE run_id=? AND state=? ORDER BY id DESC LIMIT 1').get(run.id, run.state);
  return event && Date.now() - event.at > 120_000;
}
