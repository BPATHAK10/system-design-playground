import {
  changedSince,
  exportFile,
  fitsOnServer,
  jsonBytes,
  mergeItems,
  readExport,
  readItems,
  type StoredItems,
} from '../model/userData.ts';

/**
 * Your own data, kept in this browser first and, once you sign in to an
 * account, synced with the API: so the app works offline, and laptop and
 * phone agree. Without an account it all stays in this browser.
 */
const LOCAL_KEY = 'sdp:data';
// Whose data this browser holds: an account's email, or none for a guest.
const OWNER_KEY = 'sdp:account';
// Soon after a change, so a quick switch to the phone already sees it.
const SYNC_AFTER_CHANGE_MS = 1_000;
// Often enough to pick up changes made on another device.
const SYNC_EVERY_MS = 30_000;
// Changes go in batches well under the API's 2 MB a request, so a first sync
// of a big account still gets through. In bytes, as the API counts them.
const BATCH_BYTES = 500_000;
// Browsers refuse a request kept alive past closing the page above 64 KiB.
const KEEPALIVE_BYTES = 60_000;

export type SyncState =
  | { state: 'synced'; at: number }
  | { state: 'syncing' }
  // The server is there, but nobody is signed in: kept in this browser.
  | { state: 'signed-out' }
  // No server to reach (offline, or none running).
  | { state: 'local' };

let items: StoredItems = load();
// What the server is known to hold, so only changes are sent.
let serverHas: StoredItems = {};
let status: SyncState = { state: 'local' };
// The signed-in account's email; null when signed out; undefined until known.
let account: string | null | undefined;
let timer: number | undefined;
// The sync under way, so others wait for it rather than skip.
let syncing: Promise<void> | null = null;
// Goes up whenever the browser changes hands (sign-in, sign-out), so the
// answer to a sync sent before then is ignored rather than put back.
let generation = 0;
const watchers = new Set<(arrived: boolean) => void>();

function load(): StoredItems {
  // Everything this browser kept, however big: the size limit is the
  // server's, and only decides what syncs.
  return mergeItems(stored(), fromEarlierVersions());
}

/**
 * Notes and rules saved before syncing existed, under their own keys:
 * moved into the store once, then removed.
 */
function fromEarlierVersions(): StoredItems {
  const moved: StoredItems = {};
  try {
    for (const key of Object.keys(localStorage)) {
      const match = /^sdp:(notes|rules):(.+)$/.exec(key);
      if (!match) continue;
      const raw = localStorage.getItem(key)!;
      const value = match[1] === 'rules' ? JSON.parse(raw) : raw;
      moved[`${match[1]}:${match[2]}`] = { value, updatedAt: Date.now() };
      localStorage.removeItem(key);
    }
  } catch {
    // Nothing to move, or storage is off.
  }
  if (Object.keys(moved).length > 0) setTimeout(save);
  return moved;
}

/**
 * What this browser holds, as another tab may have saved it since. Unreadable,
 * it starts again rather than break the app.
 */
function stored(): StoredItems {
  try {
    return (
      readItems(
        JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}'),
        Infinity,
      ) ?? {}
    );
  } catch {
    return {};
  }
}

/**
 * Saves here, keeping anything newer another tab saved meanwhile: two tabs
 * open at once never write over each other's changes.
 */
function save(): void {
  items = mergeItems(items, stored());
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(items));
  } catch {
    // Full or off: the data lasts until reload, and still syncs.
  }
}

/** Forgets this browser's copy entirely (another person's data). */
function clearLocal(): void {
  items = {};
  localStorage.removeItem(LOCAL_KEY);
}

// Another tab saved, or signed in or out.
window.addEventListener('storage', (event) => {
  // A different person now (or nobody): this tab mustn't keep, and write
  // back, the last person's data.
  if (event.key === null || event.key === OWNER_KEY) {
    location.reload();
    return;
  }
  if (event.key !== LOCAL_KEY) return;
  if (event.newValue === null) {
    location.reload();
    return;
  }
  const there = stored();
  const arrived = Object.keys(changedSince(items, there)).length > 0;
  items = mergeItems(items, there);
  if (arrived) setStatus(status, true);
});

/** `arrived` says changes made on another device just came in. */
function setStatus(next: SyncState, arrived = false): void {
  status = next;
  watchers.forEach((watch) => watch(arrived));
}

export function readItem<T>(key: string): T | undefined {
  const value = items[key]?.value;
  return value === null ? undefined : (value as T);
}

/** Every item whose key starts with `prefix`, deleted ones left out. */
export function itemsWithPrefix<T>(prefix: string): [string, T][] {
  return Object.entries(items)
    .filter(([key, item]) => key.startsWith(prefix) && item.value !== null)
    .map(([key, item]) => [key, item.value as T]);
}

/** Saves a change here at once, and syncs it soon. Null deletes. */
export function writeItem(key: string, value: unknown): void {
  items = { ...items, [key]: { value, updatedAt: Date.now() } };
  save();
  window.clearTimeout(timer);
  timer = window.setTimeout(sync, SYNC_AFTER_CHANGE_MS);
}

export function syncState(): SyncState {
  return status;
}

/** The signed-in account's email, or null; undefined until it's known. */
export function currentAccount(): string | null | undefined {
  return account;
}

const api = (path: string) => `${import.meta.env.BASE_URL}api/${path}`;

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(api(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** The answer's error, in words, or a plain one when there's no server. */
async function failure(response: Response): Promise<Error> {
  try {
    const { error } = await response.json();
    if (typeof error === 'string') return new Error(error);
  } catch {
    // Not JSON: no API behind this address.
  }
  return new Error('The server can’t be reached right now. Try again soon.');
}

/** Asks the server who's signed in here. */
async function checkAccount(): Promise<void> {
  try {
    const response = await fetch(api('me'));
    if (response.status === 401) {
      account = null;
      setStatus({ state: 'signed-out' });
      return;
    }
    const body = response.ok ? await response.json() : null;
    if (typeof body?.email !== 'string') throw new Error('No API');
    adopt(body.email);
  } catch {
    account = undefined;
    setStatus({ state: 'local' });
  }
}

/**
 * The browser now holds `email`'s data. A guest's progress joins it; what
 * another account left behind here never does.
 */
function adopt(email: string): void {
  const holder = localStorage.getItem(OWNER_KEY);
  if (holder && holder !== email) clearLocal();
  localStorage.setItem(OWNER_KEY, email);
  save();
  account = email;
  serverHas = {};
  generation++;
}

/** Signs in, makes an account, or resets a password with a recovery code. */
async function enter(
  path: 'login' | 'signup' | 'recover',
  body: Record<string, string>,
): Promise<{ email: string; recoveryCode?: string }> {
  let response: Response;
  try {
    response = await post(path, body);
  } catch {
    throw new Error('The server can’t be reached right now. Try again soon.');
  }
  if (!response.ok) throw await failure(response);
  const result = await response.json();
  adopt(result.email);
  await sync();
  setStatus(status, true);
  return result;
}

export const signIn = (email: string, password: string) =>
  enter('login', { email, password });
export const signUp = (email: string, password: string) =>
  enter('signup', { email, password });
export const recoverAccount = (
  email: string,
  recoveryCode: string,
  password: string,
) => enter('recover', { email, recoveryCode, password });

/**
 * Signs out after a last sync, and clears this browser's copy so the next
 * person to use it starts fresh. Refused while changes haven't reached the
 * account, so signing out never loses them.
 */
export async function signOut(): Promise<void> {
  // One sync may be under way with older changes; the next sends the rest.
  await syncing;
  await sync();
  if (unsent().length > 0) {
    throw new Error(
      'Some changes haven’t reached your account yet. Connect to the internet, then sign out.',
    );
  }
  generation++;
  try {
    await post('logout', {});
  } catch {
    // Offline: the cookie runs out by itself; the copy here is cleared anyway.
  }
  clearLocal();
  localStorage.removeItem(OWNER_KEY);
  account = null;
  serverHas = {};
  setStatus({ state: 'signed-out' }, true);
}

export async function changePassword(
  current: string,
  password: string,
): Promise<void> {
  const response = await post('password', { current, password });
  if (!response.ok) throw await failure(response);
}

/** Called when the sync state changes, or another device's changes arrive. */
export function watch(callback: (arrived: boolean) => void): void {
  watchers.add(callback);
}

/**
 * Sends what's changed here and takes in what's changed elsewhere. Without
 * an API (none running, or offline), nothing is lost: the data stays here
 * and goes next time. While one sync runs, a call waits for it.
 */
export function sync(): Promise<void> {
  window.clearTimeout(timer);
  timer = window.setTimeout(sync, SYNC_EVERY_MS);
  syncing ??= syncNow().finally(() => (syncing = null));
  return syncing;
}

/** Changes the server doesn't have yet and can take. */
const unsent = () =>
  Object.entries(changedSince(serverHas, items)).filter(([, item]) =>
    fitsOnServer(item),
  );

/** The changes to send next: as many as fit in one request. */
function nextBatch(): { batch: StoredItems; more: boolean } {
  const batch: StoredItems = {};
  let size = 0;
  for (const [index, [key, item]] of unsent().entries()) {
    const itemSize = jsonBytes(key) + jsonBytes(item);
    if (index > 0 && size + itemSize > BATCH_BYTES) {
      return { batch, more: true };
    }
    batch[key] = item;
    size += itemSize;
  }
  return { batch, more: false };
}

async function syncNow(): Promise<void> {
  // The server couldn't be reached before: ask again who's signed in.
  if (account === undefined) await checkAccount();
  // Nobody signed in: everything stays here.
  if (typeof account !== 'string') return;
  const started = generation;
  setStatus({ state: 'syncing' });
  let arrived = false;
  try {
    for (let more = true; more;) {
      const next = nextBatch();
      more = next.more;
      const body = JSON.stringify({ items: next.batch });
      const response = await fetch(api('sync'), {
        method: 'POST',
        // Finishes even if the page is closing, so a last change isn't
        // lost; browsers allow that only for small requests.
        keepalive: jsonBytes(next.batch) < KEEPALIVE_BYTES,
        headers: { 'content-type': 'application/json' },
        body,
      });
      // Signed out or in as someone else meanwhile: not this browser's now.
      if (generation !== started) return;
      if (response.status === 401) {
        // The session ran out: kept here until you sign in again.
        account = null;
        setStatus({ state: 'signed-out' });
        return;
      }
      const answer = response.ok ? await response.json() : null;
      const remote = readItems(answer?.items);
      if (!remote) throw new Error(`Sync answered ${response.status}`);
      if (generation !== started) return;
      serverHas = remote;
      arrived ||= Object.keys(changedSince(items, remote)).length > 0;
      items = mergeItems(items, remote);
      save();
    }
    setStatus({ state: 'synced', at: Date.now() }, arrived);
  } catch {
    if (generation === started) setStatus({ state: 'local' });
  }
}

/** Syncs now and then from here on, and whenever the app comes back. */
export function startSyncing(): void {
  void checkAccount().then(sync);
  window.addEventListener('online', () => void sync());
  // Back to the app: take in other devices' changes. Leaving it (switching
  // apps, closing the tab): send this one's at once.
  document.addEventListener('visibilitychange', () => void sync());
}

export function exportData(): string {
  return exportFile(items, new Date().toISOString());
}

/** Merges an exported file in; null when the file isn't one. */
export function importData(text: string): number | null {
  const incoming = readExport(text);
  if (!incoming) return null;
  const changed = changedSince(items, incoming);
  items = mergeItems(items, incoming);
  save();
  void sync();
  return Object.keys(changed).length;
}
