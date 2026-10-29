import { userForSession } from './auth.js';
import { useDb } from './db.js';

export const SESSION_COOKIE = 'weaver_session';

export async function currentUser(event) {
  return userForSession(await useDb(event), getCookie(event, SESSION_COOKIE));
}

export async function requireUser(event) {
  const user = await currentUser(event);
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in to conjure a tale.' });
  return user;
}
