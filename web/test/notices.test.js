import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto';
import test from 'node:test';
import { newlyReady, saidOn } from '../src/notices.js';
import { encrypt, validSubscription } from '../src/webpush.js';
import { setup } from './setup.js';

const at = minute => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
const item = (number, created, extra) => ({ provider: 'gitlab', repo: 'team/app', number, title: `Request ${number}`, author: 'grace', createdAt: at(created), updatedAt: at(created), draft: false, ...extra });

test('news is what teammates opened, readied, or said', () => {
  const mine = (_, login) => login === 'ada', before = { at: Date.parse(at(10)), drafts: ['gitlab:team/app:3'] };
  const items = [item(1, 5), item(2, 11), item(3, 5), item(4, 11, { draft: true }), item(5, 11, { author: 'ada' })];
  assert.deepEqual(newlyReady(items, before, mine).map(x => x.path), ['/review/gitlab/2/team/app', '/review/gitlab/3/team/app']);
  const comment = (id, login, minute) => ({ id, author: { login }, body: 'Hm', createdAt: at(minute), pending: false });
  assert.deepEqual(saidOn(item(2, 1), { threads: [{ comments: [comment(1, 'grace', 5), comment(2, 'grace', 12), comment(3, 'ada', 12)] }],
    summaries: [{ id: 9, author: { login: 'grace' }, state: 'approved', body: '', submittedAt: at(13) }] }, before.at, mine).map(x => x.title), ['grace commented · app !2', 'grace approved · app !2']);
});

// The receiving half of RFC 8291, as a browser does it.
function open(body, browser, auth) {
  const salt = body.subarray(0, 16), sender = body.subarray(21, 86), text = body.subarray(86);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), sender]);
  const secret = Buffer.from(hkdfSync('sha256', browser.computeSecret(sender), auth, info, 32));
  const key = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16)), nonce = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12));
  const decipher = createDecipheriv('aes-128-gcm', key, nonce);
  decipher.setAuthTag(text.subarray(-16));
  const plain = Buffer.concat([decipher.update(text.subarray(0, -16)), decipher.final()]);
  assert.equal(plain.at(-1), 2);
  return plain.subarray(0, -1).toString();
}
const browserKeys = () => { const keys = createECDH('prime256v1'); keys.generateKeys(); return keys; };

test('the encryption matches the example in RFC 8291', async () => {
  const pub = Buffer.from('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', 'base64url');
  const jwk = { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') };
  const load = (key, uses) => crypto.subtle.importKey('jwk', key, { name: 'ECDH', namedCurve: 'P-256' }, true, uses);
  const { d, ...publicJwk } = jwk;
  const body = await encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    { keys: { privateKey: await load(jwk, ['deriveBits']), publicKey: await load(publicJwk, []) }, salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url') });
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('only addresses at browser push services are accepted', () => {
  const p256dh = browserKeys().getPublicKey('base64url'), auth = Buffer.alloc(16, 1).toString('base64url');
  const ok = endpoint => validSubscription({ endpoint, p256dh, auth });
  for (const good of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-by3p.notify.windows.com/w/?token=x']) assert.ok(ok(good), good);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilpush.apple.com.example/x', 'https://xpush.apple.com/x', 'https://a@fcm.googleapis.com/x', 'nonsense']) assert.ok(!ok(bad), bad);
});

test('a closed browser is told what teammates did, once, until it signs out', async t => {
  const { gitlab, db, app, desktop } = await setup(t);
  const ada = await desktop('ada'), keys = browserKeys(), auth = Buffer.alloc(16, 7), endpoint = 'https://fcm.googleapis.com/fcm/send/ada';
  const sent = [], real = globalThis.fetch; let answer = 201, failures = 0;
  globalThis.fetch = (url, options) => String(url) !== endpoint ? real(url, options)
    : failures-- > 0 ? Promise.reject(new TypeError('fetch failed'))
    : (sent.push(JSON.parse(open(Buffer.from(options.body), keys, auth))), assert.match(options.headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/), Promise.resolve(new Response(null, { status: answer })));
  t.after(() => { globalThis.fetch = real; });
  const look = async () => { db.prepare('UPDATE watchers SET looked_at=0').run(); await app.due(); };

  assert.equal((await ada('/api/push', 'POST', { endpoint: 'https://localhost/x', p256dh: keys.getPublicKey('base64url'), auth: auth.toString('base64url') })).status, 400);
  assert.equal((await ada('/api/push', 'POST', { endpoint, p256dh: keys.getPublicKey('base64url'), auth: auth.toString('base64url') })).status, 200);
  // Nobody has the app open.
  db.prepare('UPDATE watchers SET seen_at=0').run();
  await look();
  assert.deepEqual(sent, [], 'what was there already is not news');
  await fetch(`${gitlab.url}/nudge`);
  failures = 1;
  await look(); await look();
  assert.deepEqual(sent.map(x => x.title).sort(), ['sam approved · app !12', 'sam commented · app !12', 'sam has a request to review · app !20']);
  assert.equal(sent.find(x => x.title.includes('!20')).path, '/review/gitlab/20/team/app');

  const { items } = await (await ada('/api/notices')).json();
  assert.equal(items.length, 3);
  await ada('/api/notices/read', 'POST', { id: items[0].id });
  assert.deepEqual((await (await ada('/api/notices')).json()).items.map(x => x.read), [1, 0, 0]);

  // A merge better-pr did is told by its run alone, once.
  sent.length = 0;
  await ada('/api/runs', 'POST', { provider: 'gitlab', repo: 'team/app', number: 12, destination: 'dev' });
  for (let i = 0; i < 6; i++) { db.prepare('UPDATE runs SET next_check_at=0').run(); await look(); }
  assert.deepEqual(sent.map(x => x.title), ['Merged into dev · app !12']);

  // A browser that is gone is forgotten; signing out stops the rest.
  answer = 410;
  await fetch(`${gitlab.url}/nudge`); await look();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get().n, 0);
  answer = 201;
  await ada('/api/push', 'POST', { endpoint, p256dh: keys.getPublicKey('base64url'), auth: auth.toString('base64url') });
  await ada('/api/signout', 'POST');
  sent.length = 0; db.prepare('UPDATE watchers SET seen_at=0').run();
  await fetch(`${gitlab.url}/nudge`); await look();
  assert.deepEqual(sent, []);
  assert.equal(app.nextDue(), null, 'with nobody to tell, nothing is watched');
});
