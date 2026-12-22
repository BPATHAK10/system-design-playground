// Covers server/api.ts.
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApi } from '../server/api.ts';

let server: Server;
let base = '';
const api = createApi(':memory:');

before(async () => {
  server = createServer((req, res) => void api.handle(req, res));
  await new Promise<void>((done) => server.listen(0, done));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  api.close();
});

const sync = (items: unknown) =>
  fetch(`${base}/api/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items }),
  });

test('the health check answers', async () => {
  const response = await fetch(`${base}/api/health`);
  assert.deepEqual(await response.json(), { ok: true });
});

test('a sync stores items and returns everything kept', async () => {
  const response = await sync({ 'notes:a': { value: 'hello', updatedAt: 10 } });
  assert.equal(response.status, 200);
  const { items } = await response.json();
  assert.deepEqual(items['notes:a'], { value: 'hello', updatedAt: 10 });
  const all = await (await fetch(`${base}/api/data`)).json();
  assert.deepEqual(all.items['notes:a'], { value: 'hello', updatedAt: 10 });
});

test('an older change never replaces a newer one', async () => {
  await sync({ 'notes:b': { value: 'newer', updatedAt: 20 } });
  const { items } = await (
    await sync({ 'notes:b': { value: 'older', updatedAt: 15 } })
  ).json();
  assert.equal(items['notes:b'].value, 'newer');
});

test('a deletion is stored as a newer null', async () => {
  await sync({ 'notes:c': { value: 'text', updatedAt: 1 } });
  const { items } = await (
    await sync({ 'notes:c': { value: null, updatedAt: 2 } })
  ).json();
  assert.equal(items['notes:c'].value, null);
});

test('malformed or oversized requests are turned away', async () => {
  assert.equal((await sync({ a: { value: 'x' } })).status, 400);
  const notJson = await fetch(`${base}/api/sync`, {
    method: 'POST',
    body: 'not json',
  });
  assert.equal(notJson.status, 400);
  const huge = await fetch(`${base}/api/sync`, {
    method: 'POST',
    body: 'x'.repeat(2_100_000),
  });
  assert.equal(huge.status, 413);
  assert.equal((await fetch(`${base}/api/nothing`)).status, 404);
});
