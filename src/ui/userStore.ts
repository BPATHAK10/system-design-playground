import {
  changedSince,
  exportFile,
  mergeItems,
  readExport,
  readItems,
  type StoredItems,
} from '../model/userData.ts';

/**
 * Your own data, kept in this browser first and synced with the API when
 * there is one: so the app works offline, and laptop and phone agree.
 */
const LOCAL_KEY = 'sdp:data';
// Soon after a change, so a quick switch to the phone already sees it.
const SYNC_AFTER_CHANGE_MS = 1_000;
// Often enough to pick up changes made on another device.
const SYNC_EVERY_MS = 30_000;

export type SyncState =
  { state: 'synced'; at: number } | { state: 'local' } | { state: 'syncing' };

let items: StoredItems = load();
// What the server is known to hold, so only changes are sent.
let serverHas: StoredItems = {};
let status: SyncState = { state: 'local' };
let timer: number | undefined;
const watchers = new Set<(arrived: boolean) => void>();

function load(): StoredItems {
  let stored: StoredItems = {};
  try {
    stored =
      readItems(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}')) ?? {};
  } catch {
    // Unreadable: start again rather than break the app.
  }
  return mergeItems(stored, fromEarlierVersions());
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

function save(): void {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(items));
  } catch {
    // Full or off: the data lasts until reload, and still syncs.
  }
}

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

/** Called when the sync state changes, or another device's changes arrive. */
export function watch(callback: (arrived: boolean) => void): void {
  watchers.add(callback);
}

/**
 * Sends what's changed here and takes in what's changed elsewhere, in one
 * request. Without an API (none running, or offline), nothing is lost: the
 * data stays here and goes next time.
 */
export async function sync(): Promise<void> {
  window.clearTimeout(timer);
  timer = window.setTimeout(sync, SYNC_EVERY_MS);
  if (status.state === 'syncing') return;
  setStatus({ state: 'syncing' });
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}api/sync`, {
      method: 'POST',
      // Finishes even if the page is closing, so a last change isn't lost.
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: changedSince(serverHas, items) }),
    });
    const body = response.ok ? await response.json() : null;
    const remote = readItems(body?.items);
    if (!remote) throw new Error(`Sync answered ${response.status}`);
    serverHas = remote;
    const arrived = Object.keys(changedSince(items, remote)).length > 0;
    items = mergeItems(items, remote);
    save();
    setStatus({ state: 'synced', at: Date.now() }, arrived);
  } catch {
    setStatus({ state: 'local' });
  }
}

/** Syncs now and then from here on, and whenever the app comes back. */
export function startSyncing(): void {
  void sync();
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
