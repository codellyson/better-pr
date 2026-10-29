import { getTale } from '../../utils/tales.js';
import { useDb } from '../../utils/db.js';

export default defineEventHandler(async (event) => {
  const tale = await getTale(await useDb(event), getRouterParam(event, 'id'));
  if (!tale) throw createError({ statusCode: 404, statusMessage: 'That tale has wandered off.' });
  return tale;
});
