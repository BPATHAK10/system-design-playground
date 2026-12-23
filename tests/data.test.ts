// Covers server/data.ts.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApi } from '../server/api.ts';
import { backup, check, users } from '../server/data.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'sdp-data-'));

/** A data file with one account holding two items, the way the API makes it. */
function dataFileWithAnAccount(): string {
  const file = join(folder(), 'sdp.sqlite');
  const api = createApi(file);
  api.close();
  const db = new DatabaseSync(file);
  db.exec(`
    INSERT INTO users (id, email, password, recovery, created_at)
      VALUES (1, 'ada@example.com', 'x', 'y', ${Date.UTC(2026, 11, 1)});
    INSERT INTO user_items (user_id, key, value, updated_at)
      VALUES (1, 'notes:a', '"one"', 1), (1, 'notes:b', '"two"', 2);
  `);
  db.close();
  return file;
}

test('a backup is a sound copy holding the same accounts and items', () => {
  const file = dataFileWithAnAccount();
  const copy = join(folder(), 'copy.sqlite');
  backup(file, copy);
  assert.deepEqual(check(copy), { accounts: 1, items: 2 });
});

test('a backup never overwrites a file already there', () => {
  const file = dataFileWithAnAccount();
  assert.throws(() => backup(file, file), /already exists/);
});

test('a file that is not a database, or not this app’s, fails the check', () => {
  const notSqlite = join(folder(), 'notes.sqlite');
  writeFileSync(notSqlite, 'just some text, not a database at all '.repeat(50));
  assert.throws(() => check(notSqlite), /isn't a SQLite database/);

  const otherApp = join(folder(), 'other.sqlite');
  const db = new DatabaseSync(otherApp);
  db.exec('CREATE TABLE photos (id INTEGER PRIMARY KEY)');
  db.close();
  assert.throws(() => check(otherApp), /Not this app's data/);

  assert.throws(() => check(join(folder(), 'missing.sqlite')), /doesn't exist/);
});

test('a file with triggers or views is never restored', () => {
  const file = dataFileWithAnAccount();
  const db = new DatabaseSync(file);
  db.exec(`CREATE TRIGGER sneaky AFTER INSERT ON users BEGIN
    DELETE FROM user_items; END`);
  db.close();
  assert.throws(() => check(file), /triggers or views \(sneaky\)/);
});

test('the accounts list shows each email, when it was made and its items', () => {
  assert.deepEqual(users(dataFileWithAnAccount()), [
    { email: 'ada@example.com', created: '2026-12-01', items: 2 },
  ]);
});
