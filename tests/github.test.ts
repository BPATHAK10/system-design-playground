import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCount, toStarCount } from '../src/landing/github.ts';

test('the star count is read from the repository', () => {
  assert.equal(toStarCount({ stargazers_count: 42 }), 42);
});

test('counts under a thousand are shown in full', () => {
  assert.equal(formatCount(0), '0');
  assert.equal(formatCount(950), '950');
});

test('counts in the thousands are shortened', () => {
  assert.equal(formatCount(1000), '1k');
  assert.equal(formatCount(1234), '1.2k');
  assert.equal(formatCount(15400), '15k');
});
