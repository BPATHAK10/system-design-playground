import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tidyInlines, toBlocks, toSections } from '../src/sources/article.ts';
import { parseHtml } from '../src/sources/html.ts';

const blocksOf = (html: string) =>
  toBlocks(parseHtml(html), (src) => `saved/${src}`);

test('paragraphs keep links and formatting as separate runs', () => {
  assert.deepEqual(
    blocksOf(
      '<p>Use a <strong>cache</strong>, see <a href="https://x.dev">docs</a>.</p>',
    ),
    [
      {
        type: 'paragraph',
        content: [
          { text: 'Use a ' },
          { text: 'cache', style: 'strong' },
          { text: ', see ' },
          { text: 'docs', href: 'https://x.dev' },
          { text: '.' },
        ],
      },
    ],
  );
});

test('whitespace collapses like a browser shows it', () => {
  assert.deepEqual(blocksOf('<p>\n  one\n   two <em> three</em>  </p>'), [
    {
      type: 'paragraph',
      content: [{ text: 'one two ' }, { text: 'three', style: 'em' }],
    },
  ]);
});

test('a line break stays a line break', () => {
  assert.deepEqual(
    tidyInlines([{ text: 'a ' }, { text: '\n' }, { text: ' b' }]),
    [{ text: 'a\nb' }],
  );
});

test('lists keep nesting as depth and skip empty items', () => {
  assert.deepEqual(
    blocksOf('<ul><li><p>Pros</p><ul><li>fast</li></ul></li><li> </li></ul>'),
    [
      {
        type: 'list',
        ordered: false,
        items: [
          { depth: 0, content: [{ text: 'Pros' }] },
          { depth: 1, content: [{ text: 'fast' }] },
        ],
      },
    ],
  );
});

test('figures become images saved where the resolver says, with captions', () => {
  assert.deepEqual(
    blocksOf(
      '<figure><div><img src="a.png" alt="A diagram"></div><div><figcaption>Figure 1</figcaption></div></figure>',
    ),
    [
      {
        type: 'image',
        src: 'saved/a.png',
        alt: 'A diagram',
        caption: 'Figure 1',
      },
    ],
  );
});

test('code keeps its line breaks and tables keep their cells', () => {
  assert.deepEqual(
    blocksOf(
      '<pre><code>a = 1\n  b = 2\n</code></pre><table><thead><tr><th>Op</th><th>Time</th></tr></thead><tbody><tr><td>Read</td><td> 1 ms </td></tr></tbody></table>',
    ),
    [
      { type: 'code', text: 'a = 1\n  b = 2' },
      {
        type: 'table',
        rows: [
          ['Op', 'Time'],
          ['Read', '1 ms'],
        ],
      },
    ],
  );
});

test('buttons and icons around the content are left out', () => {
  assert.deepEqual(
    blocksOf(
      '<div><button><span>Mark complete</span></button><svg><path/></svg></div>',
    ),
    [],
  );
});

test('content splits into sections at each h2, after an introduction', () => {
  const { intro, sections } = toSections(
    blocksOf(
      '<p>Intro</p><h2>Step 1</h2><p>A</p><h3>Detail</h3><h2>Step 2</h2>',
    ),
  );
  assert.deepEqual(intro, [
    { type: 'paragraph', content: [{ text: 'Intro' }] },
  ]);
  assert.deepEqual(
    sections.map((section) => [section.heading, section.blocks.length]),
    [
      ['Step 1', 2],
      ['Step 2', 0],
    ],
  );
});

test('images inside a paragraph, even inside a link, become image blocks', () => {
  assert.deepEqual(
    blocksOf(
      '<p>Look:</p><p><a href="big.png"><img src="a.png" alt="A"></a></p>',
    ),
    [
      { type: 'paragraph', content: [{ text: 'Look:' }] },
      { type: 'image', src: 'saved/a.png', alt: 'A', caption: '' },
    ],
  );
});
