import { normalEmail, userForSession } from './auth.js';
import { useDb } from './db.js';

export const SESSION_COOKIE = 'weaver_session';

export async function currentUser(event) {
  return userForSession(await useDb(event), getCookie(event, SESSION_COOKIE));
}

export const isOwner = (event, user) => !!user && !!useRuntimeConfig(event).ownerEmail && user.email === normalEmail(useRuntimeConfig(event).ownerEmail);

export async function requireUser(event) {
  const user = await currentUser(event);
  if (!user) throw createError({ statusCode: 401, statusMessage: 'Sign in first.' });
  return user;
}

export async function requireOwner(event) {
  const user = await requireUser(event);
  if (!isOwner(event, user)) throw createError({ statusCode: 403, statusMessage: 'Only the storyteller can conjure tales.' });
  return user;
}
