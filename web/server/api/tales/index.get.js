import { listTales } from '../../utils/tales.js';
import { useDb } from '../../utils/db.js';
import { requireUser } from '../../utils/session.js';

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const before = Number(query.before) || undefined;
  // ?mine=1 lists the signed-in user's own tales.
  const author = query.mine ? (await requireUser(event)).id : null;
  return { tales: await listTales(await useDb(event), { before, author }) };
});
