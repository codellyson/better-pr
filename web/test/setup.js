import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';
import { startFakeGitLab } from './fake-gitlab.js';

export async function setup(t, options) {
  const gitlab = await startFakeGitLab(options);
  const db = openDatabase(':memory:');
  let app;
  const server = createServer((req, res) => app.handle(req, res));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const base = `http://localhost:${server.address().port}`;
  app = createApp({ db, staticFile(res, name) { res.writeHead(200); res.end(name); }, defer() {}, env: { BASE_URL: base, GITLAB_URL: gitlab.url,
    TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', GITLAB_CLIENT_ID: 'id', GITLAB_CLIENT_SECRET: 'secret' } });
  t.after(() => { server.close(); gitlab.close(); });

  // Follows a sign-in the way a browser does: to the provider and back, carrying the state cookie.
  async function browse(url, cookie) {
    const provider = await fetch(url, { redirect: 'manual' });
    return fetch(provider.headers.get('location'), { redirect: 'manual', headers: { Cookie: cookie } });
  }
  async function startWeb(cookie = '', returnTo = '') {
    const start = await fetch(`${base}/auth/start`, { method: 'POST', headers: { Origin: base, Cookie: cookie }, body: JSON.stringify({ provider: 'gitlab', returnTo }) });
    return browse((await start.json()).url, [start.headers.getSetCookie()[0].split(';')[0], cookie].filter(Boolean).join('; '));
  }
  const as = username => { gitlab.state.person = gitlab.state.people.find(p => p.username === username); };
  async function webSignIn(username = 'ada') {
    as(username);
    return (await startWeb()).headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  }
  async function desktopSignIn(verifier = 'v'.repeat(43)) {
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const start = await fetch(`${base}/auth/desktop?provider=gitlab&challenge=${challenge}`, { redirect: 'manual' });
    return browse(start.headers.get('location'), start.headers.getSetCookie()[0].split(';')[0]);
  }
  const desktopCode = async () => (await (await desktopSignIn()).text()).match(/better-pr:\/\/auth\?code=([\w-]+)/)[1];
  const redeem = (code, verifier = 'v'.repeat(43), token) => fetch(`${base}/auth/desktop/token`, { method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ code, verifier }) });
  // Signs in as someone from the desktop app, following team/app, and returns how they call the API.
  async function desktop(username = 'ada') {
    as(username);
    const { token } = await (await redeem(await desktopCode())).json();
    const call = (path, method = 'GET', body) => fetch(base + path, { method, headers: { Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
    call.token = token;
    await call('/api/watches', 'POST', { provider: 'gitlab', repo: 'team/app' });
    return call;
  }
  return { gitlab, db, base, app, as, startWeb, webSignIn, desktopSignIn, desktopCode, redeem, desktop };
}
