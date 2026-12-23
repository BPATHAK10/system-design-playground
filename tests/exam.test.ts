import assert from 'node:assert/strict';
import { test } from 'node:test';
import type {
  AnswerKey,
  Rule,
  RuleResult,
} from '../src/simulation/answerKey.ts';
import { duration, gradeAttempt, passes } from '../src/simulation/exam.ts';
import { computeScore } from '../src/simulation/score.ts';
import { board } from './board.ts';

const rule = (id: string, type: Rule['type'] = 'component'): Rule =>
  type === 'traffic'
    ? { id, type, users: 1000, day: 'average', says: id }
    : { id, type: 'component', kind: 'cache', says: id };

const results = (...verdicts: RuleResult['verdict'][]): RuleResult[] =>
  verdicts.map((verdict, i) => ({
    rule: rule(`r${i}`),
    verdict,
    detail: '',
    nodeIds: [],
  }));

test('a B and 7 in 10 checks right clears a boss', () => {
  const sevenOfTen = results(
    ...Array(7).fill('right'),
    ...Array(3).fill('wrong'),
  );
  assert.equal(passes('B', sevenOfTen).passed, true);
  assert.equal(passes('C', sevenOfTen).passed, false);
  const sixOfTen = results(
    ...Array(6).fill('right'),
    ...Array(4).fill('wrong'),
  );
  assert.equal(passes('A', sixOfTen).passed, false);
});

test('close estimates count half a check', () => {
  const { share } = passes('A', results('right', 'close', 'wrong', 'wrong'));
  assert.equal(share, 0.375);
});

test('missing the stated traffic fails, whatever else is right', () => {
  const allRight = results(...Array(9).fill('right'));
  const traffic: RuleResult = {
    rule: rule('traffic', 'traffic'),
    verdict: 'wrong',
    detail: '',
    nodeIds: [],
  };
  const outcome = passes('A', [...allRight, traffic]);
  assert.equal(outcome.trafficHeld, false);
  assert.equal(outcome.passed, false);
});

test('an attempt records the grade, the checks and a snapshot', () => {
  const { design } = board(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
      cache: 'cache',
    },
    ['users>lb', 'lb>a', 'lb>b', 'a>cache', 'b>cache'],
  );
  const key: AnswerKey = {
    reading: 'test/q',
    reviewed: '2026-12-21',
    rules: [
      { id: 'cache', type: 'component', kind: 'cache', says: 'Has a cache.' },
      {
        id: 'qps',
        type: 'estimate',
        prompt: 'QPS?',
        answer: 100,
        unit: 'a second',
        says: 'Works out QPS.',
      },
    ],
  };
  const { attempt } = gradeAttempt({
    design,
    report: computeScore(design)!,
    key,
    typed: new Map([['qps', '95']]),
    mode: 'exam',
    startedAt: 0,
    finishedAt: 23 * 60_000,
  });
  assert.equal(attempt.readingId, 'test/q');
  assert.equal(attempt.right, 2);
  assert.deepEqual(attempt.verdicts, { cache: 'right', qps: 'right' });
  assert.equal(attempt.snapshot.components, 4);
  assert.equal(duration(attempt), '23 min');
});

test('long attempts read in hours and minutes', () => {
  assert.equal(
    duration({ startedAt: 0, finishedAt: 65 * 60_000 }),
    '1 h 5 min',
  );
});

test('a sensible design clears the World 1 boss at its stated traffic', async () => {
  const { readFileSync } = await import('node:fs');
  const key: AnswerKey = JSON.parse(
    readFileSync(
      new URL(
        '../public/readings/primer/scaling-aws.key.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const { design, id } = board(
    {
      users: 'client',
      dns: 'dns',
      cdn: 'cdn',
      lb: 'load-balancer',
      app: 'app-server',
      cache: 'cache',
      db: 'sql-database',
      standby: 'sql-database',
      files: 'object-storage',
      metrics: 'metrics',
      alerts: 'alerting',
    },
    [
      'users>dns',
      'dns>cdn',
      'cdn>lb',
      'lb>app',
      'app>cache',
      'app>db',
      'db>standby',
      'app>files',
      'app>metrics',
      'metrics>alerts',
    ],
  );
  design.setCopies(id('app'), 15);
  // A CDN spares reads, not writes: at millions of users they need copies.
  design.setCopies(id('db'), 2);
  const typed = new Map([
    ['writes', '400'],
    ['reads', '40000'],
    ['storage', '1'],
  ]);
  const { attempt, results } = gradeAttempt({
    design,
    report: computeScore(design)!,
    key,
    typed,
    mode: 'exam',
    startedAt: 0,
    finishedAt: 1,
  });
  const missed = results
    .filter((r) => r.verdict !== 'right')
    .map((r) => r.rule.id);
  assert.ok(attempt.passed, `grade ${attempt.grade}, missed ${missed}`);
});
