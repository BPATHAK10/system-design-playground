import worldsFile from '../content/worlds.json' with { type: 'json' };

/** A level is a lesson board or a reading from the library. */
export type LevelRef = { board: string } | { reading: string };

export interface World {
  id: string;
  title: string;
  summary: string;
  levels: LevelRef[];
  /** Questions (reading ids) that end the world; clearing one unlocks the next. */
  bosses: string[];
}

export const WORLDS = worldsFile.worlds as World[];
/** Real systems and engineering blogs, to read alongside the worlds. */
export const CASE_STUDIES = worldsFile.caseStudies;

/** Where a level's progress is kept with your data. */
export function levelKey(ref: LevelRef): string {
  return 'board' in ref
    ? `done:board:${ref.board}`
    : `done:read:${ref.reading}`;
}

/** Where a boss's clearing is kept with your data. */
export const bossKey = (readingId: string) => `cleared:${readingId}`;

export interface WorldState {
  unlocked: boolean;
  /** Levels done, out of those there are here. */
  done: number;
  total: number;
  /** A boss of this world has been cleared. */
  cleared: boolean;
}

/**
 * How far along each world is. The first is always open; each next one
 * opens when a boss of the one before is cleared. A boss only counts once
 * its own world is open, so worlds open in order. Levels from personal
 * copies only count where those copies exist.
 */
export function worldStates(
  worlds: World[],
  {
    isDone,
    isHere,
    isCleared,
  }: {
    isDone: (ref: LevelRef) => boolean;
    isHere: (ref: LevelRef) => boolean;
    isCleared: (bossId: string) => boolean;
  },
): WorldState[] {
  const states: WorldState[] = [];
  worlds.forEach((world, i) => {
    const here = world.levels.filter(isHere);
    const unlocked = i === 0 || states[i - 1].cleared;
    states.push({
      unlocked,
      done: here.filter(isDone).length,
      total: here.length,
      cleared: unlocked && world.bosses.some(isCleared),
    });
  });
  return states;
}
