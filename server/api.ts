import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readItems, type StoredItems } from '../src/model/userData.ts';
import type { AccessCheck } from './access.ts';
import {
  accountProblem,
  Attempts,
  hashPassword,
  hashToken,
  newRecoveryCode,
  newToken,
  normalCode,
  normalEmail,
  verifyPassword,
} from './auth.ts';

// A sync carries every item at most; this is plenty for one person's notes.
const MAX_BODY_BYTES = 2_000_000;
// What one account may keep: plenty for notes and boards full of sketches,
// and nobody can fill the server's disk or memory.
const ACCOUNT_BYTES = 10_000_000;
const ACCOUNT_ITEMS = 5_000;
// A deletion is kept a while so it reaches every device, then forgotten.
const DELETIONS_KEPT_MS = 90 * 86_400_000;
// A device whose clock runs ahead mustn't pin an item above later edits.
const CLOCK_SKEW_MS = 86_400_000;
// Signing in again and again doesn't pile up sessions.
const SESSIONS_PER_ACCOUNT = 20;
const SESSION_DAYS = 30;
const COOKIE = 'sdp_session';

class TooLarge extends Error {}
class AccountFull extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new TooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  sendJson(res, status, JSON.stringify(body), headers);
}

function sendJson(
  res: ServerResponse,
  status: number,
  json: string,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(json);
}

function cookieOf(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

export interface ApiOptions {
  /** Whose account takes the data kept before there were accounts. */
  ownerEmail?: string;
  /**
   * Checks Cloudflare Access's signed token on every request: without a
   * valid one, nothing but the health check answers.
   */
  access?: AccessCheck;
}

// Compared against when an email has no account, so a wrong email takes as
// long as a wrong password and the timing doesn't tell which emails exist.
const NOBODY = hashPassword('no account has this password');

/**
 * The API for people's own data: accounts, sessions and, for each account,
 * its items. A sync sends what a device has and gets back everything that
 * account holds, newer changes winning item by item. Without signing in
 * there's no sync: the app keeps everything in the browser.
 */
export function createApi(file: string, options: ApiOptions = {}) {
  const ownerEmail = options.ownerEmail
    ? normalEmail(options.ownerEmail)
    : null;
  const db = new DatabaseSync(file);
  // A backup reading the file (make backup) and the API writing it wait for
  // each other instead of failing at once.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      recovery TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS user_items (
      user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, key)
    );
    -- From before accounts: one person's items, until the owner claims them.
    CREATE TABLE IF NOT EXISTS items (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  // Ten wrong tries per account; more per address, which people may share.
  const byEmail = new Attempts(10);
  const byClient = new Attempts(50);
  // New accounts from one address: a few an hour is plenty for friends.
  const signups = new Attempts(5, 60 * 60_000);

  const userByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
  const userById = db.prepare('SELECT * FROM users WHERE id = ?');
  const addUser = db.prepare(
    'INSERT INTO users (email, password, recovery, created_at) VALUES (?, ?, ?, ?)',
  );
  const setPassword = db.prepare('UPDATE users SET password = ? WHERE id = ?');
  const setRecovery = db.prepare('UPDATE users SET recovery = ? WHERE id = ?');
  const addSession = db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
  );
  const sessionUser = db.prepare(
    'SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?',
  );
  const dropSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  // Sessions that ran out and long-spread deletions only take up room.
  const tidyUp = () => {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare(
      "DELETE FROM user_items WHERE value = 'null' AND updated_at < ?",
    ).run(Date.now() - DELETIONS_KEPT_MS);
  };
  tidyUp();
  const tidying = setInterval(tidyUp, 3_600_000);
  tidying.unref();
  const trimSessions = db.prepare(
    `DELETE FROM sessions WHERE user_id = ? AND token_hash NOT IN (
       SELECT token_hash FROM sessions WHERE user_id = ?
       ORDER BY expires_at DESC LIMIT ?)`,
  );
  const dropOtherSessions = db.prepare(
    'DELETE FROM sessions WHERE user_id = ? AND token_hash != ?',
  );
  const itemsOf = db.prepare(
    'SELECT key, value, updated_at FROM user_items WHERE user_id = ?',
  );
  // Only a newer change replaces what's stored, even if syncs cross.
  const keep =
    db.prepare(`INSERT INTO user_items (user_id, key, value, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value,
      updated_at = excluded.updated_at
    WHERE excluded.updated_at > user_items.updated_at`);
  const unclaimed = db.prepare('SELECT key, value, updated_at FROM items');
  const forgetUnclaimed = db.prepare('DELETE FROM items');

  type User = { id: number; email: string; password: string; recovery: string };

  // Bytes, not characters: an emoji is four. Deletions don't count.
  const usage = db.prepare(
    `SELECT COUNT(*) AS items, COALESCE(SUM(LENGTH(CAST(value AS BLOB))), 0) AS bytes
     FROM user_items WHERE user_id = ? AND value != 'null'`,
  );

  /**
   * Everything an account holds, as the JSON answer itself: values are kept
   * as JSON text, so they're passed on as they are, never parsed and
   * written out again (a big account would need several times the memory).
   */
  function storedJson(userId: number): string {
    const rows = itemsOf.all(userId) as {
      key: string;
      value: string;
      updated_at: number;
    }[];
    const items = rows.map(
      (row) =>
        `${JSON.stringify(row.key)}:{"value":${row.value},"updatedAt":${row.updated_at}}`,
    );
    return `{"items":{${items.join(',')}}}`;
  }

  function inTransaction(work: () => void): void {
    db.exec('BEGIN');
    try {
      work();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  // Whole accounts are answered one at a time: several big ones at once
  // would run the API out of memory.
  let answering: Promise<void> = Promise.resolve();
  function sendAccount(res: ServerResponse, userId: number): Promise<void> {
    const turn = answering.then(
      () =>
        new Promise<void>((done) => {
          // As bytes, outside the JavaScript heap, while it's sent.
          const body = Buffer.from(storedJson(userId));
          res.writeHead(200, {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
            'content-length': String(body.length),
          });
          res.end(body, () => done());
          res.on('close', () => done());
        }),
    );
    // A failure here is this request's; the next ones still get their turn.
    answering = turn.catch(() => {});
    return turn;
  }

  /** Keeps what's newer; refuses the lot if the account would be too full. */
  function sync(userId: number, incoming: StoredItems): void {
    inTransaction(() => {
      for (const [key, { value, updatedAt }] of Object.entries(incoming)) {
        keep.run(userId, key, JSON.stringify(value), updatedAt);
      }
      const { items, bytes } = usage.get(userId) as {
        items: number;
        bytes: number;
      };
      if (bytes > ACCOUNT_BYTES) {
        throw new AccountFull(
          'Your account is full (10 MB). Delete some designs or sketches.',
        );
      }
      if (items > ACCOUNT_ITEMS) {
        throw new AccountFull(
          'Your account holds as many things as it can (5,000). Delete some designs or notes.',
        );
      }
    });
  }

  /** The owner's first sign-in takes the items kept before accounts. */
  function claimOldItems(user: User): void {
    if (user.email !== ownerEmail) return;
    // In production only Access can prove who signs up; without it, anyone
    // could make the owner's account first and take these.
    if (!options.access && process.env.NODE_ENV === 'production') return;
    inTransaction(() => {
      for (const row of unclaimed.all() as {
        key: string;
        value: string;
        updated_at: number;
      }[]) {
        keep.run(user.id, row.key, row.value, row.updated_at);
      }
      forgetUnclaimed.run();
    });
  }

  function startSession(req: IncomingMessage, userId: number) {
    const token = newToken();
    addSession.run(
      hashToken(token),
      userId,
      Date.now() + SESSION_DAYS * 86_400_000,
    );
    trimSessions.run(userId, userId, SESSIONS_PER_ACCOUNT);
    return { token, cookie: cookieFor(req, token, SESSION_DAYS * 86_400) };
  }

  function cookieFor(req: IncomingMessage, token: string, maxAge: number) {
    // Over HTTPS (as behind Cloudflare) the cookie is only ever sent there.
    const secure =
      req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    // Strict: never sent with a request that starts on another site.
    return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}${secure}`;
  }

  function signedIn(req: IncomingMessage): User | null {
    const token = cookieOf(req, COOKIE);
    if (!token) return null;
    const row = sessionUser.get(hashToken(token), Date.now()) as
      { user_id: number } | undefined;
    return row ? (userById.get(row.user_id) as User) : null;
  }

  /** Requests from another site are refused: only this site may change data. */
  function sameSite(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return true;
    // A proxy in front may say which host the browser asked for.
    const host = req.headers['x-forwarded-host'] ?? req.headers.host;
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }

  /**
   * Who Cloudflare Access let through, from the token it signs: undefined
   * when tokens are checked and this one is missing or not valid; null when
   * they aren't checked (trying it locally). Never from a plain header,
   * which anything reaching the server some other way could make up.
   */
  async function accessEmail(
    req: IncomingMessage,
  ): Promise<string | null | undefined> {
    if (!options.access) return null;
    const token = req.headers['cf-access-jwt-assertion'];
    if (typeof token !== 'string') return undefined;
    return (await options.access.verify(token)) ?? undefined;
  }

  // Behind Cloudflare, your account is the email you signed in there with.
  const notYours = (res: ServerResponse) =>
    send(res, 403, {
      error: 'Use the email you signed in to Cloudflare with.',
    });

  const clientOf = (req: IncomingMessage) =>
    String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '')
      .split(',')[0]
      .trim();

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // A backslash means something else to nginx than here: refused, so no
    // path can slip past the web server's limits on signing in.
    if ((req.url ?? '').includes('\\')) {
      return send(res, 404, { error: 'Not found.' });
    }
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    try {
      if (req.method === 'GET' && path === '/api/health') {
        return send(res, 200, { ok: true });
      }
      const signedInAs = await accessEmail(req);
      if (signedInAs === undefined) {
        return send(res, 403, { error: 'Sign in through Cloudflare Access.' });
      }
      if (req.method === 'GET' && path === '/api/owner') {
        // Asked by the web server before it hands out personal copies of
        // copyrighted readings.
        const isOwner = ownerEmail !== null && signedInAs === ownerEmail;
        return isOwner
          ? send(res, 200, { ok: true })
          : send(res, 403, { error: 'Only for the owner.' });
      }
      // A session belongs to the person Access let in: someone else's
      // cookie doesn't make them that person.
      const session = signedIn(req);
      const user =
        session && (!signedInAs || session.email === signedInAs)
          ? session
          : null;
      if (req.method === 'GET' && path === '/api/me') {
        return user
          ? send(res, 200, { email: user.email })
          : send(res, 401, { error: 'Not signed in.' });
      }
      if (req.method === 'GET' && path === '/api/data') {
        if (!user) return send(res, 401, { error: 'Not signed in.' });
        return await sendAccount(res, user.id);
      }
      if (req.method !== 'POST') return send(res, 404, { error: 'Not found.' });
      if (!sameSite(req))
        return send(res, 403, { error: 'Not from this site.' });

      let body: Record<string, unknown>;
      try {
        body = JSON.parse(await readBody(req)) ?? {};
      } catch (error) {
        if (error instanceof TooLarge) {
          return send(res, 413, { error: 'Too much at once.' });
        }
        return send(res, 400, { error: 'The body must be JSON.' });
      }
      const text = (name: string) =>
        typeof body[name] === 'string' ? (body[name] as string) : '';

      if (path === '/api/sync') {
        if (!user) return send(res, 401, { error: 'Not signed in.' });
        const items = readItems(body.items);
        if (!items) return send(res, 400, { error: 'Malformed items.' });
        // Changes dated far in the future are left out (a wrong clock).
        const latest = Date.now() + CLOCK_SKEW_MS;
        for (const [key, { updatedAt }] of Object.entries(items)) {
          if (updatedAt > latest) delete items[key];
        }
        try {
          sync(user.id, items);
        } catch (error) {
          if (!(error instanceof AccountFull)) throw error;
          return send(res, 413, { error: error.reason });
        }
        return await sendAccount(res, user.id);
      }

      if (path === '/api/signup') {
        const clientKey = [clientOf(req)];
        if (signups.tooMany(clientKey)) {
          return send(res, 429, {
            error: 'Too many new accounts from here. Try again in an hour.',
          });
        }
        const email = normalEmail(text('email'));
        const problem = accountProblem(email, text('password'));
        if (problem) return send(res, 400, { error: problem });
        if (signedInAs && email !== signedInAs) return notYours(res);
        if (userByEmail.get(email)) {
          return send(res, 409, {
            error:
              'There’s already an account for that email: sign in instead.',
          });
        }
        const recoveryCode = newRecoveryCode();
        addUser.run(
          email,
          hashPassword(text('password')),
          hashToken(normalCode(recoveryCode)),
          Date.now(),
        );
        const created = userByEmail.get(email) as User;
        signups.failed(clientKey); // Counted like a try: a few an hour.
        claimOldItems(created);
        const { cookie } = startSession(req, created.id);
        return send(
          res,
          201,
          { email, recoveryCode },
          { 'set-cookie': cookie },
        );
      }

      if (path === '/api/login' || path === '/api/recover') {
        const email = normalEmail(text('email'));
        // Nobody can try passwords on, or lock out, someone else's account.
        if (signedInAs && email !== signedInAs) return notYours(res);
        const emailKey = [email];
        const clientKey = [clientOf(req)];
        if (byEmail.tooMany(emailKey) || byClient.tooMany(clientKey)) {
          return send(res, 429, {
            error: 'Too many tries. Wait a few minutes, then try again.',
          });
        }
        const found = userByEmail.get(email) as User | undefined;
        const recovering = path === '/api/recover';
        const ok = recovering
          ? !!found &&
            hashToken(normalCode(text('recoveryCode'))) === found.recovery
          : // A missing account costs the same work as a wrong password.
            verifyPassword(text('password'), found?.password ?? NOBODY) &&
            !!found;
        if (!found || !ok) {
          byEmail.failed(emailKey);
          byClient.failed(clientKey);
          return send(res, 401, {
            error: recovering
              ? 'That email and recovery code don’t match.'
              : 'That email and password don’t match.',
          });
        }
        if (recovering) {
          const problem = accountProblem(email, text('password'));
          if (problem) return send(res, 400, { error: problem });
        }
        byEmail.succeeded(emailKey);
        let recoveryCode: string | undefined;
        if (recovering) {
          // A used code is spent: a new password brings a new code.
          setPassword.run(hashPassword(text('password')), found.id);
          recoveryCode = newRecoveryCode();
          setRecovery.run(hashToken(normalCode(recoveryCode)), found.id);
        }
        claimOldItems(found);
        const { token, cookie } = startSession(req, found.id);
        if (recovering) dropOtherSessions.run(found.id, hashToken(token));
        return send(
          res,
          200,
          { email, ...(recoveryCode ? { recoveryCode } : {}) },
          { 'set-cookie': cookie },
        );
      }

      if (path === '/api/logout') {
        const token = cookieOf(req, COOKIE);
        if (token) dropSession.run(hashToken(token));
        return send(
          res,
          200,
          { ok: true },
          { 'set-cookie': cookieFor(req, '', 0) },
        );
      }

      if (path === '/api/password') {
        if (!user) return send(res, 401, { error: 'Not signed in.' });
        // A stolen session mustn't become a way to guess the password.
        const emailKey = [user.email];
        if (byEmail.tooMany(emailKey)) {
          return send(res, 429, {
            error: 'Too many tries. Wait a few minutes, then try again.',
          });
        }
        if (!verifyPassword(text('current'), user.password)) {
          byEmail.failed(emailKey);
          return send(res, 401, {
            error: 'Your current password isn’t right.',
          });
        }
        const problem = accountProblem(user.email, text('password'));
        if (problem) return send(res, 400, { error: problem });
        setPassword.run(hashPassword(text('password')), user.id);
        // Other devices sign in again with the new password.
        dropOtherSessions.run(user.id, hashToken(cookieOf(req, COOKIE)!));
        return send(res, 200, { ok: true });
      }

      return send(res, 404, { error: 'Not found.' });
    } catch (error) {
      console.error(error);
      return send(res, 500, { error: 'Something went wrong.' });
    }
  }

  return {
    handle,
    close: () => {
      clearInterval(tidying);
      db.close();
    },
  };
}
