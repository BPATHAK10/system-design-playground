import type { Block, Inline, Reading } from './article.ts';

/**
 * Words that point at a kind of component on the board. Drafting looks for
 * them; a person decides what each mention really means.
 */
export const KIND_WORDS: [kind: string, pattern: RegExp][] = [
  ['load-balancer', /\bload[- ]balanc/i],
  ['cdn', /\bCDNs?\b|content delivery network/i],
  ['cache', /\bcach(e|es|ed|ing)\b|\bRedis\b|\bMemcached\b/i],
  ['sql-database', /\b(SQL|MySQL|PostgreSQL|Postgres|relational database)\b/],
  [
    'nosql-database',
    /\bNoSQL\b|\bCassandra\b|\bDynamoDB\b|\bHBase\b|\bBigtable\b|\bMongoDB\b|key-value store/i,
  ],
  ['object-storage', /\bS3\b|object stor(e|age)|blob stor(e|age)/i],
  ['queue', /message queues?|\bKafka\b|\bRabbitMQ\b|\bSQS\b|\bqueues?\b/i],
  ['pub-sub', /pub\/?sub|publish[- ]subscribe/i],
  ['stream', /\bKinesis\b|stream processing|data streams?/i],
  ['websocket-gateway', /websockets?/i],
  ['api-gateway', /\bAPI gateway/i],
  ['rate-limiter', /\brate[- ]limit/i],
  ['shard-router', /\bshard(s|ing|ed)?\b|\bpartition(s|ing|ed)?\b/i],
  ['worker', /\bworkers?\b|\bconsumers?\b/i],
  ['search-index', /\bElasticsearch\b|inverted index|search index/i],
  ['dns', /\bDNS\b/],
  ['function', /\bLambda\b|serverless/i],
  ['metrics', /\bmetrics\b|\bmonitoring\b/i],
  ['logs', /\blogging\b|\blogs\b/i],
  [
    'app-server',
    /\bweb servers?\b|\bapp(lication)? servers?\b|\bAPI servers?\b/i,
  ],
];

const NUMBER_SECTION =
  /estimat|constraint|assum|envelope|capacity|traffic|storage|bandwidth|requirement|step 1/i;
// "Key Generation Service", "notification service": named parts to place.
const SERVICE = /\b(?:[A-Z]?[a-z]+[ -]){1,3}[Ss]ervices?\b/g;

const runText = (content: Inline[]) => content.map((run) => run.text).join('');

/** The plain text of each block, one string per paragraph, item or row. */
export function blockTexts(blocks: Block[]): string[] {
  return blocks.flatMap((block) => {
    switch (block.type) {
      case 'heading':
        return [block.text];
      case 'paragraph':
        return [runText(block.content)];
      case 'list':
        return block.items.map((item) => runText(item.content));
      case 'table':
        return block.rows.map((row) => row.join(' | '));
      case 'code':
        return [block.text];
      case 'image':
        return [];
    }
  });
}

/** Sentences, roughly: good enough to quote a mention in its context. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export interface DraftCitation {
  section: string;
  quote: string;
}

export interface KeyDraft {
  reading: string;
  title: string;
  /** Kinds the text mentions, with how often and one sentence to cite. */
  components: { kind: string; mentions: number; first: DraftCitation }[];
  /** Sentences with numbers, from sections about estimates and constraints. */
  numbers: DraftCitation[];
  /** Named services no kind's words match: for a person to place. */
  unplaced: DraftCitation[];
}

/**
 * A first draft of an answer key, made by reading the answer's text: which
 * kinds of components it mentions, which numbers it states, and which named
 * services it uses that fit no kind. Every citation is a sentence copied
 * from the text, so a reviewer can check each one.
 */
export function draftKey(reading: Reading): KeyDraft {
  const parts = [
    { section: '', blocks: reading.intro },
    ...reading.sections.map(({ heading, blocks }) => ({
      section: heading,
      blocks,
    })),
  ];
  const components = new Map<string, KeyDraft['components'][number]>();
  const numbers: DraftCitation[] = [];
  const unplaced: DraftCitation[] = [];
  for (const { section, blocks } of parts) {
    for (const text of blockTexts(blocks)) {
      for (const quote of sentences(text)) {
        for (const [kind, pattern] of KIND_WORDS) {
          if (!pattern.test(quote)) continue;
          const known = components.get(kind);
          if (known) known.mentions += 1;
          else
            components.set(kind, {
              kind,
              mentions: 1,
              first: { section, quote },
            });
        }
        if (NUMBER_SECTION.test(section) && /\d/.test(quote)) {
          numbers.push({ section, quote });
        }
        for (const [match] of quote.matchAll(SERVICE)) {
          const name = match.replace(/^(the|a|an|our|this|that)\s+/i, '');
          if (!KIND_WORDS.some(([, pattern]) => pattern.test(name))) {
            unplaced.push({ section, quote: name });
          }
        }
      }
    }
  }
  return {
    reading: reading.id,
    title: reading.title,
    components: [...components.values()].sort(
      (a, b) => b.mentions - a.mentions,
    ),
    numbers,
    unplaced: unplaced.filter(
      (item, i) =>
        unplaced.findIndex((other) => other.quote === item.quote) === i,
    ),
  };
}

/** Whether a quote appears, word for word, in a reading's section. */
export function quoteIsIn(
  reading: Reading,
  section: string,
  quote: string,
): boolean {
  const blocks =
    section === ''
      ? reading.intro
      : reading.sections.find((part) => part.heading === section)?.blocks;
  if (!blocks) return false;
  const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
  return squash(blockTexts(blocks).join(' ')).includes(squash(quote));
}
