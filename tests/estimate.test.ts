import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  estimateQuestions,
  judge,
  parseGuess,
  type Question,
} from '../src/simulation/estimate.ts';
import { computeScore } from '../src/simulation/score.ts';
import { board } from './board.ts';

/** One client on one server, with the client set to an exact user count. */
function oneServer(users: number) {
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  design.getNode(id('users')).users = users;
  return { design, id };
}

function questionsFor(users: number, worstDay = false) {
  const { design, id } = oneServer(users);
  return {
    id,
    questions: estimateQuestions(design, computeScore(design)!, worstDay),
  };
}

const find = (questions: Question[], prefix: string) =>
  questions.find((question) => question.id.startsWith(prefix))!;

test('typed numbers can have commas, units and k or m', () => {
  assert.deepEqual(
    ['1,000', '$15.18', '83%', '8.3 ms', '1.2k', '1m', ' 580 '].map(parseGuess),
    [1000, 15.18, 83, 8.3, 1200, 1_000_000, 580],
  );
  assert.equal(parseGuess('about 500'), null);
  assert.equal(parseGuess(''), null);
});

test('within 10% is right, within 25% close, further is wrong', () => {
  assert.equal(judge(580, 578.7), 'right');
  assert.equal(judge(650, 578.7), 'close');
  assert.equal(judge(1000, 578.7), 'wrong');
  assert.equal(judge(0, 0), 'right');
});

test('a million users send about 579 requests a second', () => {
  const question = find(questionsFor(1_000_000).questions, 'requests');
  assert.equal(question.kind, 'number');
  assert.ok(
    question.kind === 'number' && Math.abs(question.answer - 578.7) < 0.1,
  );
  assert.deepEqual(question.working, [
    '1,000,000 users × 50 requests a day = 50,000,000 a day.',
    '÷ 86,400 seconds in a day = 579 a second.',
  ]);
});

test('the worst day triples the requests', () => {
  const question = find(questionsFor(1_000_000, true).questions, 'requests');
  assert.ok(question.kind === 'number' && Math.round(question.answer) === 1736);
  assert.match(question.working.at(-1)!, /× 3 for the worst day's rush/);
});

test('how busy the busiest part is: its requests ÷ its capacity', () => {
  const { questions, id } = questionsFor(1_000_000);
  const question = find(questions, 'load');
  assert.equal(question.id, `load:${id('app')}`);
  assert.ok(question.kind === 'number' && Math.round(question.answer) === 83);
  assert.match(question.working[1], /÷ its capacity of 700 a second = 83%/);
});

test('p50 is worked out part by part from 1 ÷ (capacity − requests)', () => {
  const question = find(questionsFor(1_000_000).questions, 'p50');
  assert.match(question.working.join('\n'), /1 ÷ \(700 − 579\) s = 8\.2 ms/);
  assert.ok(
    question.kind === 'number' && Math.abs(question.answer - 5.71) < 0.01,
  );
});

test('when something is too busy, the question is whether answers arrive', () => {
  const { questions } = questionsFor(2_000_000);
  assert.equal(find(questions, 'p50'), undefined);
  const arrives = find(questions, 'arrives');
  assert.ok(arrives.kind === 'choice' && arrives.answer === 'no');
});

test('the cost is worked out from hourly prices and hours in a month', () => {
  const question = find(questionsFor(1_000).questions, 'cost');
  assert.match(question.working[0], /\$0\.0208 × 730 hours = \$15\.18/);
  assert.ok(
    question.kind === 'number' && Math.abs(question.answer - 15.184) < 1e-9,
  );
});

test('what breaks first on the worst day is whatever goes over 100%', () => {
  const crowded = questionsFor(1_000_000);
  const breaks = find(crowded.questions, 'breaks');
  assert.ok(breaks.kind === 'choice' && breaks.answer === crowded.id('app'));
  const quiet = find(questionsFor(1_000).questions, 'breaks');
  assert.ok(quiet.kind === 'choice' && quiet.answer === 'nothing');
});

test('the network line appears only when the request crosses a cable', () => {
  const direct = find(questionsFor(1_000).questions, 'p50');
  assert.ok(!direct.working.some((line) => line.includes('on the network')));
  const { design } = board(
    { users: 'client', app: 'app-server', db: 'sql-database' },
    ['users>app', 'app>db'],
  );
  const twoHops = find(
    estimateQuestions(design, computeScore(design)!, false),
    'p50',
  );
  assert.ok(
    twoHops.working.some((line) => line.startsWith('+ 1 hop × 0.5 ms')),
  );
});

test('guesses can be written with words, a decimal comma or a trailing point', () => {
  assert.deepEqual(
    ['1 million', '2 thousand', '0,5', '5.', '1,000,000', '3b'].map(parseGuess),
    [1_000_000, 2_000, 0.5, 5, 1_000_000, 3_000_000_000],
  );
});
