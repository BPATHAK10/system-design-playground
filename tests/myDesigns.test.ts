import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardText,
  designKey,
  examBoardKey,
  freeName,
  newDesignId,
  questionBoardKey,
  savedDesigns,
  SCRATCH_KEY,
  type SavedDesign,
} from '../src/model/myDesigns.ts';
import type { Template } from '../src/model/templates.ts';

const board = (x = 0): Template => ({
  id: 'my-design',
  title: 'My design',
  summary: '',
  lesson: { problem: '', why: [], takeaways: [] },
  nodes: [{ id: 'a', kind: 'client', x, y: 0 }],
  cables: [],
});
const design = (name: string, savedAt: number): SavedDesign => ({
  name,
  savedAt,
  board: board(),
});

test('designs, question boards and exam boards each have their own place', () => {
  const keys = [
    designKey('abc'),
    questionBoardKey('primer/pastebin'),
    examBoardKey('primer/pastebin'),
    SCRATCH_KEY,
  ];
  assert.equal(new Set(keys).size, keys.length);
});

test('design ids differ, even from the same moment', () => {
  const now = 1_700_000_000_000;
  assert.notEqual(
    newDesignId(now, () => 0.1),
    newDesignId(now, () => 0.2),
  );
});

test('saved designs come newest first, with their ids', () => {
  const list = savedDesigns([
    ['design:old', design('Old', 1)],
    ['design:new', design('New', 2)],
  ]);
  assert.deepEqual(
    list.map((d) => [d.id, d.name]),
    [
      ['new', 'New'],
      ['old', 'Old'],
    ],
  );
});

test('a new design never takes a name already used', () => {
  assert.equal(freeName('Pastebin', []), 'Pastebin');
  assert.equal(freeName('Pastebin', ['Pastebin']), 'Pastebin 2');
  assert.equal(freeName('Pastebin', ['Pastebin', 'Pastebin 2']), 'Pastebin 3');
  assert.equal(freeName('  ', []), 'My design');
});

test('a board counts as changed when what it holds changes, not when cables settle', () => {
  assert.equal(boardText(board(10.2)), boardText(board(10.4)));
  assert.notEqual(boardText(board(10)), boardText(board(60)));
});
