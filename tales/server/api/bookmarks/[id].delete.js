import { setBookmark } from '../../utils/tales.js';
import { useDb } from '../../utils/db.js';
import { requireUser } from '../../utils/session.js';

export default defineEventHandler(async (event) => {
  await setBookmark(await useDb(event), (await requireUser(event)).id, getRouterParam(event, 'id'), false);
  return { bookmarked: false };
});
