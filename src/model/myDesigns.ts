import type { Template } from './templates.ts';

/** A board you saved under a name. It saves itself while it's open. */
export interface SavedDesign {
  name: string;
  savedAt: number;
  board: Template;
}

/** A board saved by itself: a question's, or the blank board's. */
export interface SavedBoard {
  savedAt: number;
  board: Template;
}

export const designKey = (id: string) => `design:${id}`;
export const questionBoardKey = (questionId: string) => `board:${questionId}`;
/** An exam's board, kept apart so it never saves over your practice. */
export const examBoardKey = (questionId: string) => `board:exam:${questionId}`;
/** The board you build from Blank board, back after a reload. */
export const SCRATCH_KEY = 'board:scratch';

/** A short id, unique enough for one person's designs. */
export function newDesignId(
  now = Date.now(),
  random: () => number = Math.random,
): string {
  return `${now.toString(36)}${Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0')}`;
}

/** Saved designs from your data, newest first, each with its id. */
export function savedDesigns(
  items: [string, SavedDesign][],
): (SavedDesign & { id: string })[] {
  return items
    .filter(([, design]) => design?.board && typeof design.name === 'string')
    .map(([key, design]) => ({ ...design, id: key.replace(/^design:/, '') }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** A name no other design has: "Pastebin", then "Pastebin 2"… */
export function freeName(base: string, taken: string[]): string {
  const name = base.trim() || 'My design';
  if (!taken.includes(name)) return name;
  for (let n = 2; ; n++) {
    if (!taken.includes(`${name} ${n}`)) return `${name} ${n}`;
  }
}

/**
 * What a board holds, as text, to tell whether it changed since it was last
 * saved. Positions are rounded, so cables settling don't count as changes.
 */
export function boardText(board: Template): string {
  return JSON.stringify(board, (key, value) =>
    (key === 'x' || key === 'y') && typeof value === 'number'
      ? Math.round(value)
      : value,
  );
}
