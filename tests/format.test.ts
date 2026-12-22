import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatAge,
  formatDollars,
  formatMs,
  formatNumber,
} from '../src/simulation/format.ts';

test('times keep enough digits to check by hand', () => {
  assert.deepEqual([0.01, 0.5, 1.4286, 8.33, 1234.5].map(formatMs), [
    '0.01 ms',
    '0.5 ms',
    '1.4 ms',
    '8.3 ms',
    '1,235 ms',
  ]);
});

test('dollars show cents only below $100', () => {
  assert.deepEqual([15.184, 61.98, 1482.4].map(formatDollars), [
    '$15.18',
    '$61.98',
    '$1,482',
  ]);
});

test('prices under a dollar keep their digits', () => {
  assert.deepEqual([0.0208, 0.5, 0.225, 0.014].map(formatDollars), [
    '$0.0208',
    '$0.50',
    '$0.225',
    '$0.014',
  ]);
});

test('counts round to whole numbers once they reach 10', () => {
  assert.deepEqual([0.5787, 5.787, 578.7, 1736.1].map(formatNumber), [
    '0.58',
    '5.8',
    '579',
    '1,736',
  ]);
});

test('how long ago reads in words, from just now to days', () => {
  assert.equal(formatAge(20_000), 'just now');
  assert.equal(formatAge(5 * 60_000), '5 min ago');
  assert.equal(formatAge(3 * 3_600_000), '3 h ago');
  assert.equal(formatAge(26 * 3_600_000), 'yesterday');
  assert.equal(formatAge(3 * 86_400_000), '3 days ago');
});
