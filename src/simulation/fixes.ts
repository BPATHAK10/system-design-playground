import fixes from '../content/fixes.json' with { type: 'json' };

/**
 * One thing to try when a component is too busy. It either works in one
 * click on the board (an action) or links to the board that teaches it.
 * Only fixes the board can show working are suggested.
 */
export interface Fix {
  title: string;
  why: string;
  action?: 'add-copy';
  /** A template or foundation id. */
  board?: string;
  /** Only takes reads off it, so it can't help with writes. */
  readsOnly?: boolean;
}

const FIXES = fixes as Record<string, Fix[]>;

/**
 * What to try for a busy component of this kind, best first. When its reads
 * already go elsewhere (a primary with replicas), it's busy with writes, and
 * fixes that only take reads off it are left out.
 */
export function fixesFor(kind: string, { readsElsewhere = false } = {}): Fix[] {
  return (FIXES[kind] ?? []).filter(
    (fix) => !(readsElsewhere && fix.readsOnly),
  );
}
