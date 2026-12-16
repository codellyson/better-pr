import { TRADITIONS, makeConjurer } from '../utils/conjurer.js';
import { LimitError, claimConjure, saveTale } from '../utils/tales.js';
import { useDb } from '../utils/db.js';
import { requireOwner } from '../utils/session.js';

let conjure, conjureKey;

export default defineEventHandler(async (event) => {
  const user = await requireOwner(event);
  const { anthropicApiKey } = useRuntimeConfig(event);
  if (!anthropicApiKey) throw createError({ statusCode: 503, statusMessage: 'The conjurer is not set up yet.' });
  if (conjureKey !== anthropicApiKey) { conjure = makeConjurer(anthropicApiKey); conjureKey = anthropicApiKey; }

  const input = (await readBody(event).catch(() => null)) || {};
  const spark = String(input.spark || '').trim().slice(0, 200);
  const tradition = TRADITIONS.includes(input.tradition) ? input.tradition : null;
  const db = await useDb(event);
  try { await claimConjure(db, user.id); }
  catch (error) { if (error instanceof LimitError) throw createError({ statusCode: 429, statusMessage: error.message }); throw error; }

  let tale;
  try { tale = await conjure({ spark, tradition }); }
  catch (error) {
    if (error.status === 422) throw createError({ statusCode: 422, statusMessage: error.message });
    console.error(error);
    throw createError({ statusCode: 502, statusMessage: 'The tale slipped away. Try again.' });
  }
  return { id: await saveTale(db, tale, user.id) };
});
