import type { LevelRef, World, WorldState } from '../model/progress.ts';
import { element } from './dom.ts';

export interface MapLevel {
  ref: LevelRef;
  title: string;
  kind: 'Board' | 'Reading' | 'Question';
  /** False for a personal copy that isn't on this machine. */
  here: boolean;
  done: boolean;
}

export interface MapBoss {
  id: string;
  title: string;
  here: boolean;
  cleared: boolean;
}

export interface MapWorld {
  world: World;
  state: WorldState;
  levels: MapLevel[];
  bosses: MapBoss[];
}

export type MapTarget = { level: LevelRef } | { boss: string };

function entry(
  title: string,
  tag: string,
  enabled: boolean,
  open: () => void,
): HTMLElement {
  const item = element('li');
  const button = element('button', 'library-entry');
  button.setAttribute('type', 'button');
  button.append(
    element('span', '', title),
    element('span', 'library-tag', tag),
  );
  (button as HTMLButtonElement).disabled = !enabled;
  button.addEventListener('click', open);
  item.append(button);
  return item;
}

/**
 * The worlds in order: each a few levels (lesson boards and readings) and
 * then bosses. The first world is open; clearing a boss opens the next.
 */
export function renderMap(
  container: HTMLElement,
  worlds: MapWorld[],
  open: (target: MapTarget) => void,
  caseStudies: (() => void) | null,
): void {
  const cards = worlds.map(({ world, state, levels, bosses }, i) => {
    const card = element(
      'section',
      `map-world${state.unlocked ? '' : ' map-locked'}`,
    );
    const progress = element('div', 'map-progress');
    progress.style.setProperty(
      '--fill',
      `${state.total ? (state.done / state.total) * 100 : 0}%`,
    );
    card.append(
      element(
        'p',
        'eyebrow',
        `World ${i + 1}${state.cleared ? ' · cleared' : ''}`,
      ),
      element('h2', 'drawer-title', world.title),
      element('p', 'library-meta', world.summary),
      progress,
      element(
        'p',
        'library-meta',
        `${state.done} of ${state.total} levels done`,
      ),
    );
    if (!state.unlocked) {
      card.append(
        element(
          'p',
          'map-lock',
          `🔒 Clear a boss of World ${i} to open this world's boss exams. Its levels and bosses are open to look around and practise.`,
        ),
      );
    }
    const list = element('ul', 'library-list');
    for (const level of levels) {
      const tag = level.done
        ? `✓ ${level.kind}`
        : level.here
          ? level.kind
          : 'Personal copy';
      list.append(
        entry(level.title, tag, level.here, () => open({ level: level.ref })),
      );
    }
    card.append(list, element('h3', 'library-group', 'Bosses'));
    const bossList = element('ul', 'library-list');
    for (const boss of bosses) {
      const tag = boss.cleared
        ? '✓ Cleared'
        : boss.here
          ? 'Boss'
          : 'Personal copy';
      bossList.append(
        entry(boss.title, tag, boss.here, () => open({ boss: boss.id })),
      );
    }
    card.append(
      bossList,
      element(
        'p',
        'score-note',
        state.unlocked
          ? 'Practise a boss any time; clearing one, in exam mode, opens the next world.'
          : 'Practise a boss any time; its exam opens with this world.',
      ),
    );
    return card;
  });

  container.replaceChildren(
    element('h1', 'nutshell-title', 'Map'),
    element(
      'p',
      'drawer-lede',
      'Five worlds, each a few levels and then bosses: real interview questions that use what the levels teach. Mark a level done when you have worked through it.',
    ),
    ...cards,
  );
  if (caseStudies) {
    const shelf = element(
      'button',
      'secondary-button map-cases',
      'Case studies: real systems and engineering blogs',
    );
    shelf.setAttribute('type', 'button');
    shelf.addEventListener('click', caseStudies);
    container.append(shelf);
  }
}
