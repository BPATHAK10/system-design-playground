import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assetUrl,
  LINK_SOURCES,
  loadLibrary,
  matchesFilter,
  safeHref,
} from '../src/content/library.ts';

const primerIndex = {
  sources: [
    {
      name: 'System Design Primer',
      author: 'Donne Martin',
      license: 'CC BY 4.0',
      url: 'https://github.com/donnemartin/system-design-primer',
      personal: false,
      items: [
        {
          id: 'primer/pastebin',
          title: 'Design Pastebin.com (or Bit.ly)',
          kind: 'question',
          file: 'primer/pastebin.json',
        },
      ],
    },
  ],
};

test('the library lists readings with the address of each file', async () => {
  const shelves = await loadLibrary('/', async (url) =>
    url === '/readings/index.json' ? primerIndex : null,
  );
  assert.equal(shelves.length, 1);
  assert.equal(shelves[0].items[0].url, '/readings/primer/pastebin.json');
});

test('without personal copies, only the committed readings are listed', async () => {
  const asked: string[] = [];
  const shelves = await loadLibrary('/', async (url) => {
    asked.push(url);
    return url.startsWith('/readings/') ? primerIndex : null;
  });
  assert.deepEqual(asked, [
    '/readings/index.json',
    '/private-content/index.json',
  ]);
  assert.deepEqual(
    shelves.map((shelf) => shelf.name),
    ['System Design Primer'],
  );
});

test('figures are found next to their reading, or where they already are', () => {
  const page = 'http://localhost:5173/app/';
  assert.equal(
    assetUrl('/readings/primer/pastebin.json', 'images/pastebin/a.png', page),
    'http://localhost:5173/readings/primer/images/pastebin/a.png',
  );
  assert.equal(
    assetUrl(
      '/private-content/sd101/x.json',
      'https://cdn.example/d.png',
      page,
    ),
    'https://cdn.example/d.png',
  );
});

test('only web and mail links are kept from copied text', () => {
  assert.equal(safeHref('https://example.com/a'), 'https://example.com/a');
  assert.equal(safeHref('mailto:a@example.com'), 'mailto:a@example.com');
  assert.equal(safeHref('javascript:alert(1)'), null);
  assert.equal(safeHref('not a url'), null);
});

test('the filter matches every typed word, in any order and case', () => {
  assert.ok(matchesFilter('Design A URL Shortener', 'url design'));
  assert.ok(!matchesFilter('Design A URL Shortener', 'url cache'));
  assert.ok(matchesFilter('Anything', ''));
});

test('linked questions open their own page, and answers stay separate', () => {
  const school = LINK_SOURCES.find((s) => s.name === 'System Design School')!;
  const card = school.cards.find((c) => c.id === 'sds/url-shortener')!;
  assert.equal(
    card.url,
    'https://systemdesignschool.io/problems/url-shortener',
  );
  assert.notEqual(card.answerUrl, card.url);
  const ids = LINK_SOURCES.flatMap((s) => s.cards.map((c) => c.id));
  assert.equal(new Set(ids).size, ids.length);
});
