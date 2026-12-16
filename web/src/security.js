import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const randomToken = () => randomBytes(32).toString('base64url');
export const digest = (value) => createHash('sha256').update(value).digest('hex');

export function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

export function tokenCipher(base64Key) {
  const key = Buffer.from(base64Key || '', 'base64');
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be 32 random bytes in base64');
  return {
    encrypt(value) {
      if (!value) return null;
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64url');
    },
    decrypt(value) {
      if (!value) return null;
      const raw = Buffer.from(value, 'base64url');
      if (raw.length < 29) throw new Error('Invalid encrypted token');
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      decipher.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

export function cookie(name, value, { maxAge = 60 * 60 * 24 * 14, secure = false } = {}) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function readCookie(req, name) {
  const pair = (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : null;
}

export function requireSameOrigin(req, baseURL) {
  const origin = req.headers.origin;
  if (!origin || origin !== new URL(baseURL).origin) throw Object.assign(new Error('Request origin does not match better-pr'), { status: 403 });
}

// The desktop app has no cookies: it sends its session as a bearer token, which a browser never attaches by itself.
export function bearer(req) {
  return (req.headers.authorization || '').match(/^Bearer ([\w-]+)$/)?.[1] || null;
}
