// Covers server/auth.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accountProblem,
  Attempts,
  hashPassword,
  hashToken,
  newRecoveryCode,
  normalCode,
  verifyPassword,
} from '../server/auth.ts';

test('a password is stored salted and hashed, and checks only itself', () => {
  const stored = hashPassword('correct horse');
  assert.ok(!stored.includes('correct horse'));
  assert.notEqual(stored, hashPassword('correct horse'));
  assert.equal(verifyPassword('correct horse', stored), true);
  assert.equal(verifyPassword('correct hors', stored), false);
  assert.equal(verifyPassword('anything', 'not a hash'), false);
});

test('a recovery code is easy to copy, and typed any way it still matches', () => {
  const code = newRecoveryCode();
  assert.match(code, /^([A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(
    hashToken(normalCode(code.toLowerCase().replaceAll('-', ' '))),
    hashToken(normalCode(code)),
  );
});

test('a new account needs a real-looking email and 8 characters or more', () => {
  assert.equal(accountProblem('ana@example.com', 'long enough'), null);
  assert.match(accountProblem('ana', 'long enough')!, /email/);
  assert.match(accountProblem('ana@example.com', 'short')!, /8 characters/);
});

test('an email with control characters is refused', () => {
  assert.match(
    accountProblem('\x1b[2Ja@b.co', 'correct horse')!,
    /doesn’t look right/,
  );
  assert.equal(accountProblem('ada@example.com', 'correct horse'), null);
});

test('failures count up to a limit, then wait out their window', () => {
  const attempts = new Attempts(2, 1000);
  attempts.failed(['a'], 0);
  attempts.failed(['a'], 10);
  assert.equal(attempts.tooMany(['a'], 20), true);
  assert.equal(attempts.tooMany(['b'], 20), false);
  assert.equal(attempts.tooMany(['a'], 1100), false);
  attempts.failed(['a'], 1100);
  attempts.succeeded(['a']);
  assert.equal(attempts.tooMany(['a'], 1101), false);
});
