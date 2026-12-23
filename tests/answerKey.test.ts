import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  asAnswerKey,
  checkRule,
  checkRules,
  ruleProblems,
  type Rule,
} from '../src/simulation/answerKey.ts';
import { board, usersSending } from './board.ts';

const withoutCache = () =>
  board(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
      db: 'sql-database',
    },
    ['users>lb', 'lb>a', 'lb>b', 'a>db', 'b>db'],
  );

const withCache = () =>
  board(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
      cache: 'cache',
      db: 'sql-database',
    },
    ['users>lb', 'lb>a', 'lb>b', 'a>cache', 'b>cache', 'a>db', 'b>db'],
  );

const cacheRule: Rule = {
  id: 'cache',
  type: 'component',
  kind: 'cache',
  says: 'Popular links are read from a cache.',
};

test('a component rule fails without that component, and passes with it', () => {
  const failed = checkRule(withoutCache().design, cacheRule);
  assert.equal(failed.verdict, 'wrong');
  assert.match(failed.detail, /No Cache/);
  const { design, id } = withCache();
  const passed = checkRule(design, cacheRule);
  assert.equal(passed.verdict, 'right');
  assert.deepEqual(passed.nodeIds, [id('cache')]);
});

test('a component nothing reaches does not count', () => {
  const { design } = board(
    { users: 'client', app: 'app-server', cache: 'cache' },
    ['users>app'],
  );
  assert.equal(checkRule(design, cacheRule).verdict, 'wrong');
});

test('a path rule follows cables through other components', () => {
  const rule: Rule = {
    id: 'reads',
    type: 'path',
    through: ['client', 'app-server', 'cache'],
    says: 'Servers read through a cache.',
  };
  assert.equal(checkRule(withCache().design, rule).verdict, 'right');
  assert.equal(checkRule(withoutCache().design, rule).verdict, 'wrong');
});

test('a redundancy rule names the copies that are alone', () => {
  const rule: Rule = {
    id: 'servers',
    type: 'redundant',
    kind: 'app-server',
    says: 'No single server can take it down.',
  };
  assert.equal(checkRule(withoutCache().design, rule).verdict, 'right');
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  const alone = checkRule(design, rule);
  assert.equal(alone.verdict, 'wrong');
  assert.deepEqual(alone.nodeIds, [id('app')]);
});

test('a redundancy rule counts only parts that traffic reaches', () => {
  const rule: Rule = {
    id: 'db',
    type: 'redundant',
    kind: 'sql-database',
    says: 'The database has a copy.',
  };
  const loose = board(
    { users: 'client', app: 'app-server', db: 'sql-database' },
    ['users>app'],
  );
  assert.equal(checkRule(loose.design, rule).verdict, 'wrong');
  assert.match(checkRule(loose.design, rule).detail, /No traffic reaches/);
});

test('a redundancy rule checks workers behind a queue too', () => {
  const rule: Rule = {
    id: 'workers',
    type: 'redundant',
    kind: 'worker',
    says: 'More than one worker.',
  };
  const nodes = { users: 'client', app: 'app-server', q: 'queue' };
  const one = board({ ...nodes, w: 'worker' }, ['users>app', 'app>q', 'q>w']);
  const two = board({ ...nodes, w: 'worker', v: 'worker' }, [
    'users>app',
    'app>q',
    'q>w',
    'q>v',
  ]);
  assert.equal(checkRule(one.design, rule).verdict, 'wrong');
  assert.equal(checkRule(two.design, rule).verdict, 'right');
});

test('a part standing for several copies counts as that many', () => {
  const rule: Rule = {
    id: 'servers',
    type: 'component',
    kind: 'app-server',
    min: 2,
    says: 'At least two servers.',
  };
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  assert.equal(checkRule(design, rule).verdict, 'wrong');
  design.setCopies(id('app'), 2);
  assert.equal(checkRule(design, rule).verdict, 'right');
});

test('a traffic rule checks the stated users, not the board’s own', () => {
  const rule = (users: number): Rule => ({
    id: 'traffic',
    type: 'traffic',
    users,
    day: 'average',
    says: 'Holds the stated traffic.',
  });
  const { design } = withoutCache();
  // Two servers take 1,400 a second: 1,000 fits, 2,000 doesn't.
  assert.equal(checkRule(design, rule(usersSending(1000))).verdict, 'right');
  const over = checkRule(design, rule(usersSending(2000)));
  assert.equal(over.verdict, 'wrong');
  assert.match(over.detail, /some requests fail/);
});

test('estimates are marked like the Work it out panel', () => {
  const rule: Rule = {
    id: 'qps',
    type: 'estimate',
    prompt: 'Write QPS',
    answer: 1160,
    unit: 'a second',
    says: 'Works out the write rate.',
  };
  const { design } = withoutCache();
  assert.equal(checkRule(design, rule, '1,200').verdict, 'right');
  assert.equal(checkRule(design, rule, '1400').verdict, 'close');
  assert.equal(checkRule(design, rule, '').verdict, 'blank');
});

test('choices are right only with the answer, and every rule is checked', () => {
  const rule: Rule = {
    id: 'redirect',
    type: 'choice',
    prompt: 'Which redirect lets you count clicks?',
    options: ['301', '302'],
    answer: '302',
    says: 'Knows why 302 keeps analytics.',
  };
  const { design } = withoutCache();
  const results = checkRules(
    design,
    [rule, cacheRule],
    new Map([['redirect', '302']]),
  );
  assert.deepEqual(
    results.map((r) => r.verdict),
    ['right', 'wrong'],
  );
});

test('badly shaped rules are reported', () => {
  assert.deepEqual(ruleProblems(cacheRule), []);
  assert.match(
    ruleProblems({ ...cacheRule, kind: 'mainframe' }).join(),
    /unknown component "mainframe"/,
  );
  assert.match(
    ruleProblems({
      id: 'c',
      type: 'choice',
      prompt: '?',
      options: ['a'],
      answer: 'b',
      says: 'x',
    }).join(),
    /one of the options/,
  );
});

test('a key read from a file is used only when its rules are sound', () => {
  const rule = {
    id: 'db',
    type: 'component',
    kind: 'sql-database',
    says: 'A database.',
  };
  assert.ok(asAnswerKey({ rules: [rule] }));
  assert.equal(asAnswerKey(null), null);
  assert.equal(asAnswerKey({ rules: 'none' }), null);
  assert.equal(asAnswerKey({ rules: [{ ...rule, kind: 'teleporter' }] }), null);
  assert.equal(asAnswerKey({ rules: [{ ...rule, type: 'magic' }] }), null);
});
