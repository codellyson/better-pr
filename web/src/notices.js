import { getDiscussion } from './discussion.js';
import { getRequest, openRequests } from './providers.js';
import { sendPush } from './webpush.js';

// Watches each person's repositories with their own account and tells them what others did.
// GitLab allows 100 calls a minute per person, and one look takes a call per group.
const EVERY_MS = 60_000;
// Someone with the app open asks for notices far more often than this.
const SEEN_MS = 5 * 60_000;
// Providers list things a little late, and clocks differ. The notice's id keeps an overlap from repeating it.
const OVERLAP_MS = 2 * 60_000;

const keyOf = item => `${item.provider}:${item.repo}:${item.number}`;
const markOf = item => `${item.repo.split('/').pop()} ${item.provider === 'gitlab' ? '!' : '#'}${item.number}`;
const noticeOn = (item, id, at, title, body) => ({ id: `${keyOf(item)}:${id}`, at, title: `${title} · ${markOf(item)}`, body: String(body || item.title).slice(0, 300),
  path: `/review/${item.provider}/${item.number}/${item.repo}` });

/** Teammates' requests that opened, or left draft, since the last look. */
export function newlyReady(items, before, mine) {
  return items.filter(x => !x.draft && !mine(x.provider, x.author) && (Date.parse(x.createdAt) > before.at - OVERLAP_MS || before.drafts.includes(keyOf(x))))
    .map(x => noticeOn(x, 'ready', Date.parse(x.updatedAt), `${x.author || 'Someone'} has a request to review`));
}

/** What other people said on one of this person's requests since the last look. */
export function saidOn(item, { threads, summaries }, since, mine) {
  const news = (at, who) => at && Date.parse(at) > since && !mine(item.provider, who?.login);
  return [...threads.flatMap(x => x.comments).filter(x => !x.pending && news(x.createdAt, x.author))
    .map(x => noticeOn(item, `comment:${x.id}`, Date.parse(x.createdAt), `${x.author?.login || 'Someone'} commented`, x.body)),
  ...summaries.filter(x => news(x.submittedAt, x.author))
    .map(x => noticeOn(item, `review:${x.id}:${x.submittedAt}`, Date.parse(x.submittedAt), `${x.author?.login || 'Someone'} ${{ approved: 'approved', changes_requested: 'asked for changes' }[x.state] || 'reviewed'}`, x.body))];
}

export function makeWatcher(ctx, retryMs = 2_000) {
  const { db } = ctx, looking = new Set();
  // Whoever has the app open now, or a signed-in browser to push to.
  const WATCHED = `(w.seen_at>? OR EXISTS (SELECT 1 FROM push_subscriptions p JOIN sessions s ON s.token_hash=p.session_hash WHERE p.member_id=w.member_id AND s.expires_at>?))`;

  async function tell(memberId, found) {
    const fresh = found.filter(x => db.prepare('INSERT OR IGNORE INTO notices(member_id,id,at,found_at,title,body,path) VALUES(?,?,?,?,?,?,?)')
      .run(memberId, x.id, x.at, Date.now(), x.title, x.body, x.path).changes).sort((a, b) => a.at - b.at);
    if (!fresh.length) return;
    db.prepare('DELETE FROM notices WHERE member_id=? AND id NOT IN (SELECT id FROM notices WHERE member_id=? ORDER BY found_at DESC, at DESC LIMIT 200)').run(memberId, memberId);
    const messages = fresh.length > 3 ? [{ id: fresh.at(-1).id, title: `${fresh.length} updates in better-pr`, body: fresh.map(x => x.title).join('\n').slice(0, 600), path: '/' }] : fresh;
    await push(memberId, messages);
  }

  async function push(memberId, messages, endpoint) {
    const to = db.prepare(`SELECT p.* FROM push_subscriptions p JOIN sessions s ON s.token_hash=p.session_hash WHERE p.member_id=? AND s.expires_at>?`).all(memberId, Date.now())
      .filter(x => !endpoint || x.endpoint === endpoint);
    await Promise.all(to.map(async subscription => {
      for (const { id, title, body, path } of messages) {
        let status = 0;
        // A push service that is busy or slow to answer gets three tries: a lost notification is never sent again.
        for (let tries = 0; tries < 3 && (!status || status === 429 || status >= 500); tries++) {
          if (tries) await new Promise(done => setTimeout(done, tries * retryMs));
          status = await sendPush(ctx, subscription, { id, title, body, path }).catch(error => (console.error('Push failed:', error), 0));
        }
        if (status === 404 || status === 410) return db.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').run(subscription.endpoint);
        if (status >= 400) console.error(`Push service answered ${status}`);
      }
    }));
  }

  async function look(memberId) {
    if (looking.has(memberId)) return;
    looking.add(memberId);
    try {
      const startedAt = Date.now();
      db.prepare('UPDATE watchers SET looked_at=? WHERE member_id=?').run(startedAt, memberId);
      const logins = new Map(db.prepare('SELECT provider,login FROM identities WHERE member_id=?').all(memberId).map(x => [x.provider, x.login]));
      const mine = (provider, login) => logins.get(provider) === login;
      const follows = db.prepare('SELECT provider,path FROM follows WHERE member_id=?').all(memberId);
      const parts = await Promise.all([...logins.keys()].map(provider => openRequests(ctx, memberId, provider, follows.filter(x => x.provider === provider).map(x => x.path))));
      const items = parts.flatMap(x => x.items), open = new Map(items.map(x => [keyOf(x), x]));
      const failed = new Set(parts.flatMap(x => x.errors).map(x => `${x.provider}:${x.repo}`)), followed = new Set(follows.map(x => `${x.provider}:${x.path}`));
      // A repository that could not be read this time keeps what was known about it.
      const unread = key => failed.has(key.slice(0, key.lastIndexOf(':')));
      const before = JSON.parse(db.prepare('SELECT known FROM watchers WHERE member_id=?').get(memberId)?.known || 'null');
      const kept = {};
      if (before) {
        const onMine = await Promise.all(Object.entries(before.mine).map(async ([key, item]) => {
          const now = open.get(key);
          if (unread(key) || now?.updatedAt === item.updatedAt || !followed.has(key.slice(0, key.lastIndexOf(':')))) return [];
          try {
            const said = saidOn(item, await getDiscussion(ctx, memberId, item.provider, item.repo, item.number), before.at - OVERLAP_MS, mine);
            // Gone from the list: merged or closed, unless better-pr did it, which its run already tells.
            if (now || db.prepare('SELECT 1 FROM runs WHERE provider=? AND repo=? AND number=? AND merged_sha IS NOT NULL').get(item.provider, item.repo, item.number)) return said;
            const { merged, state } = await getRequest(ctx, memberId, item.provider, item.repo, item.number);
            const ending = merged ? 'Merged' : state === 'closed' ? 'Closed' : null;
            return ending ? [...said, noticeOn(item, `${ending}:${item.updatedAt}`, startedAt, ending)] : said;
          } catch (error) {
            // Gone for this person, or only busy: the next look asks about the same change again.
            if (![403, 404].includes(error.status)) kept[key] = item;
            return [];
          }
        }));
        await tell(memberId, [...newlyReady(items, before, mine), ...onMine.flat()]);
      }
      const known = {
        // Whatever was missed on a request that is asked about again must still count as new then.
        at: Object.keys(kept).length ? before.at : startedAt,
        drafts: [...items.filter(x => x.draft).map(keyOf), ...(before?.drafts || []).filter(unread)],
        mine: { ...Object.fromEntries(Object.entries(before?.mine || {}).filter(([key]) => unread(key))),
          ...Object.fromEntries(items.filter(x => mine(x.provider, x.author)).map(({ provider, repo, number, title, updatedAt }) => [keyOf({ provider, repo, number }), { provider, repo, number, title, updatedAt }])), ...kept },
      };
      db.prepare('UPDATE watchers SET known=? WHERE member_id=?').run(JSON.stringify(known), memberId);
    } finally { looking.delete(memberId); }
  }

  return {
    push,
    seen(memberId) {
      db.prepare('INSERT INTO watchers(member_id,seen_at,looked_at) VALUES(?,?,0) ON CONFLICT(member_id) DO UPDATE SET seen_at=excluded.seen_at').run(memberId, Date.now());
    },
    /** A webhook said something changed there: look now. */
    changed(provider, repo) {
      db.prepare('UPDATE watchers SET looked_at=0 WHERE member_id IN (SELECT member_id FROM follows WHERE provider=? AND path=?)').run(provider, repo);
    },
    /** This person closed it here, which is no news to them. */
    forget(memberId, item) {
      const known = JSON.parse(db.prepare('SELECT known FROM watchers WHERE member_id=?').get(memberId)?.known || 'null');
      if (!known) return;
      delete known.mine[keyOf(item)];
      db.prepare('UPDATE watchers SET known=? WHERE member_id=?').run(JSON.stringify(known), memberId);
    },
    /** A merge better-pr was doing has ended, for the person who started it. */
    ended(run) {
      if (run.state === 'stopped') return;
      const done = run.state === 'done', into = run.outcome === 'live_prod' ? run.promote_to : run.target;
      return tell(run.started_by, [noticeOn(run, `run:${run.id}:${run.updated_at}`, run.updated_at,
        done ? `Merged into ${into}` : run.merged_sha ? `Merged into ${run.target}, needs a look` : 'Did not merge',
        done ? run.title : run.error || db.prepare('SELECT message FROM run_events WHERE run_id=? ORDER BY id DESC').get(run.id)?.message)]);
    },
    async due() {
      const now = Date.now();
      const rows = db.prepare(`SELECT w.member_id FROM watchers w WHERE w.looked_at<=? AND ${WATCHED} ORDER BY w.looked_at LIMIT 20`).all(now - EVERY_MS, now - SEEN_MS, now);
      await Promise.all(rows.map(x => look(x.member_id).catch(error => console.error('Looking for news failed:', error))));
    },
    nextDue() {
      const now = Date.now(), at = db.prepare(`SELECT MIN(w.looked_at) AS at FROM watchers w WHERE ${WATCHED}`).get(now - SEEN_MS, now)?.at;
      return at == null ? null : at + EVERY_MS;
    },
  };
}
