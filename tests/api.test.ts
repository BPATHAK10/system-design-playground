// Covers server/api.ts.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { createApi } from '../server/api.ts';

let server: Server;
let base = '';
// A file, not memory: the test puts in data from before accounts first.
const file = join(mkdtempSync(join(tmpdir(), 'sdp-')), 'test.sqlite');
const old = new DatabaseSync(file);
old.exec(`CREATE TABLE items (key TEXT PRIMARY KEY, value TEXT NOT NULL,
  updated_at INTEGER NOT NULL)`);
old
  .prepare('INSERT INTO items VALUES (?, ?, ?)')
  .run('notes:old', JSON.stringify('from before accounts'), 5);
old.close();
const api = createApi(file, { ownerEmail: 'Owner@Example.com' });

before(async () => {
  server = createServer((req, res) => void api.handle(req, res));
  await new Promise<void>((done) => server.listen(0, done));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  api.close();
});

let browsers = 0;

/** A browser: it keeps the session cookie it's given. Each has its own address. */
function browser() {
  let cookie = '';
  const address = `10.0.0.${++browsers}`;
  return async (path: string, body?: unknown, headers = {}) => {
    const response = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': address,
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const json = await response.json();
    return { status: response.status, json, set };
  };
}

const signUp = async (email: string, password = 'correct horse') => {
  const as = browser();
  const { status, json } = await as('/api/signup', { email, password });
  assert.equal(status, 201);
  return { as, recoveryCode: json.recoveryCode as string };
};

test('the health check answers', async () => {
  assert.deepEqual((await browser()('/api/health')).json, { ok: true });
});

test('without signing in there is no sync, only an answer to sign in', async () => {
  const guest = browser();
  assert.equal((await guest('/api/me')).status, 401);
  const synced = await guest('/api/sync', { items: {} });
  assert.equal(synced.status, 401);
});

test('a new account is signed in at once, with a recovery code and a safe cookie', async () => {
  const as = browser();
  const { status, json, set } = await as('/api/signup', {
    email: 'Ana@Example.com ',
    password: 'correct horse',
  });
  assert.equal(status, 201);
  assert.equal(json.email, 'ana@example.com');
  assert.match(json.recoveryCode, /^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
  assert.match(set!, /HttpOnly/);
  assert.match(set!, /SameSite=Strict/);
  assert.deepEqual((await as('/api/me')).json, { email: 'ana@example.com' });
  const again = await browser()('/api/signup', {
    email: 'ana@example.com',
    password: 'another one',
  });
  assert.equal(again.status, 409);
});

test('a weak password or a bad email is refused, saying why', async () => {
  const as = browser();
  const short = await as('/api/signup', {
    email: 'b@example.com',
    password: 'short',
  });
  assert.equal(short.status, 400);
  assert.match(short.json.error, /8 characters/);
  const bad = await as('/api/signup', {
    email: 'nope',
    password: 'long enough',
  });
  assert.equal(bad.status, 400);
});

test("two accounts never see each other's data", async () => {
  const { as: cara } = await signUp('cara@example.com');
  const { as: dev } = await signUp('dev@example.com');
  await cara('/api/sync', {
    items: { 'notes:x': { value: 'cara’s note', updatedAt: 10 } },
  });
  const devs = await dev('/api/sync', {
    items: { 'notes:x': { value: 'dev’s note', updatedAt: 20 } },
  });
  assert.equal(devs.json.items['notes:x'].value, 'dev’s note');
  const caras = await cara('/api/data');
  assert.equal(caras.json.items['notes:x'].value, 'cara’s note');
});

test('within an account, an older change never replaces a newer one', async () => {
  const { as } = await signUp('eve@example.com');
  await as('/api/sync', {
    items: { 'notes:b': { value: 'newer', updatedAt: 20 } },
  });
  const { json } = await as('/api/sync', {
    items: { 'notes:b': { value: 'older', updatedAt: 15 } },
  });
  assert.equal(json.items['notes:b'].value, 'newer');
});

test('signing in needs the right password, and signing out ends the session', async () => {
  await signUp('fay@example.com', 'right password');
  const as = browser();
  const wrong = await as('/api/login', {
    email: 'fay@example.com',
    password: 'wrong password',
  });
  assert.equal(wrong.status, 401);
  const right = await as('/api/login', {
    email: 'FAY@example.com',
    password: 'right password',
  });
  assert.equal(right.status, 200);
  assert.equal((await as('/api/me')).status, 200);
  await as('/api/logout', {});
  assert.equal((await as('/api/me')).status, 401);
});

test('too many wrong passwords are slowed down', async () => {
  await signUp('gus@example.com', 'right password');
  const as = browser();
  const tries = [];
  for (let i = 0; i < 11; i++) {
    tries.push(
      (
        await as('/api/login', {
          email: 'gus@example.com',
          password: `no ${i}`,
        })
      ).status,
    );
  }
  assert.equal(tries.at(-1), 429);
  const evenRight = await as('/api/login', {
    email: 'gus@example.com',
    password: 'right password',
  });
  assert.equal(evenRight.status, 429);
});

test('a recovery code sets a new password once, and brings a new code', async () => {
  const { recoveryCode } = await signUp('hal@example.com', 'forgotten one');
  const as = browser();
  const reset = await as('/api/recover', {
    email: 'hal@example.com',
    recoveryCode: recoveryCode.toLowerCase().replaceAll('-', ' '),
    password: 'a new password',
  });
  assert.equal(reset.status, 200);
  assert.notEqual(reset.json.recoveryCode, recoveryCode);
  const reused = await browser()('/api/recover', {
    email: 'hal@example.com',
    recoveryCode,
    password: 'yet another',
  });
  assert.equal(reused.status, 401);
  const login = await browser()('/api/login', {
    email: 'hal@example.com',
    password: 'a new password',
  });
  assert.equal(login.status, 200);
});

test('changing a password needs the current one', async () => {
  const { as } = await signUp('ivy@example.com', 'first password');
  const wrong = await as('/api/password', {
    current: 'not it',
    password: 'second password',
  });
  assert.equal(wrong.status, 401);
  const right = await as('/api/password', {
    current: 'first password',
    password: 'second password',
  });
  assert.equal(right.status, 200);
  const login = await browser()('/api/login', {
    email: 'ivy@example.com',
    password: 'second password',
  });
  assert.equal(login.status, 200);
});

test("the owner's account takes the data kept before there were accounts", async () => {
  const { as } = await signUp('owner@example.com');
  const { json } = await as('/api/data');
  assert.equal(json.items['notes:old'].value, 'from before accounts');
  const { as: other } = await signUp('jo@example.com');
  assert.equal((await other('/api/data')).json.items['notes:old'], undefined);
});

test('without an owner set, nobody passes the owner check', async () => {
  const unowned = createApi(
    join(mkdtempSync(join(tmpdir(), 'sdp-')), 'x.sqlite'),
  );
  const server = createServer((req, res) => void unowned.handle(req, res));
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://localhost:${port}/api/owner`, {
    headers: { 'cf-access-authenticated-user-email': '' },
  });
  assert.equal(response.status, 403);
  server.close();
  unowned.close();
});

test('one address can make only a few accounts an hour', async () => {
  const as = browser();
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const made = await as('/api/signup', {
      email: `many-${i}@example.com`,
      password: 'correct horse',
    });
    statuses.push(made.status);
  }
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
});

test('guessing the current password with a session is slowed down too', async () => {
  const { as } = await signUp('guess@example.com');
  for (let i = 0; i < 10; i++) {
    await as('/api/password', {
      current: 'wrong guess',
      password: 'new password',
    });
  }
  const right = await as('/api/password', {
    current: 'correct horse',
    password: 'new password',
  });
  assert.equal(right.status, 429);
});

/**
 * The API behind Cloudflare Access: a token "as:<email>" stands for one
 * Access signed for that email; anything else is a forgery.
 */
async function behindAccess() {
  const api = createApi(join(mkdtempSync(join(tmpdir(), 'sdp-')), 'a.sqlite'), {
    ownerEmail: 'owner@example.com',
    access: {
      verify: async (token) =>
        token.startsWith('as:') ? token.slice(3) : null,
    },
  });
  const server = createServer((req, res) => void api.handle(req, res));
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;
  const call = async (
    path: string,
    {
      as,
      body,
      cookie,
      headers = {},
    }: {
      as?: string;
      body?: unknown;
      cookie?: string;
      headers?: Record<string, string>;
    } = {},
  ) => {
    const response = await fetch(`http://localhost:${port}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        ...(as ? { 'cf-access-jwt-assertion': `as:${as}` } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: response.status,
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    };
  };
  const close = () => {
    server.close();
    api.close();
  };
  return { call, close };
}

test('behind Access, nothing but the health check answers without a valid token', async () => {
  const { call, close } = await behindAccess();
  assert.equal((await call('/api/health')).status, 200);
  assert.equal((await call('/api/me')).status, 403);
  assert.equal(
    (
      await call('/api/me', {
        headers: { 'cf-access-jwt-assertion': 'forged' },
      })
    ).status,
    403,
  );
  assert.equal((await call('/api/me', { as: 'ada@example.com' })).status, 401);
  close();
});

test('only the owner, as Access signed them in, passes the owner check', async () => {
  const { call, close } = await behindAccess();
  assert.equal(
    (await call('/api/owner', { as: 'owner@example.com' })).status,
    200,
  );
  assert.equal(
    (await call('/api/owner', { as: 'friend@example.com' })).status,
    403,
  );
  // The plain header Access also adds proves nothing: it could be made up.
  const madeUp = { 'cf-access-authenticated-user-email': 'owner@example.com' };
  assert.equal((await call('/api/owner', { headers: madeUp })).status, 403);
  close();
});

test('without Access tokens checked, nobody is the owner', async () => {
  const { as } = await signUp('local@example.com');
  const madeUp = { 'cf-access-authenticated-user-email': 'owner@example.com' };
  assert.equal((await as('/api/owner', undefined, madeUp)).status, 403);
});

test('behind Access, your account is the email you signed in there with', async () => {
  const { call, close } = await behindAccess();
  const password = 'correct horse';
  // A friend can't make, try or lock out someone else's account.
  const squat = await call('/api/signup', {
    as: 'friend@example.com',
    body: { email: 'owner@example.com', password },
  });
  assert.equal(squat.status, 403);
  const made = await call('/api/signup', {
    as: 'friend@example.com',
    body: { email: 'friend@example.com', password },
  });
  assert.equal(made.status, 201);
  const guess = await call('/api/login', {
    as: 'other@example.com',
    body: { email: 'friend@example.com', password },
  });
  assert.equal(guess.status, 403);
  // A stolen cookie doesn't make someone else that person.
  const cookie = made.cookie!;
  assert.equal(
    (await call('/api/me', { as: 'friend@example.com', cookie })).status,
    200,
  );
  assert.equal(
    (await call('/api/me', { as: 'other@example.com', cookie })).status,
    401,
  );
  close();
});

test('an account can hold only so much', async () => {
  const { as } = await signUp('full@example.com');
  const big = 'x'.repeat(900_000);
  let status = 200;
  for (let i = 0; i < 12 && status === 200; i++) {
    const items = { [`board:${i}`]: { value: big, updatedAt: i + 1 } };
    status = (await as('/api/sync', { items })).status;
  }
  assert.equal(status, 413);
  // What fit is kept; the batch that didn't fit left nothing behind.
  const { json } = await as('/api/data');
  assert.equal(Object.keys(json.items).length, 11);
});

test('the limit counts bytes, so emoji take their real room', async () => {
  const { as } = await signUp('emoji@example.com');
  // 200,000 emoji: 800 KB as bytes, though only 400,000 characters.
  const emoji = '😀'.repeat(200_000);
  let status = 200;
  let stored = 0;
  for (let i = 0; i < 20 && status === 200; i++) {
    const items = { [`board:${i}`]: { value: emoji, updatedAt: i + 1 } };
    status = (await as('/api/sync', { items })).status;
    if (status === 200) stored++;
  }
  assert.equal(status, 413);
  // 12 × 800 KB fit in 10 MB; counted as characters, 25 would.
  assert.equal(stored, 12);
});

test('deleted items stop counting toward the limit', async () => {
  const { as } = await signUp('tidy@example.com');
  const big = 'x'.repeat(900_000);
  const put = async (key: string, value: unknown, updatedAt: number) =>
    (await as('/api/sync', { items: { [key]: { value, updatedAt } } })).status;
  let kept = 0;
  while ((await put(`board:${kept}`, big, 1)) === 200) kept++;
  assert.equal(kept, 11);
  // Full: delete them all, and there's room again.
  for (let i = 0; i < kept; i++)
    assert.equal(await put(`board:${i}`, null, 2), 200);
  assert.equal(await put('more', big, 3), 200);
});

test('a change dated far in the future is left out', async () => {
  const { as } = await signUp('clock@example.com');
  const future = Date.now() + 7 * 86_400_000;
  const synced = await as('/api/sync', {
    items: { 'notes:a': { value: 'from a wrong clock', updatedAt: future } },
  });
  assert.equal(synced.status, 200);
  assert.equal(synced.json.items['notes:a'], undefined);
});

test('signing in again and again keeps only the newest sessions', async () => {
  await signUp('often@example.com');
  const sessions = [];
  for (let i = 0; i < 22; i++) {
    const as = browser();
    await as('/api/login', {
      email: 'often@example.com',
      password: 'correct horse',
    });
    sessions.push(as);
  }
  assert.equal((await sessions[0]('/api/me')).status, 401);
  assert.equal((await sessions[21]('/api/me')).status, 200);
});

test('a path with a backslash is refused', async () => {
  // Sent as it is: fetch would turn the backslashes into slashes first.
  const status = await new Promise<number>((done, fail) => {
    const sent = request(`${base}/`, {
      method: 'POST',
      path: '/api/x\\..\\login',
    });
    sent.on('response', (response) => done(response.statusCode ?? 0));
    sent.on('error', fail);
    sent.end();
  });
  assert.equal(status, 404);
});

test('requests from another site are refused', async () => {
  const { as } = await signUp('kim@example.com');
  const forged = await as(
    '/api/sync',
    { items: {} },
    { origin: 'https://evil.example' },
  );
  assert.equal(forged.status, 403);
});

test('malformed or oversized requests are turned away', async () => {
  const { as } = await signUp('lea@example.com');
  assert.equal((await as('/api/sync', { items: 'not items' })).status, 400);
  // A bad item is left out; the rest of the sync goes through.
  const partly = await as('/api/sync', {
    items: { bad: { value: 'x' }, good: { value: 'y', updatedAt: 1 } },
  });
  assert.equal(partly.status, 200);
  assert.equal(partly.json.items.good.value, 'y');
  assert.equal(partly.json.items.bad, undefined);
  const notJson = await fetch(`${base}/api/login`, {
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
