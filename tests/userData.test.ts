import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  changedSince,
  exportFile,
  fitsOnServer,
  mergeItems,
  readExport,
  readItems,
  MAX_VALUE_LENGTH,
} from '../src/model/userData.ts';

const item = (value: unknown, updatedAt: number) => ({ value, updatedAt });

test('merging keeps the newer change to each item', () => {
  const laptop = { 'notes:a': item('old', 1), 'notes:b': item('mine', 5) };
  const phone = { 'notes:a': item('new', 2), 'notes:c': item('phone', 3) };
  assert.deepEqual(mergeItems(laptop, phone), {
    'notes:a': item('new', 2),
    'notes:b': item('mine', 5),
    'notes:c': item('phone', 3),
  });
});

test('a deletion is a newer null, so it wins like any change', () => {
  const merged = mergeItems(
    { 'notes:a': item('text', 1) },
    { 'notes:a': item(null, 2) },
  );
  assert.equal(merged['notes:a'].value, null);
});

test('only new or newer items count as changed', () => {
  const before = { a: item(1, 1), b: item(2, 2) };
  const next = { a: item(1, 1), b: item(3, 3), c: item(4, 4) };
  assert.deepEqual(Object.keys(changedSince(before, next)), ['b', 'c']);
});

test('items from outside must have keys, times and modest values', () => {
  assert.deepEqual(readItems({ a: { value: 'x', updatedAt: 1 } }), {
    a: item('x', 1),
  });
  assert.equal(readItems([]), null);
  assert.equal(readItems('not items'), null);
});

test('a bad item is left out, keeping the rest', () => {
  const huge = 'x'.repeat(MAX_VALUE_LENGTH);
  const good = { value: 'kept', updatedAt: 1 };
  // As a request body arrives: "__proto__" is then a key like any other.
  const input = JSON.parse(
    JSON.stringify({
      good,
      noTime: { value: 'x' },
      '': { value: 'x', updatedAt: 1 },
      huge: { value: huge, updatedAt: 1 },
    }).replace('{', '{"__proto__":{"value":"x","updatedAt":1},'),
  );
  const read = readItems(input);
  assert.deepEqual(read, { good: item('kept', 1) });
  assert.equal(Object.getPrototypeOf(read), Object.prototype);
});

test('what this browser kept is read back however big it is', () => {
  const huge = 'x'.repeat(MAX_VALUE_LENGTH);
  const read = readItems({ board: { value: huge, updatedAt: 1 } }, Infinity);
  assert.equal(read?.board.value, huge);
  assert.equal(fitsOnServer(read!.board), false);
});

test('an exported file reads back as the same items', () => {
  const items = { 'notes:a': item('hello', 7) };
  const file = exportFile(items, '2026-12-21T10:00:00.000Z');
  assert.deepEqual(readExport(file), items);
  assert.equal(readExport('{"items":{}}'), null);
  assert.equal(readExport('not json'), null);
});
