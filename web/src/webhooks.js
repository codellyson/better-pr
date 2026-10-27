import { createHmac } from 'node:crypto';
import { safeEqual } from './security.js';

export function verifyWebhook(provider, headers, body, secret, now = Date.now()) {
  if (!secret) return false;
  if (provider === 'github') {
    const signature = headers['x-hub-signature-256'];
    const delivery = headers['x-github-delivery'];
    const expected = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
    return !!delivery && !!signature && safeEqual(signature, expected);
  }
  const id = headers['webhook-id'], timestamp = headers['webhook-timestamp'];
  const seconds = Number(timestamp);
  if (!id || !Number.isFinite(seconds) || Math.abs(now - seconds * 1000) > 300_000) return false;
  const key = secret.startsWith('whsec_') ? Buffer.from(secret.slice(6), 'base64') : Buffer.from(secret);
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest('base64');
  return String(headers['webhook-signature'] || '').split(' ').some(x => x.startsWith('v1,') && safeEqual(x.slice(3), expected));
}

export function deliveryId(provider, headers) {
  return provider === 'github' ? headers['x-github-delivery'] : headers['webhook-id'];
}
