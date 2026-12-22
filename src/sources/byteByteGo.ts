import { toBlocks, toSections, type Block, type Section } from './article.ts';
import { findElement, parseHtml, textOf } from './html.ts';

export const SITE = 'https://bytebytego.com';
export const COURSE = {
  title: 'System Design Interview',
  author: 'Alex Xu',
  url: `${SITE}/courses/system-design-interview`,
  // Every chapter page carries the whole table of contents.
  contentsPage: `${SITE}/courses/system-design-interview/scale-from-zero-to-millions-of-users`,
};

export interface ChapterLink {
  slug: string;
  chapter: number;
  title: string;
  url: string;
}

export interface ImageDownload {
  /** Where the original file is. */
  from: string;
  /** Where to save it, relative to the folder the chapter's JSON is in. */
  to: string;
}

export interface Chapter {
  title: string;
  chapter: number;
  url: string;
  intro: Block[];
  sections: Section[];
  images: ImageDownload[];
}

const SAFE_NAME = /^[a-z0-9-]+$/;

interface ContentsEntry {
  id: string;
  chapter: number;
  title: string;
  free?: boolean;
}

function pageProps(pageHtml: string): Record<string, unknown> {
  const script = findElement(
    parseHtml(pageHtml),
    (el) => el.tag === 'script' && el.attrs.id === '__NEXT_DATA__',
  );
  if (!script) throw new Error('The page has no __NEXT_DATA__ script.');
  // textOf leaves scripts out, so read the raw text the parser kept.
  return JSON.parse(script.children.join('')).props.pageProps;
}

/** The chapters anyone can read without paying, in the course's order. */
export function freeChapters(pageHtml: string): ChapterLink[] {
  const contents = pageProps(pageHtml).toc as ContentsEntry[];
  return (
    contents
      .filter((entry) => entry.free === true)
      // Slugs become file names, so only plain ones are trusted.
      .filter((entry) => SAFE_NAME.test(entry.id))
      .map(({ id, chapter, title }) => ({
        slug: id,
        chapter,
        title,
        url: `${COURSE.url}/${id}`,
      }))
  );
}

/**
 * Where an image really lives. Pages ask Next.js to resize most of them
 * ("/_next/image?url=%2Fimages%2F…&w=3840"); the original is that url.
 */
export function originalImageUrl(src: string): string {
  const path = src.startsWith('/_next/image')
    ? new URL(src, SITE).searchParams.get('url')!
    : src;
  const url = new URL(path, SITE);
  url.search = '';
  return url.href;
}

/** Reads a chapter page into its sections and the images it needs. */
export function parseChapter(pageHtml: string, link: ChapterLink): Chapter {
  const article = findElement(
    parseHtml(pageHtml),
    (el) => el.tag === 'article',
  );
  if (!article) throw new Error(`${link.url} has no article.`);
  const title = findElement([article], (el) => el.tag === 'h1');
  const images: ImageDownload[] = [];
  const saveImage = (src: string) => {
    const from = originalImageUrl(src);
    const name = from
      .split('/')
      .pop()!
      .replace(/[^\w.-]/g, '_');
    const to = `images/${link.slug}/${name.replace(/^\.+/, '') || 'image'}`;
    if (!images.some((image) => image.to === to)) images.push({ from, to });
    return to;
  };
  // The header holds the chapter number and the title, kept separately.
  const body = article.children.filter(
    (node) => typeof node === 'string' || node.tag !== 'header',
  );
  return {
    title: title ? textOf(title).trim() : link.title,
    chapter: link.chapter,
    url: link.url,
    ...toSections(toBlocks(body, saveImage)),
    images,
  };
}
