import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { copiesOf, Design } from '../src/model/design.ts';
import type { Template } from '../src/model/templates.ts';
import {
  buildAnswerBoard,
  usualWiring,
} from '../src/simulation/answerBoard.ts';
import {
  checkRules,
  ON_THE_BOARD,
  type AnswerKey,
  type Rule,
} from '../src/simulation/answerKey.ts';

const inFolder = (folder: string, ending: string) => {
  const url = new URL(folder, import.meta.url);
  return existsSync(url)
    ? readdirSync(url)
        .filter((file) => file.endsWith(ending))
        .map((file) => JSON.parse(readFileSync(new URL(file, url), 'utf8')))
    : [];
};
const templates: Template[] = [
  ...inFolder('../src/content/templates/', '.json'),
  ...inFolder('../src/content/templates/foundations/', '.json'),
];
const wiring = usualWiring(templates);
// Personal copies' keys are checked too, where they exist.
const keys: AnswerKey[] = [
  '../public/readings/primer/',
  '../public/private-content/bytebytego/',
  '../public/private-content/karan/',
].flatMap((folder) => inFolder(folder, '.key.json'));

// A rule without its says, which these tests don't need.
type Draft = Rule extends infer R
  ? R extends Rule
    ? Omit<R, 'says'>
    : never
  : never;
const keyOf = (rules: Draft[]): AnswerKey => ({
  reading: 'test',
  reviewed: '2026-12-22',
  rules: rules.map((rule) => ({ says: 'test', ...rule }) as Rule),
});
const kindsOf = (design: Design) =>
  design.cables.map(
    ({ from, to }) =>
      `${design.getNode(from.nodeId).kind}>${design.getNode(to.nodeId).kind}`,
  );

test('the lesson boards say how each kind is usually wired', () => {
  assert.equal(wiring.get('load-balancer')?.[0], 'client');
  assert.equal(wiring.get('sql-database')?.[0], 'app-server');
  assert.equal(wiring.get('worker')?.[0], 'queue');
});

test("every answer key's design passes its own board checks", () => {
  assert.ok(keys.length >= 8);
  for (const key of keys) {
    const design = new Design();
    buildAnswerBoard(design, key, wiring);
    const onBoard = key.rules.filter((rule) => ON_THE_BOARD.has(rule.type));
    const failing = checkRules(design, onBoard)
      .filter((result) => result.verdict !== 'right')
      .map((result) => `${key.reading} ${result.rule.id}: ${result.detail}`);
    assert.deepEqual(failing, []);
  }
});

test('the paths a key quotes are wired as it says', () => {
  const design = new Design();
  buildAnswerBoard(
    design,
    keyOf([
      {
        id: 'a',
        type: 'path',
        through: ['client', 'load-balancer', 'app-server'],
      },
      { id: 'b', type: 'path', through: ['app-server', 'cache'] },
    ]),
    wiring,
  );
  assert.deepEqual(kindsOf(design).sort(), [
    'app-server>cache',
    'client>load-balancer',
    'load-balancer>app-server',
  ]);
});

test('parts a key leaves loose are wired the way the lesson boards wire them', () => {
  const design = new Design();
  const notes = buildAnswerBoard(
    design,
    keyOf([
      { id: 'a', type: 'component', kind: 'sql-database' },
      { id: 'b', type: 'component', kind: 'app-server' },
      { id: 'c', type: 'component', kind: 'load-balancer' },
    ]),
    wiring,
  );
  assert.deepEqual(kindsOf(design).sort(), [
    'app-server>sql-database',
    'client>load-balancer',
    'load-balancer>app-server',
  ]);
  assert.deepEqual(notes.wiredAsUsual.sort(), [
    'app-server',
    'load-balancer',
    'sql-database',
  ]);
});

test('redundancy gives a part a copy, and copies are added until the traffic holds', () => {
  const design = new Design();
  const key = keyOf([
    {
      id: 'a',
      type: 'path',
      through: ['client', 'load-balancer', 'app-server'],
    },
    { id: 'b', type: 'redundant', kind: 'load-balancer' },
    { id: 'c', type: 'traffic', users: 10_000_000, day: 'average' },
  ]);
  const notes = buildAnswerBoard(design, key, wiring);
  const ofKind = (kind: string) =>
    design.nodes.find((node) => node.kind === kind)!;
  assert.ok(copiesOf(ofKind('load-balancer')) >= 2);
  assert.ok(copiesOf(ofKind('app-server')) > 1);
  assert.equal(notes.sizedFor, 10_000_000);
  assert.ok(
    checkRules(design, key.rules).every((result) => result.verdict === 'right'),
  );
});

test('the answer replaces whatever was on the board', () => {
  const design = new Design();
  design.addNode('queue', { x: 0, y: 0 });
  buildAnswerBoard(
    design,
    keyOf([{ id: 'a', type: 'component', kind: 'cache' }]),
    wiring,
  );
  assert.deepEqual(design.nodes.map((node) => node.kind).sort(), [
    'cache',
    'client',
  ]);
});

test('a part no lesson board wires yet hangs from a server', () => {
  const design = new Design();
  buildAnswerBoard(
    design,
    keyOf([
      { id: 'a', type: 'path', through: ['client', 'app-server'] },
      { id: 'b', type: 'component', kind: 'notification-service' },
    ]),
    wiring,
  );
  assert.ok(kindsOf(design).includes('app-server>notification-service'));
});
