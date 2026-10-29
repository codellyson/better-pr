import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { LimitError, PER_VISITOR_PER_HOUR, claimConjure, getTale, listTales, saveTale, sqliteAsD1 } from '../server/utils/tales.js';

const TALE = { title: 'Why Ìjàpá Has a Cracked Shell', tradition: 'Inspired by Yoruba Ìjàpá tales', opening: 'Àlọ́ o!', paragraphs: ['Once…', 'Then…'], moral: 'Greed breaks the greedy.', cast: ['ijapa'] };
const fresh = () => sqliteAsD1(new DatabaseSync(':memory:'));

test('a saved tale gets a readable link and comes back whole', async () => {
  const db = fresh();
  const id = await saveTale(db, TALE);
  assert.match(id, /^why-ijapa-has-a-cracked-shell-[a-f0-9]{6}$/);
  assert.deepEqual(await getTale(db, id), { id, ...TALE, created_at: (await getTale(db, id)).created_at });
  assert.equal(await getTale(db, 'missing'), null);
});

test('the library lists newest first and pages by time', async () => {
  const db = fresh();
  const old = await saveTale(db, { ...TALE, title: 'Old' }, 'user-1', 1000);
  const recent = await saveTale(db, { ...TALE, title: 'New' }, 'user-2', 2000);
  assert.deepEqual((await listTales(db)).map(t => t.id), [recent, old]);
  assert.deepEqual((await listTales(db, { before: 2000 })).map(t => t.id), [old]);
  assert.deepEqual((await listTales(db))[0].cast, ['ijapa']);
  assert.deepEqual((await listTales(db, { author: 'user-1' })).map(t => t.id), [old]);
  assert.equal('user_id' in (await getTale(db, old)), false, 'authors stay private');
});

test('one visitor gets twelve tales an hour, others are unaffected, refusals are not counted', async () => {
  const db = fresh(), now = 10_000_000;
  for (let i = 0; i < PER_VISITOR_PER_HOUR; i++) await claimConjure(db, 'a', now);
  await assert.rejects(claimConjure(db, 'a', now), LimitError);
  await assert.rejects(claimConjure(db, 'a', now), LimitError);
  await claimConjure(db, 'b', now);
  await claimConjure(db, 'a', now + 3_600_001);
});
