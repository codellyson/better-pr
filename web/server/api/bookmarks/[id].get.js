import { isBookmarked } from '../../utils/tales.js';
import { useDb } from '../../utils/db.js';
import { currentUser } from '../../utils/session.js';

export default defineEventHandler(async (event) => {
  const user = await currentUser(event);
  return { bookmarked: user ? await isBookmarked(await useDb(event), user.id, getRouterParam(event, 'id')) : false };
});
