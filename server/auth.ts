import {
  createHash,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

// scrypt's cost: slow enough to make guessing expensive, fast enough to sign in.
const COST = { N: 16384, r: 8, p: 1 };
const KEY_BYTES = 32;

/** A password as stored: scrypt with its own random salt, never the password. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEY_BYTES, COST);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(
    password,
    Buffer.from(salt, 'base64'),
    KEY_BYTES,
    COST,
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A session's secret, for the cookie; only its hash is stored. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// No 0/O or 1/I/L, so a written-down code reads back without doubt.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * A recovery code, shown once when an account is made: it resets a forgotten
 * password, since nothing here sends email. Four groups of four.
 */
export function newRecoveryCode(): string {
  const group = () =>
    Array.from(
      { length: 4 },
      () => CODE_LETTERS[randomInt(CODE_LETTERS.length)],
    ).join('');
  return [group(), group(), group(), group()].join('-');
}

/** The same code however it was typed: case, spaces and dashes don't count. */
export function normalCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const normalEmail = (email: string) => email.trim().toLowerCase();

/** What's wrong with an email or password for a new account, if anything. */
export function accountProblem(email: string, password: string): string | null {
  // No control characters either: emails are printed in terminals.
  if (
    !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/.test(
      normalEmail(email),
    )
  ) {
    return 'That email address doesn’t look right.';
  }
  if (password.length < 8) return 'Use a password of 8 characters or more.';
  if (password.length > 200) return 'That password is too long.';
  return null;
}

/**
 * Counts failed sign-ins per email, and per address they come from, and says
 * when there have been too many lately: a guesser slows to a crawl.
 */
export class Attempts {
  private failures = new Map<string, number[]>();
  private limit: number;
  private windowMs: number;

  constructor(limit = 10, windowMs = 15 * 60_000) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  private recent(key: string, now: number): number[] {
    const kept = (this.failures.get(key) ?? []).filter(
      (at) => now - at < this.windowMs,
    );
    // Keys with nothing recent are forgotten, so the map doesn't grow.
    if (kept.length > 0) this.failures.set(key, kept);
    else this.failures.delete(key);
    return kept;
  }

  tooMany(keys: string[], now = Date.now()): boolean {
    return keys.some((key) => this.recent(key, now).length >= this.limit);
  }

  failed(keys: string[], now = Date.now()): void {
    for (const key of keys)
      this.failures.set(key, [...this.recent(key, now), now]);
  }

  succeeded(keys: string[]): void {
    for (const key of keys) this.failures.delete(key);
  }
}
