import { deleteSession } from '../../utils/auth.js';
import { useDb } from '../../utils/db.js';
import { SESSION_COOKIE } from '../../utils/session.js';

export default defineEventHandler(async (event) => {
  await deleteSession(await useDb(event), getCookie(event, SESSION_COOKIE));
  deleteCookie(event, SESSION_COOKIE, { path: '/' });
  return { ok: true };
});
