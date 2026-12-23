import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPONENT_KINDS } from '../src/content/components.ts';
import { adviseConnection } from '../src/simulation/connections.ts';

test('a client calling a database directly is flagged, with a server suggested', () => {
  const advice = adviseConnection('client', 'sql-database');
  assert.match(advice!.suggestion, /App Server/);
  assert.equal(advice!.flip, false);
});

test('something pointing at a client is flagged, and flipping fixes it', () => {
  assert.equal(adviseConnection('app-server', 'client')?.flip, true);
});

test('a server calling a database is fine', () => {
  assert.equal(adviseConnection('app-server', 'sql-database'), undefined);
});

test('a database copying to another database is fine', () => {
  assert.equal(adviseConnection('sql-database', 'sql-database'), undefined);
});

test('a database calling a server is flagged', () => {
  assert.equal(adviseConnection('sql-database', 'app-server')?.flip, true);
});

test('well-known patterns the lessons teach are not flagged', () => {
  // An email or a push notification reaches users.
  assert.equal(adviseConnection('external-service', 'client'), undefined);
  assert.equal(adviseConnection('notification-service', 'client'), undefined);
  assert.equal(adviseConnection('websocket-gateway', 'client'), undefined);
  // Uploads straight to storage with a pre-signed URL.
  assert.equal(adviseConnection('client', 'object-storage'), undefined);
  // A database's changes feed a relay (the outbox pattern).
  assert.equal(adviseConnection('sql-database', 'worker'), undefined);
  // The mistakes around them still are.
  assert.ok(adviseConnection('client', 'sql-database'));
  assert.ok(adviseConnection('sql-database', 'app-server'));
});

test('every pair of components can be looked up without error', () => {
  for (const a of COMPONENT_KINDS) {
    for (const b of COMPONENT_KINDS) adviseConnection(a.id, b.id);
  }
});

test('a rate limiter may keep its counters in a cache, but not reach a database', () => {
  assert.equal(adviseConnection('rate-limiter', 'cache'), undefined);
  assert.ok(adviseConnection('rate-limiter', 'sql-database'));
});

test('a CDN may fetch files from object storage, but not from a database', () => {
  assert.equal(adviseConnection('cdn', 'object-storage'), undefined);
  assert.ok(adviseConnection('cdn', 'sql-database'));
});
