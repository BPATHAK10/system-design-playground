import categories from './components/categories.json' with { type: 'json' };
import componentFiles from './components/index.ts';

export type Category =
  | 'external'
  | 'edge'
  | 'routing'
  | 'compute'
  | 'data'
  | 'async'
  | 'observability';

/** A small, concrete example of what the component holds or does. */
export type Sample =
  | { type: 'table'; caption: string; columns: string[]; rows: string[][] }
  | { type: 'code'; caption: string; language: string; code: string };

/** Plain-language explanation shown when a component is selected. */
export interface ComponentInfo {
  what: string;
  why: string;
  analogy: string;
  examples: string[];
  samples?: Sample[];
}

export interface ComponentKind {
  id: string;
  label: string;
  badge: string;
  category: Category;
  /**
   * Roughly how many requests a second one of these handles before it gets
   * too busy. Clients have none: they send traffic rather than receive it.
   */
  capacity?: number;
  /**
   * A managed service that keeps copies of itself in several availability
   * zones (as its AWS equivalent does), so one machine failing doesn't take
   * it down. Everything else needs a second copy on the board for that.
   */
  redundant?: boolean;
  /** Other words people search for it by ("reverse proxy", "mapreduce"). */
  aliases?: string[];
  info: ComponentInfo;
}

export interface CategoryInfo {
  id: Category;
  label: string;
  color: string;
}

export const CATEGORIES = categories as CategoryInfo[];
// JSON can't express the Sample union, so the shape is asserted here and
// checked by components.test.ts.
export const COMPONENT_KINDS = componentFiles as ComponentKind[];

export function isKnownKind(id: string): boolean {
  return COMPONENT_KINDS.some((candidate) => candidate.id === id);
}

export function findKind(id: string): ComponentKind {
  const match = COMPONENT_KINDS.find((candidate) => candidate.id === id);
  if (!match) throw new Error(`Unknown component kind: ${id}`);
  return match;
}

/**
 * Whether a component matches what's typed in the palette's search: every
 * word must appear in its name, badge, category, examples or aliases.
 */
export function componentMatches(kind: ComponentKind, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const category = CATEGORIES.find((c) => c.id === kind.category)?.label;
  const text = [
    kind.label,
    kind.badge,
    category,
    ...kind.info.examples,
    ...(kind.aliases ?? []),
  ]
    .join(' ')
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

export function categoryColor(category: Category): string {
  return CATEGORIES.find((candidate) => candidate.id === category)!.color;
}
