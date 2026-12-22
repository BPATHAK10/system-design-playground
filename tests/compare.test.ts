import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareSnapshots,
  takeSnapshot,
  type Snapshot,
} from '../src/simulation/compare.ts';
import { computeScore } from '../src/simulation/score.ts';
import { board } from './board.ts';

function snapshot(nodes: Record<string, string>, cables: string[], rps = 100) {
  const { design } = board(nodes, cables, rps);
  return takeSnapshot(design, computeScore(design)!, '10:00');
}

const row = (rows: ReturnType<typeof compareSnapshots>, label: string) =>
  rows.find((candidate) => candidate.label === label)!;

const withoutCache = () =>
  snapshot({ users: 'client', app: 'app-server', db: 'sql-database' }, [
    'users>app',
    'app>db',
  ]);
const withCache = () =>
  snapshot(
    { users: 'client', app: 'app-server', cache: 'cache', db: 'sql-database' },
    ['users>app', 'app>cache', 'app>db'],
  );

test('a snapshot keeps the grade, latency, cost and size of the design', () => {
  const taken = withoutCache();
  assert.equal(taken.takenAt, '10:00');
  assert.equal(taken.components, 2);
  assert.equal(taken.users, 172_800);
  assert.equal(taken.scores.length, 5);
  assert.ok(taken.p50Ms! > 0 && taken.p99Ms! > taken.p50Ms!);
  assert.ok(taken.cost > 0);
});

test('lower cost wins, and a cache costs more', () => {
  const rows = compareSnapshots(withoutCache(), withCache());
  assert.equal(row(rows, 'Cost a month').better, 'a');
});

test('a time that never comes loses to any time', () => {
  const ok = withoutCache();
  const tooBusy: Snapshot = { ...ok, worstP99Ms: null };
  const worst = row(compareSnapshots(ok, tooBusy), 'p99, worst day');
  assert.equal(worst.b, 'Too busy');
  assert.equal(worst.better, 'a');
});

test('equal numbers have no winner, and size and traffic are never judged', () => {
  const rows = compareSnapshots(withoutCache(), withoutCache());
  assert.ok(rows.every((r) => r.better === null));
  assert.equal(row(rows, 'Components').a, '2');
  assert.equal(row(rows, 'Daily users').a, '172,800');
});

test('a higher score wins', () => {
  const low = withoutCache();
  const high: Snapshot = { ...low, overall: low.overall + 1 };
  assert.equal(row(compareSnapshots(low, high), 'Score').better, 'b');
});
