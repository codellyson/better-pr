import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MIGRATIONS, SCHEMA } from './schema.js';

export function openDatabase(path = './data/weaver.db') {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  db.exec(SCHEMA);
  for (const step of MIGRATIONS) { try { db.exec(step); } catch (error) { if (!/duplicate column/i.test(error.message)) throw error; } }
  return db;
}



export { createSession, sessionFor, createRun, transition, schedule } from './store.js';
