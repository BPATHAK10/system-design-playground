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

export type { Reading };
