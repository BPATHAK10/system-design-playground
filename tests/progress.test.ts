import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  bossKey,
  levelKey,
  WORLDS,
  worldStates,
  type LevelRef,
  type World,
} from '../src/model/progress.ts';

const worlds: World[] = [
  {
    id: 'one',
    title: 'One',
    summary: '',
    levels: [{ board: 'a' }, { board: 'b' }, { reading: 'private/c' }],
    bosses: ['primer/x'],
  },
  {
    id: 'two',
    title: 'Two',
    summary: '',
    levels: [{ board: 'd' }],
    bosses: ['primer/y'],
  },
];

const ref = (r: LevelRef) => levelKey(r);

test('the first world is open, the next opens once a boss is cleared', () => {
  const before = worldStates(worlds, {
    isDone: () => false,
    isHere: () => true,
    isCleared: () => false,
  });
  assert.deepEqual(
    before.map((s) => s.unlocked),
    [true, false],
  );
  const after = worldStates(worlds, {
    isDone: () => false,
    isHere: () => true,
    isCleared: (id) => id === 'primer/x',
  });
  assert.deepEqual(
    after.map((s) => s.unlocked),
    [true, true],
  );
});

test('a boss cleared out of order opens nothing until its own world is open', () => {
  const three: World[] = [
    ...worlds,
    { id: 'three', title: 'Three', summary: '', levels: [], bosses: ['z'] },
  ];
  const states = worldStates(three, {
    isDone: () => false,
    isHere: () => true,
    isCleared: (id) => id === 'primer/y',
  });
  assert.deepEqual(
    states.map((s) => [s.unlocked, s.cleared]),
    [
      [true, false],
      [false, false],
      [false, false],
    ],
  );
});

test('levels only count where they are here, and done ones are counted', () => {
  const [one] = worldStates(worlds, {
    isDone: (r) => ref(r) === 'done:board:a',
    isHere: (r) => 'board' in r,
    isCleared: () => false,
  });
  assert.deepEqual([one.done, one.total], [1, 2]);
});

test('progress keys name the board or reading', () => {
  assert.equal(levelKey({ board: 'hello-world' }), 'done:board:hello-world');
  assert.equal(
    levelKey({ reading: 'primer/pastebin' }),
    'done:read:primer/pastebin',
  );
  assert.equal(bossKey('primer/pastebin'), 'cleared:primer/pastebin');
});

test('every board in the worlds is a lesson board that exists', () => {
  // Read from disk: the board library itself is gathered by Vite.
  const root = new URL('../src/content/templates/', import.meta.url);
  const boards = new Set(
    readdirSync(root, { recursive: true })
      .filter((file) => String(file).endsWith('.json'))
      .map(
        (file) =>
          JSON.parse(readFileSync(new URL(String(file), root), 'utf8')).id,
      ),
  );
  for (const world of WORLDS) {
    for (const level of world.levels) {
      if ('board' in level) assert.ok(boards.has(level.board), level.board);
    }
  }
});

test('every boss has an answer key, and primer ones are committed', () => {
  const index = JSON.parse(
    readFileSync(
      new URL('../public/readings/index.json', import.meta.url),
      'utf8',
    ),
  );
  const primer = new Set(
    index.sources.flatMap((s: { items: { id: string }[] }) =>
      s.items.map((i) => i.id),
    ),
  );
  for (const world of WORLDS) {
    assert.ok(
      world.bosses.some((id) => primer.has(id)),
      `${world.id} has a primer boss`,
    );
    for (const id of world.bosses) {
      const [folder, slug] = id.split('/');
      const base =
        folder === 'primer' ? 'readings/primer' : `private-content/${folder}`;
      const key = new URL(
        `../public/${base}/${slug}.key.json`,
        import.meta.url,
      );
      if (folder === 'primer') assert.ok(existsSync(key), id);
      else assert.ok(['bytebytego', 'karan'].includes(folder), id);
    }
  }
});

test('no level or boss appears twice', () => {
  const all = WORLDS.flatMap((w) => [...w.levels.map(levelKey), ...w.bosses]);
  assert.equal(new Set(all).size, all.length);
});
