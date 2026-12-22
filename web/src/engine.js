import { branchSHA, checks, createPromotion, findPromotion, getRequest, mergeRequest, usesChecks } from './providers.js';
import { schedule, transition } from './store.js';

const terminal = new Set(['done', 'failed', 'stopped', 'needs_confirmation']);
const NO_CI_GRACE_MS = 5 * 60_000;

const cannotMerge = item => `The provider cannot merge this request (${item.mergeStatus || 'blocked'}).`;
/** The provider refuses, but maybe only because required checks have not finished. */
export const heldByChecks = (item, check) => ['blocked', 'ci_must_pass'].includes(item.mergeStatus) && ['pending', 'missing'].includes(check.state);

export function gate(item, check) {
  if (item.draft) return 'This request is a draft. Mark it ready on the provider first.';
  if (check.state === 'failed') return 'A required check failed. Fix it and push a new commit.';
  // The provider has the last word on whether these stand in the way.
  if (item.mergeable === true && ['manual', 'skipped'].includes(check.state)) return null;
  if (check.state === 'manual') return 'A manual pipeline action is waiting on the provider.';
  if (check.state === 'skipped') return 'The pipeline was skipped. Verify the provider checks before shipping.';
  if (item.mergeable === false && !heldByChecks(item, check)) return cannotMerge(item);
  if (item.mergeable == null || check.state === 'pending') return 'waiting';
  if (check.state === 'missing') return 'missing';
  return null;
}

/** `ended` hears about each run that reached its end by itself. */
export function makeEngine(ctx, ended = () => {}) {
  const busy = new Set(), misses = new Map();
  async function process(run) {
    if (terminal.has(run.state) || busy.has(run.id)) return;
    busy.add(run.id);
    try {
      await advance(ctx, run);
      misses.delete(run.id);
    } catch (error) {
      // Busy, unreachable, or still working out whether it can merge: try again before giving up.
      const missed = (misses.get(run.id) || 0) + 1;
      if (missed < 10 && (!error.status || error.status >= 500 || [405, 429].includes(error.status))) {
        if (!error.status) console.error(error);
        misses.set(run.id, missed);
        return schedule(ctx.db, run.id);
      }
      misses.delete(run.id);
      const message = error.reconnect ? error.message : error.status === 401 || error.status === 403
        ? `Authorization lost. ${error.message} Reconnect the shipping account.`
        : `Could not verify or advance the run: ${error.message}`;
      transition(ctx.db, run.id, 'failed', message, { outcome: 'failed', error: message });
    } finally {
      busy.delete(run.id);
      const after = ctx.db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
      if (terminal.has(after.state)) await Promise.resolve(ended(after)).catch(console.error);
    }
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
      if (run.state === 'waiting_source' && run.destination === 'prod') return confirm(ctx, run, `The request was merged outside this run. Review ${run.target} on the provider.`);
      const current = await branchSHA(ctx, owner, run.provider, run.repo, run.target);
      const sha = run.merged_sha || item.mergeCommitSHA || current;
      if (run.destination === 'prod' && current !== sha) return confirm(ctx, run, `${run.target} moved after the request merged. Review its current head.`);
      transition(db, run.id, 'waiting_target', `Merged into ${run.target}. Waiting for its checks.`,
        { merged_sha: sha, expected_dev_sha: run.destination === 'prod' ? sha : null, no_ci_since: null });
      return;
    }
    if (item.state !== 'open' && item.state !== 'opened') return fail(ctx, run, 'The request was closed before it could merge.');
    if (item.source !== run.source || item.target !== run.target || item.headSHA !== run.head_sha)
      return confirm(ctx, run, 'The source, target, or head commit changed. Review the request and start a new run.');
    if (run.state === 'merging_target') {
      // An earlier merge response may have been lost. The provider state above is checked first.
      if (uncertainTooLong(ctx, run)) return fail(ctx, run, 'Could not confirm whether the provider accepted the merge. Inspect the request on the provider before starting another run.');
      schedule(db, run.id, 15_000);
      return;
    }
    const check = await look(ctx, run, run.head_sha);
    if (await notReady(ctx, run, item, check)) return;
    if (run.destination === 'prod') {
      const [devSHA, prodSHA] = await Promise.all([run.target, run.promote_to].map(b => branchSHA(ctx, owner, run.provider, run.repo, b)));
      if (devSHA !== run.expected_dev_sha || prodSHA !== run.expected_prod_sha)
        return confirm(ctx, run, `${run.target} or ${run.promote_to} changed since the preview. Review it again before shipping.`);
    }
    if (stopBeforeAction(ctx, run)) return;
    transition(db, run.id, 'merging_target', `Checks passed. Requesting merge into ${run.target}.`);
    try {
      const result = await mergeRequest(ctx, owner, item, run.head_sha);
      const sha = result?.sha || await branchSHA(ctx, owner, run.provider, run.repo, run.target);
      transition(db, run.id, 'waiting_target', `Merged into ${run.target}. Waiting for its checks.`,
        { merged_sha: sha, expected_dev_sha: run.destination === 'prod' ? sha : null, no_ci_since: null });
    } catch (error) {
      // A network error can occur after the provider accepts the merge. Keep the run reconcilable.
      if (error.status && error.status < 500) {
        // Refused for now, so nothing merged: go back to where a retry starts from.
        if ([405, 429].includes(error.status)) transition(db, run.id, 'waiting_source', `Not merged yet: ${error.message}. Trying again.`);
        throw error;
      }
      schedule(db, run.id, 15_000);
    }
    return;
  }

  if (run.state === 'waiting_target' && run.destination === 'dev') return settle(ctx, run, run.target, run.merged_sha, 'merged_dev');
  if (run.state === 'waiting_target') {
    const current = await branchSHA(ctx, owner, run.provider, run.repo, run.target);
    if (current !== run.merged_sha) return confirm(ctx, run, `${run.target} moved after the merge. Review the new branch head before continuing.`);
    const check = await look(ctx, run, current);
    if (['failed','manual','skipped'].includes(check.state)) return fail(ctx, run, `${run.target} checks are ${check.state}. The merge remains on ${run.target}; inspect the provider.`);
    const unchecked = check.state === 'missing';
    if (unchecked && !await runsWithoutChecks(ctx, run, run.target, 'push')) return waitForCI(ctx, run, `${run.target} checks have not appeared yet.`);
    if (check.state === 'pending') return schedule(db, run.id);
    const devSHA = await branchSHA(ctx, owner, run.provider, run.repo, run.target);
    if (devSHA !== run.expected_dev_sha) return confirm(ctx, run, `${run.target} changed since the preview. Review it again before continuing.`);
    transition(db, run.id, 'creating_promotion', `${run.target} ${unchecked ? 'has no checks' : 'checks passed'}. Opening the request into ${run.promote_to}.`);
    run = db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
  }

  if (run.state === 'creating_promotion') {
    const devSHA = await branchSHA(ctx, owner, run.provider, run.repo, run.target);
    const prodSHA = await branchSHA(ctx, owner, run.provider, run.repo, run.promote_to);
    if (devSHA !== run.expected_dev_sha || prodSHA !== run.expected_prod_sha)
      return confirm(ctx, run, `${run.target} or ${run.promote_to} changed since you confirmed. Review it again.`);
    if (stopBeforeAction(ctx, run)) return;
    let promotion = await findPromotion(ctx, owner, run);
    if (!promotion) {
      if (stopBeforeAction(ctx, run)) return;
      try { promotion = await createPromotion(ctx, owner, run); }
      catch (error) {
        if (error.status && error.status < 500) throw error;
        schedule(db, run.id, 15_000);
        return;
      }
    }
    if (promotion.headSHA !== devSHA) return confirm(ctx, run, `${run.target} changed while its request was opening. Review it again.`);
    transition(db, run.id, 'waiting_promotion', `Request #${promotion.number} into ${run.promote_to} is open. Waiting for its checks.`, { promotion_number: promotion.number, promotion_sha: promotion.headSHA, no_ci_since: null });
    return;
  }

  if (run.state === 'waiting_promotion' || run.state === 'merging_prod') {
    const promotion = await getRequest(ctx, owner, run.provider, run.repo, run.promotion_number);
    if (promotion.merged) {
      const sha = await branchSHA(ctx, owner, run.provider, run.repo, run.promote_to);
      transition(db, run.id, 'waiting_prod', `Merged into ${run.promote_to}. Waiting for its checks.`, { promotion_sha: sha, no_ci_since: null });
      return;
    }
    if (promotion.headSHA !== run.expected_dev_sha || promotion.target !== run.promote_to || promotion.source !== run.target)
      return confirm(ctx, run, `The request into ${run.promote_to} changed. Review it again.`);
    if (run.state === 'merging_prod') {
      if (uncertainTooLong(ctx, run)) return fail(ctx, run, `Could not confirm whether the provider accepted the merge into ${run.promote_to}. Inspect it on the provider.`);
      return schedule(db, run.id, 15_000);
    }
    const devSHA = await branchSHA(ctx, owner, run.provider, run.repo, run.target);
    const prodSHA = await branchSHA(ctx, owner, run.provider, run.repo, run.promote_to);
    if (devSHA !== run.expected_dev_sha || prodSHA !== run.expected_prod_sha)
      return confirm(ctx, run, `${run.target} or ${run.promote_to} changed since you confirmed. Review it again.`);
    const check = await look(ctx, run, promotion.headSHA);
    if (await notReady(ctx, run, promotion, check)) return;
    if (stopBeforeAction(ctx, run)) return;
    transition(db, run.id, 'merging_prod', `Checks passed. Requesting merge into ${run.promote_to}.`);
    try {
      await mergeRequest(ctx, owner, promotion, promotion.headSHA);
      const sha = await branchSHA(ctx, owner, run.provider, run.repo, run.promote_to);
      transition(db, run.id, 'waiting_prod', `Merged into ${run.promote_to}. Waiting for its checks.`, { promotion_sha: sha, no_ci_since: null });
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      schedule(db, run.id, 15_000);
    }
    return;
  }

  if (run.state === 'waiting_prod') return settle(ctx, run, run.promote_to, run.promotion_sha, 'live_prod');
}

/** The last merge is in, and stays in: what its own commit's checks say decides how the run ends, not where the branch went since. */
async function settle(ctx, run, branch, sha, outcome) {
  const check = await look(ctx, run, sha);
  if (check.state === 'pending') return schedule(ctx.db, run.id);
  if (check.state === 'missing') return finishUnchecked(ctx, run, branch, outcome);
  const canceled = check.state === 'failed' && check.entries.filter(x => x.state === 'failed').every(x => /^cancell?ed$/.test(x.raw));
  if (check.state === 'failed' && !canceled) return fail(ctx, run, `Merged into ${branch}, but its checks failed.`);
  transition(ctx.db, run.id, 'done', `Merged into ${branch}${canceled ? '. Its checks were canceled, usually because a newer merge took over.'
    : check.state === 'manual' ? '. Its pipeline waits for someone to start a manual step.' : check.state === 'skipped' ? '. Its pipeline was skipped.' : '; checks passed.'}`, { outcome });
}

/** Reads the checks, and keeps them with the run so people can see what it is waiting for. */
async function look(ctx, run, sha) {
  const check = await checks(ctx, run.started_by, run.provider, run.repo, sha);
  ctx.db.prepare('UPDATE runs SET checks=? WHERE id=?').run(JSON.stringify(check.entries), run.id);
  return check;
}

/** Waits, stops or says nothing stands in the way. True means: not yet. */
async function notReady(ctx, run, item, check) {
  const reason = gate(item, check);
  if (!reason) return false;
  if (reason === 'waiting') schedule(ctx.db, run.id);
  else if (reason !== 'missing') fail(ctx, run, reason);
  // Ready according to the provider. Checks can be seconds late after a push, so look twice, then merge.
  else if (item.mergeable) {
    if (run.no_ci_since) return false;
    waitForCI(ctx, run, '', 10_000);
  }
  else if (!await runsWithoutChecks(ctx, run, item.target, 'request')) waitForCI(ctx, run, 'It needs checks to pass, and none have started.');
  else fail(ctx, run, cannotMerge(item));
  return true;
}

/** No checks have appeared, and none ever do here. Only said on the second look: they can be seconds late. */
async function runsWithoutChecks(ctx, run, branch, on) {
  return !!run.no_ci_since && !await usesChecks(ctx, run.started_by, run.provider, run.repo, branch, on);
}

// The merge is in. Checks that never come, such as ones that only run on requests, do not make it a failure.
async function finishUnchecked(ctx, run, branch, outcome) {
  const waited = run.no_ci_since && Date.now() - run.no_ci_since > NO_CI_GRACE_MS;
  if (!waited && !await runsWithoutChecks(ctx, run, branch, 'push')) return waitForCI(ctx, run);
  transition(ctx.db, run.id, 'done', `Merged into ${branch}. No checks ran on it.`, { outcome });
}

function waitForCI(ctx, run, message, delay) {
  const since = run.no_ci_since || Date.now();
  if (Date.now() - since > NO_CI_GRACE_MS) return fail(ctx, run, `${message} better-pr stopped waiting after 5 minutes.`);
  ctx.db.prepare('UPDATE runs SET no_ci_since=? WHERE id=?').run(since, run.id);
  schedule(ctx.db, run.id, delay);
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
