import { listTales } from '../../utils/tales.js';
import { useDb } from '../../utils/db.js';

export default defineEventHandler(async (event) => {
  const before = Number(getQuery(event).before) || undefined;
  return { tales: await listTales(await useDb(event), { before }) };
});
