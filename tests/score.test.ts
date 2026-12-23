import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeScore,
  gradeFor,
  type DimensionId,
} from '../src/simulation/score.ts';
import { board } from './board.ts';

const scoreOf = (
  nodes: Record<string, string>,
  cables: string[],
  requestsPerSecond?: number,
) => computeScore(board(nodes, cables, requestsPerSecond).design)!;

const dimension = (report: ReturnType<typeof scoreOf>, id: DimensionId) =>
  report.dimensions.find((candidate) => candidate.id === id)!;

test('there is no score until a client sends traffic somewhere', () => {
  assert.equal(computeScore(board({ app: 'app-server' }, []).design), null);
});

test('grades go A from 8, B from 6, C from 4, then D', () => {
  assert.deepEqual([8, 7.9, 6, 4, 3.9].map(gradeFor), [
    'A',
    'B',
    'B',
    'C',
    'D',
  ]);
});

test('one server is a single point of failure', () => {
  const report = scoreOf({ users: 'client', app: 'app-server' }, ['users>app']);
  const { score, deductions } = dimension(report, 'reliability');
  assert.equal(score, 7);
  assert.match(deductions[0].reason, /fails/);
});

test('a small design keeps the lost points but says one of each is a fine start', () => {
  const small = scoreOf({ users: 'client', app: 'app-server' }, ['users>app']);
  assert.equal(dimension(small, 'reliability').score, 7);
  assert.match(dimension(small, 'reliability').note!, /fine way to start/);

  const big = scoreOf(
    { users: 'client', app: 'app-server' },
    ['users>app'],
    100,
  );
  assert.equal(dimension(big, 'reliability').note, undefined);
});

test('two servers behind a load balancer survive one failing', () => {
  const report = scoreOf(
    { users: 'client', lb: 'load-balancer', a: 'app-server', b: 'app-server' },
    ['users>lb', 'lb>a', 'lb>b'],
  );
  assert.equal(dimension(report, 'reliability').score, 10);
});

test('a database copying to a standby can fail over', () => {
  const { design } = board(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
      db: 'sql-database',
      standby: 'sql-database',
    },
    ['users>lb', 'lb>a', 'lb>b', 'a>db', 'b>db', 'db>standby'],
  );
  assert.equal(dimension(computeScore(design)!, 'reliability').score, 10);
});

test('managed services keep their own copies', () => {
  const report = scoreOf(
    { users: 'client', gw: 'api-gateway', fn: 'function' },
    ['users>gw', 'gw>fn'],
  );
  assert.equal(dimension(report, 'reliability').score, 10);
});

test('more traffic than it can take today leaves no room to grow', () => {
  const report = scoreOf(
    { users: 'client', app: 'app-server' },
    ['users>app'],
    800,
  );
  assert.equal(dimension(report, 'scalability').score, 0);
  assert.ok(dimension(report, 'performance').score <= 2);
});

test('room for the worst day without getting busy keeps full marks', () => {
  // 100 a second is 1/7 of a server: 7× room, more than the 4× needed.
  const report = scoreOf(
    { users: 'client', app: 'app-server' },
    ['users>app'],
    100,
  );
  assert.equal(dimension(report, 'scalability').score, 10);
  assert.equal(dimension(report, 'performance').score, 10);
});

test('servers beyond what the worst day needs, plus a spare, cost points', () => {
  const report = scoreOf(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
      c: 'app-server',
    },
    ['users>lb', 'lb>a', 'lb>b', 'lb>c'],
  );
  const { score, deductions } = dimension(report, 'cost');
  assert.equal(score, 8);
  assert.match(deductions[0].reason, /3 × App Server/);
});

test('without metrics or logs you would only hear from users', () => {
  const none = scoreOf({ users: 'client', app: 'app-server' }, ['users>app']);
  const noAlerts = scoreOf(
    { users: 'client', app: 'app-server', metrics: 'metrics' },
    ['users>app', 'app>metrics'],
  );
  const watched = scoreOf(
    {
      users: 'client',
      app: 'app-server',
      metrics: 'metrics',
      alerts: 'alerting',
    },
    ['users>app', 'app>metrics', 'metrics>alerts'],
  );
  assert.deepEqual(
    [none, noAlerts, watched].map((r) => dimension(r, 'operability').score),
    [6, 8, 10],
  );
});

test('monitoring is not a single point of failure users wait on', () => {
  const report = scoreOf(
    { users: 'client', gw: 'api-gateway', fn: 'function', logs: 'logs' },
    ['users>gw', 'gw>fn', 'fn>logs'],
  );
  assert.equal(dimension(report, 'reliability').score, 10);
});

test('the overall score is the average of the five, to one decimal', () => {
  const report = scoreOf({ users: 'client', app: 'app-server' }, ['users>app']);
  const sum = report.dimensions.reduce((total, d) => total + d.score, 0);
  assert.equal(report.overall, Math.round((sum / 5) * 10) / 10);
  assert.equal(report.grade, gradeFor(report.overall));
});

test('a server standing for several copies is not a single point of failure', () => {
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  design.setCopies(id('app'), 2);
  assert.equal(dimension(computeScore(design)!, 'reliability').score, 10);
});

test('copies beyond what the worst day needs, plus a spare, cost points', () => {
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  design.setCopies(id('app'), 5);
  const { score, deductions } = dimension(computeScore(design)!, 'cost');
  assert.equal(score, 8);
  assert.match(deductions[0].reason, /5 × App Server/);
});

test('there is no score while nothing answers the users', () => {
  const watched = scoreOf({ users: 'client', m: 'metrics', a: 'alerting' }, [
    'users>m',
    'm>a',
  ]);
  assert.equal(watched, null);
  const passed = scoreOf({ users: 'client', lb: 'load-balancer' }, [
    'users>lb',
  ]);
  assert.equal(passed, null);
});

test('a scheduled job costs no point for getting no traffic', () => {
  const report = scoreOf(
    {
      users: 'client',
      app: 'app-server',
      db: 'sql-database',
      nightly: 'batch-processing',
    },
    ['users>app', 'app>db', 'nightly>db'],
  );
  const reasons = dimension(report, 'operability').deductions.map(
    (d) => d.reason,
  );
  assert.ok(!reasons.some((reason) => /never gets traffic/.test(reason)));
});
