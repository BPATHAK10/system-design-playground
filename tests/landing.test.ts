import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { REPO_URL } from '../src/landing/github.ts';

const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
// The Map, the Library, In a nutshell and Help open over the board, not as one.
const PAGES = ['map', 'library', 'nutshell', 'help'];
const linkedBoards = [...landing.matchAll(/href="app\/#([\w-]+)"/g)]
  .map(([, id]) => id)
  .filter((id) => !PAGES.includes(id));

const boardFolders = [
  '../src/content/templates/',
  '../src/content/templates/foundations/',
];
const boardIds = boardFolders.flatMap((folder) => {
  const url = new URL(folder, import.meta.url);
  return readdirSync(url)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(new URL(file, url), 'utf8')).id);
});

test('every board the landing page links to exists', () => {
  const missing = linkedBoards.filter((id) => !boardIds.includes(id));
  assert.deepEqual(missing, []);
});

test('the landing page credits the project it is built on', () => {
  assert.ok(landing.includes(REPO_URL));
  assert.match(landing, /Built on/);
});

test('the landing page goes straight to the Map, the Library, In a nutshell and Help', () => {
  for (const page of PAGES) assert.ok(landing.includes(`href="app/#${page}"`));
});
