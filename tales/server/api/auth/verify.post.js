import { createSession, normalEmail, redeemLoginCode, userForEmail, validEmail } from '../../utils/auth.js';
import { useDb } from '../../utils/db.js';
import { SESSION_COOKIE } from '../../utils/session.js';

export default defineEventHandler(async (event) => {
  const input = (await readBody(event).catch(() => null)) || {};
  const token = typeof input.token === 'string' && input.token.length <= 100 ? input.token : null;
  const email = normalEmail(input.email), code = String(input.code || '').trim();
  if (!token && (!validEmail(email) || !/^\d{6}$/.test(code))) throw createError({ statusCode: 400, statusMessage: 'Enter the six-digit code from the email' });
  const db = await useDb(event);
  const verified = await redeemLoginCode(db, token ? { token } : { email, code });
  if (!verified) throw createError({ statusCode: 400, statusMessage: 'That code or link is wrong or has expired. Request a new one.' });
  const user = await userForEmail(db, verified);
  setCookie(event, SESSION_COOKIE, await createSession(db, user.id), { httpOnly: true, secure: !import.meta.dev, sameSite: 'lax', path: '/', maxAge: 30 * 86_400 });
  return { email: user.email };
});
