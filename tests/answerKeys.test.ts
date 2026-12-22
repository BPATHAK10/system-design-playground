import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Reading } from '../src/sources/article.ts';
import { quoteIsIn } from '../src/sources/draftKey.ts';
import { ruleProblems, type AnswerKey } from '../src/simulation/answerKey.ts';

const PUBLIC = new URL('../public/', import.meta.url);

/** Every answer key, beside its reading; personal ones only where fetched. */
function keyFiles(): URL[] {
  const files: URL[] = [];
  for (const folder of ['readings/', 'private-content/']) {
    const root = new URL(folder, PUBLIC);
    if (!existsSync(root)) continue;
    for (const source of readdirSync(root, { withFileTypes: true })) {
      if (!source.isDirectory()) continue;
      const dir = new URL(`${source.name}/`, root);
      for (const file of readdirSync(dir)) {
        if (file.endsWith('.key.json')) files.push(new URL(file, dir));
      }
    }
  }
  return files;
}

const read = <T>(url: URL): T => JSON.parse(readFileSync(url, 'utf8'));

test('the committed primer questions all have answer keys', () => {
  const keys = keyFiles().filter((url) => url.pathname.includes('/readings/'));
  assert.equal(keys.length, 8);
});

test('every rule in every key is well formed, with a unique id', () => {
  for (const url of keyFiles()) {
    const key = read<AnswerKey>(url);
    const ids = key.rules.map((rule) => rule.id);
    assert.equal(new Set(ids).size, ids.length, `${url}: repeated ids`);
    for (const rule of key.rules) {
      assert.deepEqual(ruleProblems(rule), [], `${url}: ${rule.id}`);
      assert.ok(rule.source, `${url}: ${rule.id} has no source`);
    }
  }
});

test('every key sits beside the reading it checks', () => {
  for (const url of keyFiles()) {
    const key = read<AnswerKey>(url);
    const reading = read<Reading>(
      new URL(url.href.replace(/\.key\.json$/, '.json')),
    );
    assert.equal(key.reading, reading.id, url.pathname);
    assert.equal(reading.kind, 'question', url.pathname);
  }
});

test('every rule quotes its reading word for word, in the section it names', () => {
  for (const url of keyFiles()) {
    const key = read<AnswerKey>(url);
    const reading = read<Reading>(
      new URL(url.href.replace(/\.key\.json$/, '.json')),
    );
    for (const rule of key.rules) {
      const { section, quote } = rule.source!;
      assert.ok(
        quoteIsIn(reading, section, quote),
        `${key.reading} ${rule.id}: "${quote}" is not in "${section}"`,
      );
    }
  }
});
