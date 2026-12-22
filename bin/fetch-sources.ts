#!/usr/bin/env node
// Saves the free chapters of ByteByteGo's System Design Interview course, with
// their figures, for personal study. They go into public/private-content/,
// which git ignores: they must never reach the repository or a public site.
//
// Only ByteByteGo is fetched. System Design School's terms forbid data
// extraction, and NeetCode's forbid displaying or adapting its material.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COURSE,
  freeChapters,
  parseChapter,
} from '../src/sources/byteByteGo.ts';

const OUT = fileURLToPath(
  new URL('../public/private-content/bytebytego/', import.meta.url),
);
// One request at a time, with a pause, so the site barely notices.
const PAUSE_MS = 1000;
const NOTICE =
  'Personal copy for private study only. © ByteByteGo Inc. Do not publish.';

const pause = () => new Promise((done) => setTimeout(done, PAUSE_MS));

async function download(url: string): Promise<Response> {
  await pause();
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response;
}

function save(path: string, data: string | Uint8Array) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

const contents = await (await download(COURSE.contentsPage)).text();
const chapters = freeChapters(contents);
const fetchedAt = new Date().toISOString().slice(0, 10);
const saved = [];

for (const link of chapters) {
  const chapter = parseChapter(await (await download(link.url)).text(), link);
  for (const image of chapter.images) {
    const path = OUT + image.to;
    if (existsSync(path)) continue;
    save(
      path,
      new Uint8Array(await (await download(image.from)).arrayBuffer()),
    );
  }
  const { images, ...article } = chapter;
  save(
    `${OUT}${link.slug}.json`,
    JSON.stringify({ notice: NOTICE, fetchedAt, ...article }, null, 2),
  );
  saved.push({ ...link, file: `bytebytego/${link.slug}.json` });
  console.log(
    `Saved ${link.chapter}. ${link.title} (${images.length} figures)`,
  );
}

save(
  `${OUT}../index.json`,
  JSON.stringify(
    {
      notice: NOTICE,
      sources: [{ name: 'ByteByteGo', ...COURSE, fetchedAt, chapters: saved }],
    },
    null,
    2,
  ),
);
console.log(`Done: ${saved.length} chapters in public/private-content/.`);
