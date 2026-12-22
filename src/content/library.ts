import type {
  LibraryIndex,
  LibraryItem,
  LibrarySource,
  Reading,
} from '../sources/article.ts';
import links from './questionLinks.json' with { type: 'json' };

/** A question kept on someone else's site: a link, a frame and notes. */
export interface LinkCard {
  id: string;
  title: string;
  url: string;
  /** Their answer, opened only when asked for. */
  answerUrl?: string;
  /** Readings that answer the same question, whose keys can check it. */
  keys?: string[];
}

export interface LinkSource {
  name: string;
  url: string;
  /** Why it's a link rather than a copy. */
  why: string;
  cards: LinkCard[];
}

export const LINK_SOURCES = links.sources as LinkSource[];

/** A reading in the library, with the address of its file. */
export interface ShelvedItem extends LibraryItem {
  url: string;
}

export interface Shelf extends Omit<LibrarySource, 'items'> {
  items: ShelvedItem[];
}

/**
 * The folders readings are served from: what's committed to the repository,
 * then personal copies, which only exist where they were fetched.
 */
export const READING_FOLDERS = ['readings/', 'private-content/'];

/**
 * Everything there is to read, from each folder's index. A folder with no
 * index (no personal copies here) is simply left out.
 */
export async function loadLibrary(
  base: string,
  fetchJson: (url: string) => Promise<unknown | null>,
): Promise<Shelf[]> {
  const shelves: Shelf[] = [];
  for (const folder of READING_FOLDERS) {
    const index = (await fetchJson(
      `${base}${folder}index.json`,
    )) as LibraryIndex | null;
    for (const source of index?.sources ?? []) {
      if (!Array.isArray(source.items)) continue;
      shelves.push({
        ...source,
        items: source.items.map((item) => ({
          ...item,
          url: `${base}${folder}${item.file}`,
        })),
      });
    }
  }
  return shelves;
}

/** A reading's answer key sits beside it: pastebin.json, pastebin.key.json. */
export function keyUrl(readingUrl: string): string {
  return readingUrl.replace(/\.json$/, '.key.json');
}

/** Where a figure in a reading is: relative to the reading's own file. */
export function assetUrl(
  readingUrl: string,
  src: string,
  page: string,
): string {
  return new URL(src, new URL(readingUrl, page)).href;
}

/** Links in copied text may only go to web pages or mail. */
export function safeHref(href: string): string | null {
  try {
    const { protocol } = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(protocol) ? href : null;
  } catch {
    return null;
  }
}

/** Whether a title matches what's typed in the library's filter. */
export function matchesFilter(title: string, filter: string): boolean {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = title.toLowerCase();
  return words.every((word) => lower.includes(word));
}

export type EntryKind = 'question' | 'reading' | 'link';

/** One row of the Library, whatever its source. */
export interface LibraryEntry {
  id: string;
  title: string;
  kind: EntryKind;
  source: string;
  /** The source's own group ("Caching performance"), or '' for none. */
  topic: string;
  /** The world it's a level or boss of, counted from 1; 0 for none. */
  world: number;
}

/** The worlds of the Map, as far as the Library needs them. */
interface WorldReadings {
  levels: ({ reading: string } | { board: string })[];
  bosses: string[];
}

/** Every reading and link card as a Library row, in shelf order. */
export function libraryEntries(
  shelves: Shelf[],
  linkSources: LinkSource[],
  worlds: WorldReadings[],
): LibraryEntry[] {
  const worldOf = new Map<string, number>();
  worlds.forEach((world, i) => {
    for (const level of world.levels) {
      if ('reading' in level) worldOf.set(level.reading, i + 1);
    }
    for (const boss of world.bosses) worldOf.set(boss, i + 1);
  });
  return [
    ...shelves.flatMap((shelf) =>
      shelf.items.map((item) => ({
        id: item.id,
        title: item.title,
        kind: item.kind,
        source: shelf.name,
        topic: item.group ?? '',
        world: worldOf.get(item.id) ?? 0,
      })),
    ),
    ...linkSources.flatMap((source) =>
      source.cards.map((card) => ({
        id: card.id,
        title: card.title,
        kind: 'link' as const,
        source: source.name,
        topic: '',
        // A card is in a world through the readings that answer it.
        world: Math.min(
          ...(card.keys ?? []).map((id) => worldOf.get(id) ?? Infinity),
          Infinity,
        ),
      })),
    ),
  ].map((entry) => (entry.world === Infinity ? { ...entry, world: 0 } : entry));
}

export interface LibraryFilters {
  text: string;
  kind: EntryKind | '';
  status: '' | 'todo' | 'done' | 'hidden' | 'look-alikes';
  source: string;
  topic: string;
  /** 0 for any world. */
  world: number;
}

export const NO_FILTERS: LibraryFilters = {
  text: '',
  kind: '',
  status: '',
  source: '',
  topic: '',
  world: 0,
};

export interface EntryMarks {
  isDone: (id: string) => boolean;
  isHidden: (id: string) => boolean;
  /** Entries whose titles look like another's, from lookAlikes. */
  lookAlikes: ReadonlyMap<string, string[]>;
}

/**
 * Whether a row shows under the filters. Hidden rows only show when hidden
 * ones are asked for, so hiding one clears it out of the way.
 */
export function entryShown(
  entry: LibraryEntry,
  filters: LibraryFilters,
  marks: EntryMarks,
): boolean {
  if (!matchesFilter(entry.title, filters.text)) return false;
  if (filters.kind && entry.kind !== filters.kind) return false;
  if (filters.source && entry.source !== filters.source) return false;
  if (filters.topic && entry.topic !== filters.topic) return false;
  if (filters.world && entry.world !== filters.world) return false;
  const hidden = marks.isHidden(entry.id);
  if (filters.status === 'hidden') return hidden;
  if (hidden) return false;
  if (filters.status === 'done') return marks.isDone(entry.id);
  if (filters.status === 'todo') return !marks.isDone(entry.id);
  if (filters.status === 'look-alikes') return marks.lookAlikes.has(entry.id);
  return true;
}

// Words that say nothing about what a title is about.
const FILLER = new Set(
  (
    'a an the of to in on for with and or vs is are do does did how what why ' +
    'when you your it its explained work works working top best practice ' +
    'practices type types use uses case cases cheat sheet cheatsheet guide ' +
    'overview must know should every design system systems'
  ).split(' '),
);

function topicWords(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((word) => word && !FILLER.has(word) && !/^\d+$/.test(word))
      // Plurals match singulars; short words (https, apis) stay as they are.
      .map((word) => (word.length > 5 ? word.replace(/s$/, '') : word)),
  );
}

/**
 * Titles that say the same thing in other words ("How Git Works", "How does
 * Git work?"), each with the titles it looks like. A guide to tidying up:
 * nothing is hidden without you.
 */
export function lookAlikes(
  entries: { id: string; title: string }[],
): Map<string, string[]> {
  const words = entries.map((entry) => topicWords(entry.title));
  const alike = new Map<string, string[]>();
  const add = (id: string, title: string) =>
    alike.set(id, [...(alike.get(id) ?? []), title]);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [a, b] = [words[i], words[j]];
      if (a.size === 0 || b.size === 0) continue;
      const shared = [...a].filter((word) => b.has(word)).length;
      // Two thirds of the words in common, counted over both titles.
      if (shared / (a.size + b.size - shared) < 2 / 3) continue;
      add(entries[i].id, entries[j].title);
      add(entries[j].id, entries[i].title);
    }
  }
  return alike;
}

export type { Reading };

// Vendors' names, dropped so "Apache Kafka" also finds a title about Kafka.
const VENDOR = /^(apache|amazon|aws|google|azure|microsoft|hashicorp)\s+/;

const mentions = (title: string, phrase: string) =>
  new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(
    title,
  );

/**
 * Library titles about a component: ones that name it ("What is a Load
 * Balancer?"), one of its examples ("Redis") or what else it's called.
 */
export function readingsAbout<T extends { title: string }>(
  kind: { label: string; aliases?: string[]; info: { examples: string[] } },
  items: T[],
  limit = 6,
): T[] {
  // "Load Balancer" also finds "Load Balancers" and "load balancing",
  // and "Cache" finds "Caching"; "Worker" stays "worker", not "work".
  const stems = kind.label
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/s$/, ''))
    .map((word) => (word.length > 4 ? word.replace(/e$/, '') : word))
    .map((word) => (word.length > 6 ? word.replace(/er$/, '') : word));
  const phrases = [
    ...kind.info.examples.map((example) =>
      example
        .toLowerCase()
        .replace(/\s*\(.*\)$/, '')
        .replace(VENDOR, ''),
    ),
    ...(kind.aliases ?? []).filter((alias) => alias.length >= 5),
  ];
  return items
    .filter(
      ({ title }) =>
        stems.every((stem) => mentions(title, stem)) ||
        phrases.some((phrase) => mentions(title, phrase)),
    )
    .slice(0, limit);
}
