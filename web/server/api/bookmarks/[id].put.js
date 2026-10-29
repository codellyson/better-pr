import { setBookmark } from '../../utils/tales.js';
import { useDb } from '../../utils/db.js';
import { requireUser } from '../../utils/session.js';

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!(await setBookmark(await useDb(event), user.id, getRouterParam(event, 'id'), true)))
    throw createError({ statusCode: 404, statusMessage: 'That tale has wandered off.' });
  return { bookmarked: true };
});
