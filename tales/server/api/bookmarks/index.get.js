import { listBookmarks } from '../../utils/tales.js';
import { useDb } from '../../utils/db.js';
import { requireUser } from '../../utils/session.js';

export default defineEventHandler(async (event) => ({ tales: await listBookmarks(await useDb(event), (await requireUser(event)).id) }));
