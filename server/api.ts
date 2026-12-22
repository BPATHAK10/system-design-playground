import type { IncomingMessage, ServerResponse } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readItems, type StoredItems } from '../src/model/userData.ts';

// A sync carries every item at most; this is plenty for one person's notes.
const MAX_BODY_BYTES = 2_000_000;

class TooLarge extends Error {}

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

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

/**
 * The API for your own data: one SQLite file of items. A sync sends what a
 * device has and gets back everything, newer changes winning item by item.
 */
export function createApi(file: string) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS items (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`);
  const everything = db.prepare('SELECT key, value, updated_at FROM items');
  // Only a newer change replaces what's stored, even if syncs cross.
  const keep = db.prepare(`INSERT INTO items (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT (key) DO UPDATE SET value = excluded.value,
      updated_at = excluded.updated_at
    WHERE excluded.updated_at > items.updated_at`);

  function stored(): StoredItems {
    const items: StoredItems = {};
    for (const row of everything.all() as {
      key: string;
      value: string;
      updated_at: number;
    }[]) {
      items[row.key] = {
        value: JSON.parse(row.value),
        updatedAt: row.updated_at,
      };
    }
    return items;
  }

  function sync(incoming: StoredItems): StoredItems {
    db.exec('BEGIN');
    try {
      for (const [key, { value, updatedAt }] of Object.entries(incoming)) {
        keep.run(key, JSON.stringify(value), updatedAt);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return stored();
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    try {
      if (req.method === 'GET' && path === '/api/health') {
        return send(res, 200, { ok: true });
      }
      if (req.method === 'GET' && path === '/api/data') {
        return send(res, 200, { items: stored() });
      }
      if (req.method === 'POST' && path === '/api/sync') {
        let body: unknown;
        try {
          body = JSON.parse(await readBody(req));
        } catch (error) {
          if (error instanceof TooLarge) {
            return send(res, 413, { error: 'Too much at once.' });
          }
          return send(res, 400, { error: 'The body must be JSON.' });
        }
        const items = readItems((body as { items?: unknown })?.items);
        if (!items) return send(res, 400, { error: 'Malformed items.' });
        return send(res, 200, { items: sync(items) });
      }
      return send(res, 404, { error: 'Not found.' });
    } catch (error) {
      console.error(error);
      return send(res, 500, { error: 'Something went wrong.' });
    }
  }

  return { handle, close: () => db.close() };
}
