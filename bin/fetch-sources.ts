#!/usr/bin/env node
// Saves reading material for the app:   npm run fetch-sources [names…]
//
// Public, committed to the repository (public/readings/):
//   primer      The System Design Primer's 8 worked questions (CC BY 4.0).
// Personal copies for private study (public/private-content/, which git and
// Docker ignore; never publish them):
//   bytebytego  The free chapters of ByteByteGo's System Design Interview.
//   karan       karanpratapsingh/system-design's interviews (CC BY-NC-ND 4.0).
//   sd101       ByteByteGoHq/system-design-101's guides (CC BY-NC-ND 4.0).
//
// Not fetched: System Design School (its terms forbid data extraction) and
// NeetCode (its terms forbid displaying or adapting its material); the app
// links to them instead. Figures and guides already saved are skipped.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  LibraryItem,
  LibrarySource,
  Reading,
} from '../src/sources/article.ts';
import {
  COURSE,
  freeChapters,
  parseChapter,
  type ImageDownload,
} from '../src/sources/byteByteGo.ts';
import {
  markdownToReading,
  parseFrontMatter,
  splitChapters,
} from '../src/sources/markdown.ts';

const PUBLIC = fileURLToPath(new URL('../public/readings/', import.meta.url));
const PRIVATE = fileURLToPath(
  new URL('../public/private-content/', import.meta.url),
);
const NOTICE = 'Personal copy for private study only. Do not publish.';
const today = new Date().toISOString().slice(0, 10);

/** One request at a time, with a pause, so no site notices. */
async function download(
  url: string,
  { pauseMs = 1000, redirect = 'follow' as RequestRedirect } = {},
): Promise<Response> {
  await new Promise((done) => setTimeout(done, pauseMs));
  const response = await fetch(url, { redirect });
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response;
}

const text = (url: string, pauseMs?: number) =>
  download(url, { pauseMs }).then((response) => response.text());

/**
 * Writes a file, only ever inside the two reading folders: names come from
 * the sites fetched, and a "../" in one mustn't reach anywhere else.
 */
function save(path: string, data: string | Uint8Array): void {
  const full = resolve(path);
  if (
    ![PUBLIC, PRIVATE].some((folder) => full.startsWith(resolve(folder) + sep))
  ) {
    throw new Error(`Refusing to write outside the reading folders: ${path}`);
  }
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, data);
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// Picture files only. An SVG can carry script, but a picture tag never runs
// it, and opened on its own the web server's sandbox policy stops it.
const IMAGE_FILE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;

/** Where a figure is saved: images/<reading>/<its own file name>. */
function imagePath(slug: string, url: string): string {
  const name = new URL(url).pathname
    .split('/')
    .pop()!
    .replace(/[^\w.-]/g, '_');
  return `images/${slug}/${name.replace(/^\.+/, '') || 'image'}`;
}

/** Saves a reading and its figures in `folder`, and lists it. */
async function keep(
  folder: string,
  file: string,
  reading: Reading,
  images: ImageDownload[],
  group?: string,
): Promise<LibraryItem> {
  for (const image of images) {
    const path = `${folder}${dirname(file)}/${image.to}`;
    if (existsSync(path)) continue;
    // Only pictures: a "figure" that's a page or a script would be served
    // from this site's own address, where its code could run.
    if (!IMAGE_FILE.test(image.to)) {
      console.log(`  Skipped ${image.from}: not a picture file`);
      continue;
    }
    const response = await download(image.from);
    const type = response.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) {
      console.log(`  Skipped ${image.from}: served as ${type || 'nothing'}`);
      continue;
    }
    save(path, new Uint8Array(await response.arrayBuffer()));
  }
  save(`${folder}${file}`, json(reading));
  console.log(
    `  ${reading.title}${images.length ? ` (${images.length} figures)` : ''}`,
  );
  return {
    id: reading.id,
    title: reading.title,
    kind: reading.kind,
    file,
    group,
  };
}

/** A reader for Markdown whose figures are saved next to it. */
function figuresSavedAs(slug: string) {
  const images: ImageDownload[] = [];
  const resolveImage = (url: string) => {
    const to = imagePath(slug, url);
    if (!images.some((image) => image.to === to))
      images.push({ from: url, to });
    return to;
  };
  return { images, resolveImage };
}

const hasSteps = (reading: Pick<Reading, 'sections'>) =>
  reading.sections.some(({ heading }) => /^Step \d/i.test(heading));

async function primer(): Promise<LibrarySource> {
  const repo = 'https://github.com/donnemartin/system-design-primer';
  const raw =
    'https://raw.githubusercontent.com/donnemartin/system-design-primer/master/';
  const source = {
    name: 'System Design Primer',
    author: 'Donne Martin',
    license: 'CC BY 4.0',
    url: repo,
    personal: false,
  };
  const items: LibraryItem[] = [];
  for (const name of [
    'pastebin',
    'twitter',
    'web_crawler',
    'mint',
    'social_graph',
    'query_cache',
    'sales_rank',
    'scaling_aws',
  ]) {
    const slug = name.replace(/_/g, '-');
    const path = `solutions/system_design/${name}/`;
    const { images, resolveImage } = figuresSavedAs(slug);
    const converted = markdownToReading(await text(`${raw}${path}README.md`), {
      linkBase: `${repo}/blob/master/${path}README.md`,
      imageBase: `${raw}${path}`,
      resolveImage,
    });
    const reading: Reading = {
      id: `primer/${slug}`,
      kind: 'question',
      source: source.name,
      author: source.author,
      license: source.license,
      url: `${repo}/blob/master/${path}README.md`,
      fetchedAt: today,
      ...converted,
    };
    items.push(await keep(PUBLIC, `primer/${slug}.json`, reading, images));
  }
  return { ...source, items };
}

async function byteByteGo(): Promise<LibrarySource> {
  const source = {
    name: 'ByteByteGo: System Design Interview',
    author: COURSE.author,
    license: '© ByteByteGo Inc. All rights reserved',
    url: COURSE.url,
    personal: true,
  };
  const items: LibraryItem[] = [];
  const contents = await (
    await download(COURSE.contentsPage, { redirect: 'error' })
  ).text();
  for (const link of freeChapters(contents)) {
    // Paid chapters redirect to a sign-up page; only free ones are listed.
    const page = await (await download(link.url, { redirect: 'error' })).text();
    const { images, chapter, title, url, intro, sections } = parseChapter(
      page,
      link,
    );
    const reading: Reading = {
      id: `bytebytego/${link.slug}`,
      title: `${chapter}. ${title}`,
      // "Design A Key-value Store" has no Step headings, yet is a question.
      kind:
        hasSteps({ sections }) || /^Design /.test(title)
          ? 'question'
          : 'reading',
      source: source.name,
      author: source.author,
      license: source.license,
      url,
      fetchedAt: today,
      notice: NOTICE,
      intro,
      sections,
    };
    items.push(
      await keep(PRIVATE, `bytebytego/${link.slug}.json`, reading, images),
    );
  }
  return { ...source, items };
}

async function karan(): Promise<LibrarySource> {
  const repo = 'https://github.com/karanpratapsingh/system-design';
  const source = {
    name: 'System Design (Karan Pratap Singh)',
    author: 'Karan Pratap Singh',
    license: 'CC BY-NC-ND 4.0',
    url: repo,
    personal: true,
  };
  const chapters = splitChapters(
    await text(
      'https://raw.githubusercontent.com/karanpratapsingh/system-design/main/README.md',
    ),
  );
  const items: LibraryItem[] = [];
  const wanted = [
    'System Design Interviews',
    'URL Shortener',
    'WhatsApp',
    'Twitter',
    'Netflix',
    'Uber',
  ];
  for (const title of wanted) {
    const chapter = chapters.find((candidate) => candidate.title === title);
    if (!chapter) throw new Error(`No "${title}" chapter in ${repo}`);
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const { images, resolveImage } = figuresSavedAs(slug);
    const converted = markdownToReading(chapter.markdown, {
      linkBase: `${repo}#${slug}`,
      imageBase: `${repo}/raw/main/`,
      resolveImage,
    });
    const reading: Reading = {
      id: `karan/${slug}`,
      kind: title === wanted[0] ? 'reading' : 'question',
      source: source.name,
      author: source.author,
      license: source.license,
      url: `${repo}#${slug}`,
      fetchedAt: today,
      notice: NOTICE,
      ...converted,
    };
    items.push(await keep(PRIVATE, `karan/${slug}.json`, reading, images));
  }
  return { ...source, items };
}

async function systemDesign101(): Promise<LibrarySource> {
  const repo = 'https://github.com/ByteByteGoHq/system-design-101';
  const raw =
    'https://raw.githubusercontent.com/ByteByteGoHq/system-design-101/main/';
  const source = {
    name: 'System Design 101 (ByteByteGo)',
    author: 'ByteByteGo',
    license: 'CC BY-NC-ND 4.0',
    url: repo,
    personal: true,
  };
  const tree = (await (
    await download(
      'https://api.github.com/repos/ByteByteGoHq/system-design-101/git/trees/main?recursive=1',
    )
  ).json()) as { tree: { path: string }[] };
  const guides = tree.tree
    .map(({ path }) => path)
    .filter((path) => /^data\/guides\/[\w-]+\.md$/.test(path));
  const items: LibraryItem[] = [];
  for (const path of guides) {
    const slug = path.slice('data/guides/'.length, -'.md'.length);
    const file = `sd101/${slug}.json`;
    const saved = `${PRIVATE}${file}`;
    // 400 short guides: fetched once, then kept.
    const markdown = existsSync(saved)
      ? null
      : await text(`${raw}${path}`, 300);
    const reading: Reading = markdown
      ? guide(markdown, slug, `${repo}/blob/main/${path}`, source)
      : JSON.parse(readFileSync(saved, 'utf8'));
    if (reading.title === '') continue;
    if (markdown) save(saved, json(reading));
    items.push({
      id: reading.id,
      title: reading.title,
      kind: reading.kind,
      file,
      group: reading.group,
    });
  }
  console.log(`  ${items.length} guides`);
  items.sort((a, b) =>
    `${a.group}${a.title}`.localeCompare(`${b.group}${b.title}`),
  );
  return { ...source, items };
}

/** One system-design-101 guide; its figures stay on ByteByteGo's site. */
function guide(
  markdown: string,
  slug: string,
  url: string,
  source: { name: string; author: string; license: string },
): Reading {
  const { data, body } = parseFrontMatter(markdown);
  const [category = 'guides'] = (data.categories as string[]) ?? [];
  const converted = markdownToReading(body, {
    linkBase: url,
    imageBase: url,
    resolveImage: (src) => src,
  });
  return {
    id: `sd101/${slug}`,
    title: data.draft === 'true' ? '' : String(data.title ?? converted.title),
    kind: 'reading',
    source: source.name,
    author: source.author,
    license: source.license,
    url,
    fetchedAt: today,
    notice: NOTICE,
    intro: converted.intro,
    sections: converted.sections,
    group: category.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase()),
  };
}

const SOURCES = {
  primer: { folder: PUBLIC, fetch: primer },
  bytebytego: { folder: PRIVATE, fetch: byteByteGo },
  karan: { folder: PRIVATE, fetch: karan },
  sd101: { folder: PRIVATE, fetch: systemDesign101 },
};
type Name = keyof typeof SOURCES;

const asked = process.argv.slice(2) as Name[];
const unknown = asked.filter((name) => !(name in SOURCES));
if (unknown.length > 0) {
  console.error(
    `Unknown: ${unknown.join(', ')}. Try: ${Object.keys(SOURCES).join(' ')}`,
  );
  process.exit(2);
}
const names = asked.length > 0 ? asked : (Object.keys(SOURCES) as Name[]);

// Each folder's index lists every source in it, keeping ones not refetched.
for (const folder of new Set(names.map((name) => SOURCES[name].folder))) {
  const indexPath = `${folder}index.json`;
  const index: { sources: LibrarySource[] } = existsSync(indexPath)
    ? JSON.parse(readFileSync(indexPath, 'utf8'))
    : { sources: [] };
  for (const name of names.filter((n) => SOURCES[n].folder === folder)) {
    console.log(`${name}:`);
    const fetched = await SOURCES[name].fetch();
    index.sources = [
      // Older entries in another shape are dropped.
      ...index.sources.filter(
        (source) => Array.isArray(source.items) && source.name !== fetched.name,
      ),
      fetched,
    ];
  }
  save(indexPath, json(index));
}
console.log('Done.');
