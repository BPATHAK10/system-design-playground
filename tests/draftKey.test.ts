import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Reading } from '../src/sources/article.ts';
import { draftKey, quoteIsIn, sentences } from '../src/sources/draftKey.ts';

const paragraph = (text: string) => ({
  type: 'paragraph' as const,
  content: [{ text }],
});

const reading: Reading = {
  id: 'test/shortener',
  title: 'Design a shortener',
  kind: 'question',
  source: 'Test',
  author: 'Someone',
  license: 'CC BY 4.0',
  url: 'https://example.com',
  fetchedAt: '2026-12-21',
  intro: [paragraph('A short intro.')],
  sections: [
    {
      heading: 'Step 1: Constraints',
      blocks: [
        paragraph('We get 100 million new links a day. Reads are 10x writes.'),
      ],
    },
    {
      heading: 'Step 2: Design',
      blocks: [
        paragraph(
          'Popular links are kept in Redis. A load balancer spreads traffic. The Key Generation Service hands out ids.',
        ),
        {
          type: 'list',
          ordered: false,
          items: [{ depth: 0, content: [{ text: 'Cache the hot links.' }] }],
        },
      ],
    },
  ],
};

test('sentences split at full stops before a capital or a number', () => {
  assert.deepEqual(sentences('One thing. 2 more. and this.'), [
    'One thing.',
    '2 more. and this.',
  ]);
});

test('a draft finds kinds by their words, each with a sentence to cite', () => {
  const draft = draftKey(reading);
  const cache = draft.components.find((c) => c.kind === 'cache')!;
  assert.equal(cache.mentions, 2);
  assert.deepEqual(cache.first, {
    section: 'Step 2: Design',
    quote: 'Popular links are kept in Redis.',
  });
  assert.ok(draft.components.some((c) => c.kind === 'load-balancer'));
});

test('a draft collects sentences with numbers from the estimates', () => {
  assert.deepEqual(
    draftKey(reading).numbers.map((n) => n.quote),
    ['We get 100 million new links a day.', 'Reads are 10x writes.'],
  );
});

test('named services that fit no kind are flagged for a person', () => {
  assert.deepEqual(
    draftKey(reading).unplaced.map((u) => u.quote),
    ['Key Generation Service'],
  );
});

test('a quote counts only when it is word for word in its section', () => {
  assert.ok(
    quoteIsIn(reading, 'Step 2: Design', 'A load balancer spreads traffic.'),
  );
  assert.ok(
    !quoteIsIn(
      reading,
      'Step 1: Constraints',
      'A load balancer spreads traffic.',
    ),
  );
  assert.ok(
    !quoteIsIn(
      reading,
      'Step 2: Design',
      'A load balancer spreads everything.',
    ),
  );
  assert.ok(quoteIsIn(reading, '', 'A short intro.'));
});
