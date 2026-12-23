/**
 * Your own data (notes, rules, revealed steps, progress), kept as items by
 * key. Each device keeps a copy and the server keeps one; when they meet,
 * the newer change to each item wins. A null value marks one deleted, so the
 * deletion spreads too.
 */
export interface StoredItem {
  value: unknown;
  /** When it last changed, in milliseconds since 1970. */
  updatedAt: number;
}

export type StoredItems = Record<string, StoredItem>;

// Generous for notes and for boards full of Pencil strokes, small enough
// that nobody fills a disk by accident.
const MAX_KEY_LENGTH = 200;
/** In bytes, as the server counts them: an emoji is four. */
export const MAX_VALUE_LENGTH = 1_000_000;

const encoder = new TextEncoder();
/** How many bytes a value takes as JSON. */
export const jsonBytes = (value: unknown) =>
  encoder.encode(JSON.stringify(value ?? null)).length;

/** Both sets of items, keeping the newer of each; a tie keeps `a`'s. */
export function mergeItems(a: StoredItems, b: StoredItems): StoredItems {
  const merged: StoredItems = { ...a };
  for (const [key, item] of Object.entries(b)) {
    if (!merged[key] || item.updatedAt > merged[key].updatedAt) {
      merged[key] = item;
    }
  }
  return merged;
}

/** Whether an item is small enough for the API to take. */
export const fitsOnServer = (item: StoredItem) =>
  jsonBytes(item.value) <= MAX_VALUE_LENGTH;

/** The items in `next` that are new or newer than in `before`. */
export function changedSince(
  before: StoredItems,
  next: StoredItems,
): StoredItems {
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, item]) => !before[key] || item.updatedAt > before[key].updatedAt,
    ),
  );
}

/**
 * Items from outside (a request, storage, an imported file), or null if it
 * isn't a set of items at all. A single bad item is left out, never the
 * rest: one oversized board mustn't cost everything else.
 */
export function readItems(
  input: unknown,
  maxValueLength = MAX_VALUE_LENGTH,
): StoredItems | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return null;
  }
  const items: StoredItems = {};
  for (const [key, item] of Object.entries(input)) {
    if (key.length === 0 || key.length > MAX_KEY_LENGTH) continue;
    // Would set the object's prototype rather than add an item.
    if (key === '__proto__') continue;
    if (typeof item !== 'object' || item === null) continue;
    const { value, updatedAt } = item as Partial<StoredItem>;
    if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) continue;
    if (maxValueLength !== Infinity && jsonBytes(value) > maxValueLength) {
      continue;
    }
    items[key] = { value: value ?? null, updatedAt };
  }
  return items;
}

/** What "Export my data" saves: everything, with when and what it is. */
export function exportFile(items: StoredItems, exportedAt: string): string {
  return `${JSON.stringify(
    { app: 'system-design-playground', exportedAt, items },
    null,
    2,
  )}\n`;
}

/** The items in an exported file, or null if it isn't one. */
export function readExport(text: string): StoredItems | null {
  try {
    const parsed = JSON.parse(text);
    return parsed?.app === 'system-design-playground'
      ? readItems(parsed.items)
      : null;
  } catch {
    return null;
  }
}
