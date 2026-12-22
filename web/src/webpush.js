// Web Push without a library: the message is encrypted for one browser (RFC 8291) and signed as coming from this server (RFC 8292).
// WebCrypto, because it is the same in Node and in a Worker.
const { subtle } = globalThis.crypto;
const EC = { name: 'ECDH', namedCurve: 'P-256' }, SIGN = { name: 'ECDSA', namedCurve: 'P-256' };
const b64 = bytes => Buffer.from(bytes).toString('base64url');
const raw = text => Buffer.from(text, 'base64url');
const text = value => Buffer.from(value);

// Browsers only hand out addresses at these. Anything else would have this server call wherever it is told to.
const SERVICES = [/^fcm\.googleapis\.com$/, /^([\w-]+\.)*push\.services\.mozilla\.com$/, /^([\w-]+\.)*push\.apple\.com$/, /^([\w-]+\.)*notify\.windows\.com$/];
export function validSubscription({ endpoint, p256dh, auth } = {}) {
  let url; try { url = new URL(endpoint); } catch { return false; }
  return url.protocol === 'https:' && !url.port && !url.username && SERVICES.some(host => host.test(url.hostname)) && String(endpoint).length < 2000
    && typeof p256dh === 'string' && raw(p256dh).length === 65 && typeof auth === 'string' && raw(auth).length === 16;
}

/** This server's identity towards push services, made once and kept encrypted next to everything else. */
export async function vapidKeys({ db, cipher }) {
  const saved = () => db.prepare("SELECT value FROM settings WHERE key='vapid'").get()?.value;
  if (!saved()) {
    const { privateKey } = await subtle.generateKey(SIGN, true, ['sign', 'verify']);
    db.prepare("INSERT OR IGNORE INTO settings VALUES('vapid',?)").run(cipher.encrypt(JSON.stringify(await subtle.exportKey('jwk', privateKey))));
  }
  const jwk = JSON.parse(cipher.decrypt(saved()));
  return { jwk, publicKey: b64(Buffer.concat([Buffer.from([4]), raw(jwk.x), raw(jwk.y)])) };
}

async function hkdf(salt, secret, info, length) {
  const key = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return Buffer.from(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

export async function encrypt(message, { p256dh, auth }, { keys, salt = globalThis.crypto.getRandomValues(new Uint8Array(16)) } = {}) {
  keys ??= await subtle.generateKey(EC, true, ['deriveBits']);
  const theirs = raw(p256dh), ours = Buffer.from(await subtle.exportKey('raw', keys.publicKey));
  const shared = await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', theirs, EC, false, []) }, keys.privateKey, 256);
  const secret = await hkdf(raw(auth), shared, Buffer.concat([text('WebPush: info\0'), theirs, ours]), 32);
  const key = await subtle.importKey('raw', await hkdf(salt, secret, text('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const nonce = await hkdf(salt, secret, text('Content-Encoding: nonce\0'), 12);
  // One record, closed by the byte 2.
  const body = await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, Buffer.concat([text(message), Buffer.from([2])]));
  return Buffer.concat([salt, Buffer.from([0, 0, 16, 0, ours.length]), ours, Buffer.from(body)]);
}

/** The push service's status. 404 and 410 mean the browser is gone for good. */
export async function sendPush(ctx, subscription, message) {
  const { jwk, publicKey } = await vapidKeys(ctx);
  const about = ctx.config.baseURL.startsWith('https:') ? ctx.config.baseURL : 'https://better-pr.kreativekorna.com';
  const claim = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(subscription.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: about }]
    .map(part => b64(text(JSON.stringify(part)))).join('.');
  const key = await subtle.importKey('jwk', jwk, SIGN, false, ['sign']);
  const signature = b64(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(claim)));
  const res = await fetch(subscription.endpoint, { method: 'POST', redirect: 'manual', body: await encrypt(JSON.stringify(message), subscription),
    headers: { Authorization: `vapid t=${claim}.${signature}, k=${publicKey}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' } });
  await res.body?.cancel();
  return res.status;
}
