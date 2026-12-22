import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HELP, helpMatches } from '../src/ui/help.ts';

const boardIds = [
  '../src/content/templates/',
  '../src/content/templates/foundations/',
].flatMap((folder) => {
  const url = new URL(folder, import.meta.url);
  return readdirSync(url)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(new URL(file, url), 'utf8')).id);
});

test('every guide has its own id, a title and steps to follow', () => {
  const ids = HELP.guides.map((guide) => guide.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const guide of HELP.guides) {
    assert.ok(guide.title.trim(), guide.id);
    assert.ok(guide.steps.length >= 2, guide.id);
    assert.ok(
      guide.steps.every((step) => step.trim()),
      guide.id,
    );
  }
});

test('every Try it opens a board or page that exists', () => {
  for (const { id, try: target } of HELP.guides) {
    if (!target) continue;
    assert.ok(target.label.trim(), id);
    if (target.board !== undefined) {
      assert.ok(target.board === '' || boardIds.includes(target.board), id);
    } else {
      assert.ok(
        ['map', 'library', 'nutshell', 'account'].includes(target.page!),
        id,
      );
    }
  }
});

test('every question is asked as one and answered', () => {
  assert.ok(HELP.faq.length >= 10);
  for (const { q, a } of HELP.faq) {
    assert.match(q, /\?$/);
    assert.ok(a.trim().length > 20, q);
  }
});

test('the search finds a guide by any of its words, in any order', () => {
  assert.ok(
    helpMatches('Practice and exams: a boss clears with a B', 'boss exam'),
  );
  assert.ok(!helpMatches('Practice and exams', 'pencil'));
});

test('the help names every keyboard shortcut the board knows', () => {
  const keys = HELP.guides
    .find((guide) => guide.id === 'keys')!
    .steps.join(' ');
  for (const shortcut of [
    'Ctrl/⌘+Z',
    'Delete',
    'Ctrl/⌘+S',
    'F fits',
    'Esc',
    '?',
  ]) {
    assert.ok(keys.includes(shortcut), shortcut);
  }
});
