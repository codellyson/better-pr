import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { sqliteAsD1 } from '../server/utils/tales.js';
import { createSession, deleteSession, issueLoginCode, normalEmail, redeemLoginCode, userForEmail, userForSession, validEmail } from '../server/utils/auth.js';

const fresh = () => sqliteAsD1(new DatabaseSync(':memory:'));

test('emails are normalised and checked', () => {
  assert.equal(normalEmail('  Ada@Example.COM '), 'ada@example.com');
  assert.equal(validEmail('ada@example.com'), true);
  assert.equal(validEmail('not-an-email'), false);
});

test('a code signs in once, and a second request inside a minute is refused', async () => {
  const db = fresh();
  const { code } = await issueLoginCode(db, 'ada@example.com', 1000);
  assert.equal(await issueLoginCode(db, 'ada@example.com', 2000), null);
  assert.equal(await redeemLoginCode(db, { email: 'ada@example.com', code }, 3000), 'ada@example.com');
  assert.equal(await redeemLoginCode(db, { email: 'ada@example.com', code }, 4000), null);
});

test('the emailed link signs in once and expires', async () => {
  const db = fresh();
  const { token } = await issueLoginCode(db, 'ada@example.com', 0);
  assert.equal(await redeemLoginCode(db, { token }, 16 * 60_000), null, 'expired after 15 minutes');
  const fresher = await issueLoginCode(db, 'ada@example.com', 20 * 60_000);
  assert.equal(await redeemLoginCode(db, { token: fresher.token }, 21 * 60_000), 'ada@example.com');
  assert.equal(await redeemLoginCode(db, { token: fresher.token }, 21 * 60_000), null);
});

test('five wrong codes lock the code', async () => {
  const db = fresh();
  const { code } = await issueLoginCode(db, 'ada@example.com', 0);
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal(await redeemLoginCode(db, { email: 'ada@example.com', code: wrong }, 1), null);
  assert.equal(await redeemLoginCode(db, { email: 'ada@example.com', code }, 1), null);
});

test('anyone can sign up, sessions find their user and end on sign-out', async () => {
  const db = fresh();
  await issueLoginCode(db, 'x@example.com');
  const user = await userForEmail(db, 'new@example.com');
  assert.equal((await userForEmail(db, 'new@example.com')).id, user.id, 'same email, same user');
  const session = await createSession(db, user.id);
  assert.equal((await userForSession(db, session)).email, 'new@example.com');
  await deleteSession(db, session);
  assert.equal(await userForSession(db, session), null);
  assert.equal(await userForSession(db, 'forged'), null);
});
