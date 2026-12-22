import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  averageTime,
  computeLatency,
  NETWORK_MS,
  P50_FACTOR,
  P99_FACTOR,
} from '../src/simulation/latency.ts';
import { computeLoad, WORST_DAY } from '../src/simulation/load.ts';
import { board } from './board.ts';

const latencyOf = (
  design: ReturnType<typeof board>['design'],
  clientId: string,
  scenario = undefined as typeof WORST_DAY | undefined,
) =>
  computeLatency(design, computeLoad(design, scenario), scenario).get(
    clientId,
  )!;

const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('a busy component averages 1 ÷ (capacity − requests a second)', () => {
  // 700 a second of capacity, 580 arriving: 1 ÷ 120 s ≈ 8.3 ms.
  close(averageTime(1000 / 700, 580 / 700), 1000 / 120);
  assert.equal(averageTime(1, 1), Infinity);
});

test('each component adds its time and a network hop, except the first hop', () => {
  const { design, id } = board(
    { users: 'client', app: 'app-server', db: 'sql-database' },
    ['users>app', 'app>db'],
  );
  const { steps, p50Ms, p99Ms } = latencyOf(design, id('users'));
  assert.deepEqual(
    steps.map((step) => [step.nodeId, step.calls, step.networkMs]),
    [
      [id('app'), 1, 0],
      [id('db'), 1, NETWORK_MS],
    ],
  );
  const waiting =
    averageTime(1000 / 700, 10 / 700) + averageTime(0.5, 10 / 2000);
  close(p50Ms!, NETWORK_MS + P50_FACTOR * waiting);
  close(p99Ms!, NETWORK_MS + P99_FACTOR * waiting);
});

test('a component with more than it can take means answers never come', () => {
  const { design, id } = board(
    { users: 'client', app: 'app-server' },
    ['users>app'],
    800,
  );
  const latency = latencyOf(design, id('users'));
  assert.equal(latency.p50Ms, null);
  assert.equal(latency.p99Ms, null);
});

test('on the worst day each request queries the database four times', () => {
  const { design, id } = board(
    { users: 'client', app: 'app-server', db: 'sql-database' },
    ['users>app', 'app>db'],
  );
  const { steps } = latencyOf(design, id('users'), WORST_DAY);
  assert.equal(steps.find((step) => step.nodeId === id('db'))?.calls, 4);
});

test('the slowest copy counts, and different kinds are used in turn', () => {
  const { design, id } = board(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
      cache: 'cache',
      db: 'sql-database',
    },
    ['users>lb', 'lb>a', 'lb>b', 'a>cache', 'a>db'],
  );
  const ids = latencyOf(design, id('users')).steps.map((step) => step.nodeId);
  assert.deepEqual(ids, [id('lb'), id('a'), id('cache'), id('db')]);
});

test('nobody waits for queued work, monitoring or database copies', () => {
  const { design, id } = board(
    {
      users: 'client',
      app: 'app-server',
      queue: 'queue',
      worker: 'worker',
      logs: 'logs',
      db: 'sql-database',
      replica: 'sql-database',
    },
    [
      'users>app',
      'app>queue',
      'queue>worker',
      'app>logs',
      'app>db',
      'db>replica',
    ],
  );
  const ids = latencyOf(design, id('users')).steps.map((step) => step.nodeId);
  assert.ok(ids.includes(id('queue')));
  for (const skipped of ['worker', 'logs', 'replica']) {
    assert.ok(!ids.includes(id(skipped)), skipped);
  }
});

test('each copy answers its share of the requests', () => {
  const { design, id } = board(
    { users: 'client', app: 'app-server' },
    ['users>app'],
    1000,
  );
  design.setCopies(id('app'), 2);
  const [step] = latencyOf(design, id('users')).steps;
  // 500 a second each, against 700: 1 ÷ 200 s = 5 ms.
  close(step.averageMs, 5);
});
