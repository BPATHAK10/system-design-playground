#!/usr/bin/env node
// Looks after the API's SQLite file, safe while the API is running:
//   node server/data.ts backup <to>     a consistent copy of DATA_FILE
//   node server/data.ts check <file>    exits 1 unless it's a sound database
//   node server/data.ts users           the accounts in DATA_FILE
// `make backup`, `make restore` and `make users` run these in the container.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

/** Copies the database in one consistent snapshot, even mid-write. */
export function backup(from: string, to: string): void {
  if (existsSync(to)) throw new Error(`${to} already exists.`);
  const db = new DatabaseSync(from, { readOnly: true });
  try {
    // Waits for a write in progress rather than failing.
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('VACUUM INTO ?').run(to);
  } finally {
    db.close();
  }
}

export interface Summary {
  accounts: number;
  items: number;
}

/**
 * What a database file holds, or why it can't be used: not SQLite,
 * damaged, or not this app's data.
 */
export function check(file: string): Summary {
  if (!existsSync(file)) throw new Error(`${file} doesn't exist.`);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const { integrity_check } = db.prepare('PRAGMA integrity_check').get() as {
      integrity_check: string;
    };
    if (integrity_check !== 'ok') {
      throw new Error(`Damaged: ${integrity_check}`);
    }
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => row.name),
    );
    if (!tables.has('users') && !tables.has('items')) {
      throw new Error("Not this app's data: no users or items.");
    }
    // The API never makes triggers or views: in a file to restore, they
    // would be someone's code running inside it.
    const extra = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type IN ('trigger', 'view')",
      )
      .all();
    if (extra.length > 0) {
      throw new Error(
        `Not restored: it has triggers or views (${extra.map((row) => row.name).join(', ')}).`,
      );
    }
    const count = (table: string) =>
      tables.has(table)
        ? Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n)
        : 0;
    return {
      accounts: count('users'),
      items: count('user_items') + count('items'),
    };
  } catch (error) {
    // SQLite's own message for a file that isn't a database.
    if (String(error).includes('not a database')) {
      throw new Error(`${file} isn't a SQLite database.`);
    }
    throw error;
  } finally {
    db.close();
  }
}

export interface Account {
  email: string;
  created: string;
  items: number;
}

/** Every account, oldest first, with how many items each has synced. */
export function users(file: string): Account[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db
      .prepare(
        `SELECT email, created_at,
           (SELECT COUNT(*) FROM user_items WHERE user_id = users.id) AS items
         FROM users ORDER BY created_at`,
      )
      .all()
      .map((row) => ({
        email: String(row.email),
        created: new Date(Number(row.created_at)).toISOString().slice(0, 10),
        items: Number(row.items),
      }));
  } finally {
    db.close();
  }
}

const describe = ({ accounts, items }: Summary) =>
  `${accounts} account${accounts === 1 ? '' : 's'}, ${items} item${items === 1 ? '' : 's'}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dataFile = process.env.DATA_FILE ?? 'data/sdp.sqlite';
  const [command, file] = process.argv.slice(2);
  try {
    if (command === 'backup' && file) {
      backup(dataFile, file);
      console.log(`Backed up ${describe(check(file))}.`);
    } else if (command === 'check' && file) {
      console.log(`OK: ${describe(check(file))}.`);
    } else if (command === 'users') {
      const accounts = users(dataFile);
      for (const { email, created, items } of accounts) {
        // Escaped, so an odd character can't steer the terminal.
        const shown = JSON.stringify(email).slice(1, -1);
        console.log(`${created}  ${String(items).padStart(5)} items  ${shown}`);
      }
      if (accounts.length === 0) console.log('No accounts yet.');
    } else {
      console.error('Usage: data.ts backup <to> | check <file> | users');
      process.exit(2);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
