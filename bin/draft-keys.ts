#!/usr/bin/env node
// Drafts answer keys for every question in the library:   npm run draft-keys
//
// A draft lists the kinds of components each answer mentions, the numbers it
// states and the named services that fit no kind, each with the sentence it
// came from. Drafts go to public/private-content/drafts/ (ignored by git):
// a person reviews them against the text and writes the real key next to
// the reading, as <reading>.key.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { LibraryIndex, Reading } from '../src/sources/article.ts';
import { draftKey } from '../src/sources/draftKey.ts';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const DRAFTS = `${PUBLIC}private-content/drafts/`;

mkdirSync(DRAFTS, { recursive: true });
for (const folder of ['readings/', 'private-content/']) {
  const indexPath = `${PUBLIC}${folder}index.json`;
  if (!existsSync(indexPath)) continue;
  const index: LibraryIndex = JSON.parse(readFileSync(indexPath, 'utf8'));
  for (const source of index.sources) {
    for (const item of source.items) {
      if (item.kind !== 'question') continue;
      const reading: Reading = JSON.parse(
        readFileSync(`${PUBLIC}${folder}${item.file}`, 'utf8'),
      );
      const draft = draftKey(reading);
      const file = `${DRAFTS}${reading.id.replace('/', '--')}.json`;
      writeFileSync(file, `${JSON.stringify(draft, null, 2)}\n`);
      console.log(
        `${reading.id}: ${draft.components.map((c) => `${c.kind}×${c.mentions}`).join(' ')} | ${draft.numbers.length} numbers | ${draft.unplaced.length} unplaced`,
      );
    }
  }
}
