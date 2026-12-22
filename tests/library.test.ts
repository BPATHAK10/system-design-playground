import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assetUrl,
  entryShown,
  libraryEntries,
  LINK_SOURCES,
  loadLibrary,
  lookAlikes,
  matchesFilter,
  NO_FILTERS,
  readingsAbout,
  safeHref,
  type LibraryEntry,
  type Shelf,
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

const shelf: Shelf = {
  name: 'System Design 101',
  author: 'ByteByteGo',
  license: 'CC BY-NC-ND 4.0',
  url: 'https://example.com',
  personal: true,
  items: [
    {
      id: 'sd101/git',
      title: 'How Git Works',
      kind: 'reading',
      file: 'sd101/git.json',
      group: 'Devtools productivity',
      url: '/private-content/sd101/git.json',
    },
    {
      id: 'primer/pastebin',
      title: 'Design Pastebin.com (or Bit.ly)',
      kind: 'question',
      file: 'primer/pastebin.json',
      url: '/readings/primer/pastebin.json',
    },
  ],
};
const worlds = [
  { levels: [{ board: 'hello-world' }], bosses: [] },
  { levels: [], bosses: ['primer/pastebin'] },
];

test('library rows know their kind, topic and the world they belong to', () => {
  const cards = [
    {
      name: 'System Design School',
      url: 'https://example.com',
      why: 'Linked',
      cards: [
        {
          id: 'sds/pastebin',
          title: 'Pastebin',
          url: 'https://example.com/p',
          keys: ['primer/pastebin'],
        },
        { id: 'sds/maps', title: 'Maps', url: 'https://example.com/m' },
      ],
    },
  ];
  const rows = libraryEntries([shelf], cards, worlds);
  assert.deepEqual(
    rows.map(({ id, kind, topic, world }) => [id, kind, topic, world]),
    [
      ['sd101/git', 'reading', 'Devtools productivity', 0],
      ['primer/pastebin', 'question', '', 2],
      ['sds/pastebin', 'link', '', 2],
      ['sds/maps', 'link', '', 0],
    ],
  );
});

const row = (id: string, change: Partial<LibraryEntry> = {}): LibraryEntry => ({
  id,
  title: id,
  kind: 'reading',
  source: 'System Design 101',
  topic: '',
  world: 0,
  ...change,
});
const marks = (done: string[] = [], hidden: string[] = []) => ({
  isDone: (id: string) => done.includes(id),
  isHidden: (id: string) => hidden.includes(id),
  lookAlikes: new Map([['a', ['b']]]),
});

test('a hidden row only shows when hidden rows are asked for', () => {
  const hidden = marks([], ['a']);
  assert.equal(entryShown(row('a'), NO_FILTERS, hidden), false);
  assert.equal(
    entryShown(row('a'), { ...NO_FILTERS, status: 'hidden' }, hidden),
    true,
  );
  assert.equal(
    entryShown(row('b'), { ...NO_FILTERS, status: 'hidden' }, hidden),
    false,
  );
});

test('rows can be filtered by done, kind, topic, level and look-alikes', () => {
  const done = marks(['a']);
  const todo = { ...NO_FILTERS, status: 'todo' as const };
  assert.equal(entryShown(row('a'), todo, done), false);
  assert.equal(entryShown(row('b'), todo, done), true);
  assert.equal(
    entryShown(row('a'), { ...NO_FILTERS, status: 'done' }, done),
    true,
  );
  assert.equal(
    entryShown(row('a'), { ...NO_FILTERS, kind: 'question' }, done),
    false,
  );
  assert.equal(
    entryShown(
      row('a', { topic: 'Security' }),
      { ...NO_FILTERS, topic: 'Security' },
      done,
    ),
    true,
  );
  assert.equal(
    entryShown(row('a', { world: 2 }), { ...NO_FILTERS, world: 1 }, done),
    false,
  );
  assert.equal(
    entryShown(row('b'), { ...NO_FILTERS, status: 'look-alikes' }, done),
    false,
  );
});

test('titles that say the same thing in other words are found together', () => {
  const alike = lookAlikes([
    { id: 'git-1', title: 'How does Git Work?' },
    { id: 'git-2', title: 'How Git Works' },
    { id: 'caching', title: 'Top 5 Caching Strategies' },
    { id: 'caching-2', title: 'Top Caching Strategies' },
    { id: 'http', title: 'HTTP/1 -> HTTP/2 -> HTTP/3' },
    { id: 'https', title: 'How does HTTPS work?' },
    { id: 'firewall', title: 'Top 6 Firewall Use Cases' },
    { id: 'search', title: 'Top 6 Elasticsearch Use Cases' },
  ]);
  assert.deepEqual(alike.get('git-1'), ['How Git Works']);
  assert.deepEqual(alike.get('caching-2'), ['Top 5 Caching Strategies']);
  assert.equal(alike.has('https'), false);
  assert.equal(alike.has('firewall'), false);
});

test('a component lists the readings that name it or one of its examples', () => {
  const titles = [
    'What is a Load Balancer?',
    'Load balancing algorithms',
    'Top 5 Caching Strategies',
    'How Big Keys Impact Redis Persistence',
    'How does gRPC work?',
  ].map((title) => ({ title }));
  const about = (label: string, examples: string[] = []) =>
    readingsAbout({ label, info: { examples } }, titles).map((t) => t.title);
  assert.deepEqual(about('Load Balancer'), [
    'What is a Load Balancer?',
    'Load balancing algorithms',
  ]);
  assert.deepEqual(about('Cache', ['Redis']), [
    'Top 5 Caching Strategies',
    'How Big Keys Impact Redis Persistence',
  ]);
  assert.deepEqual(about('Worker', ['Apache Celery']), []);
});
