import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COURSE,
  freeChapters,
  originalImageUrl,
  parseChapter,
} from '../src/sources/byteByteGo.ts';

const page = (toc: object[], article = '') => `<html><body>
<main>${article}</main>
<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: { pageProps: { toc } },
})}</script></body></html>`;

test('only free chapters are listed, with their links', () => {
  const contents = page([
    { id: 'intro', chapter: 0, title: 'Intro', free: true },
    { id: 'paid-chapter', chapter: 1, title: 'Paid' },
    { id: 'design-a-thing', chapter: 2, title: 'Design A Thing', free: true },
  ]);
  assert.deepEqual(freeChapters(contents), [
    { slug: 'intro', chapter: 0, title: 'Intro', url: `${COURSE.url}/intro` },
    {
      slug: 'design-a-thing',
      chapter: 2,
      title: 'Design A Thing',
      url: `${COURSE.url}/design-a-thing`,
    },
  ]);
});

test('chapters whose slugs are not plain names are skipped', () => {
  const contents = page([
    { id: '../escape', chapter: 0, title: 'Bad', free: true },
  ]);
  assert.deepEqual(freeChapters(contents), []);
});

test('resized images point back to the original file', () => {
  assert.equal(
    originalImageUrl(
      '/_next/image?url=%2Fimages%2Fcourses%2Fx%2Ffigure-1.png&w=3840&q=75',
    ),
    'https://bytebytego.com/images/courses/x/figure-1.png',
  );
  assert.equal(
    originalImageUrl('/images/courses/x/figure-2.svg?dpl=abc'),
    'https://bytebytego.com/images/courses/x/figure-2.svg',
  );
});

test('a chapter reads into sections and lists the figures to save', () => {
  const link = {
    slug: 'design-a-thing',
    chapter: 2,
    title: 'Design A Thing',
    url: `${COURSE.url}/design-a-thing`,
  };
  const chapter = parseChapter(
    page(
      [],
      `<article><header><strong>02</strong><h1>Design A Thing</h1></header>
      <p>Why it matters.</p>
      <h2>Step 1</h2><figure><img src="/images/a/f.png?dpl=1" alt="Boxes"></figure>
      <h2>Step 2</h2><figure><img src="/images/a/f.png?dpl=2" alt="Same"></figure>
      </article>`,
    ),
    link,
  );
  assert.equal(chapter.title, 'Design A Thing');
  assert.deepEqual(chapter.intro, [
    { type: 'paragraph', content: [{ text: 'Why it matters.' }] },
  ]);
  assert.deepEqual(
    chapter.sections.map((section) => section.heading),
    ['Step 1', 'Step 2'],
  );
  assert.deepEqual(chapter.images, [
    {
      from: 'https://bytebytego.com/images/a/f.png',
      to: 'images/design-a-thing/f.png',
    },
  ]);
});
