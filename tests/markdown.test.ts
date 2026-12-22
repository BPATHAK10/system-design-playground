import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  markdownToReading,
  parseFrontMatter,
  splitChapters,
} from '../src/sources/markdown.ts';

const bases = {
  linkBase: 'https://example.com/repo/blob/main/docs/design/README.md',
  imageBase: 'https://raw.example.com/repo/main/docs/design/',
  resolveImage: (src: string) => `saved:${src}`,
};

test('the first # heading is the title and ## headings make sections', () => {
  const reading = markdownToReading(
    '# Design a thing\n\nWhy it matters.\n\n## Step 1\n\nA\n\n### Detail\n\n## Step 2\n\nB',
    bases,
  );
  assert.equal(reading.title, 'Design a thing');
  assert.deepEqual(reading.intro, [
    { type: 'paragraph', content: [{ text: 'Why it matters.' }] },
  ]);
  assert.deepEqual(
    reading.sections.map((section) => section.heading),
    ['Step 1', 'Step 2'],
  );
});

test('relative links point back to the original page', () => {
  const reading = markdownToReading(
    '# T\n\nSee [caching](../../README.md#cache) and [this](#below).',
    bases,
  );
  const links = (reading.intro[0] as { content: { href?: string }[] }).content
    .map((run) => run.href)
    .filter(Boolean);
  assert.deepEqual(links, [
    'https://example.com/repo/blob/main/README.md#cache',
    'https://example.com/repo/blob/main/docs/design/README.md#below',
  ]);
});

test('images are made absolute, then saved where the resolver says', () => {
  const reading = markdownToReading('# T\n\n![A diagram](diagram.png)', bases);
  assert.deepEqual(reading.intro, [
    {
      type: 'image',
      src: 'saved:https://raw.example.com/repo/main/docs/design/diagram.png',
      alt: 'A diagram',
      caption: '',
    },
  ]);
});

test('tables and code blocks come through', () => {
  const reading = markdownToReading(
    '# T\n\n| Op | Time |\n|---|---|\n| Read | 1 ms |\n\n```\na = 1\n```',
    bases,
  );
  assert.deepEqual(reading.intro, [
    {
      type: 'table',
      rows: [
        ['Op', 'Time'],
        ['Read', '1 ms'],
      ],
    },
    { type: 'code', text: 'a = 1' },
  ]);
});

test('a long file splits into chapters, ignoring # comments in code', () => {
  const chapters = splitChapters(
    '# One\n\ntext\n\n```sh\n# not a chapter\n```\n\n# Two\n\nmore',
  );
  assert.deepEqual(
    chapters.map((chapter) => chapter.title),
    ['One', 'Two'],
  );
  assert.match(chapters[0].markdown, /# not a chapter/);
});

test('front matter gives values and lists, and the body after it', () => {
  const { data, body } = parseFrontMatter(
    '---\ntitle: "Chat apps"\ndraft: false\ncategories:\n  - how-it-works\n  - messaging\n---\n\nBody text',
  );
  assert.deepEqual(data, {
    title: 'Chat apps',
    draft: 'false',
    categories: ['how-it-works', 'messaging'],
  });
  assert.equal(body.trim(), 'Body text');
});
