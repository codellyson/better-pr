import { sqliteAsD1 } from './tales.js';

let devDb;

// Production reads the D1 binding; `nuxt dev` falls back to a local SQLite file.
export async function useDb(event) {
  const d1 = event.context.cloudflare?.env?.DB;
  if (d1) return d1;
  if (import.meta.dev) {
    if (!devDb) {
      const { DatabaseSync } = await import('node:sqlite');
      const { mkdirSync } = await import('node:fs');
      mkdirSync('.data', { recursive: true });
      devDb = sqliteAsD1(new DatabaseSync('.data/weaver.sqlite'));
    }
    return devDb;
  }
  throw createError({ statusCode: 503, statusMessage: 'The tale library is not set up yet.' });
}
