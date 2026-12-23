/**
 * The pages that cover the board (Nutshell, Map, Library, a reading, Help,
 * the account), one at a time, each with its own address; and Back and
 * Forward between them and boards.
 */
import { examNow } from './exam.ts';
import { boardHash, EXAM_ON, openDesign, openTemplate } from './boards.ts';
import { showToast } from './toast.ts';
import {
  doneControl,
  fetchJson,
  openCard,
  openQuestionById,
  openReading,
} from './questions.ts';
import { setMenuOpen } from './layout.ts';
import { type HelpTry, renderHelp } from '../ui/help.ts';
import { showAccountPage } from './account.ts';
import {
  loadLibrary,
  type Reading,
  type ShelvedItem,
} from '../content/library.ts';
import { SECTIONS } from '../content/templateLibrary.ts';
import {
  bossKey,
  CASE_STUDIES,
  levelKey,
  type LevelRef,
  WORLDS,
  worldStates,
} from '../model/progress.ts';
import { readItem, writeItem } from '../ui/userStore.ts';
import { type MapTarget, renderMap } from '../ui/map.ts';
import { renderLibrary } from '../ui/library.ts';
import { renderReading } from '../ui/reading.ts';
import { session } from './state.ts';

export const backToNutshellButton =
  document.querySelector<HTMLElement>('#back-to-nutshell')!;
export const nutshell = document.querySelector<HTMLElement>('#nutshell')!;
const nutshellOpenButton =
  document.querySelector<HTMLElement>('#nutshell-open')!;
const nutshellCloseButton =
  document.querySelector<HTMLElement>('#nutshell-close')!;
export const map = document.querySelector<HTMLElement>('#map')!;
const mapContent = document.querySelector<HTMLElement>('#map-content')!;
const mapOpenButton = document.querySelector<HTMLElement>('#map-open')!;
const mapCloseButton = document.querySelector<HTMLElement>('#map-close')!;
export const library = document.querySelector<HTMLElement>('#library')!;
const libraryContent = document.querySelector<HTMLElement>('#library-content')!;
const libraryOpenButton = document.querySelector<HTMLElement>('#library-open')!;
const libraryCloseButton =
  document.querySelector<HTMLElement>('#library-close')!;
export const reader = document.querySelector<HTMLElement>('#reader')!;
export const help = document.querySelector<HTMLElement>('#help')!;
export const accountPage = document.querySelector<HTMLElement>('#account')!;
const helpContent = document.querySelector<HTMLElement>('#help-content')!;
const readerContent = document.querySelector<HTMLElement>('#reader-content')!;
const readerCloseButton = document.querySelector<HTMLElement>('#reader-close')!;

backToNutshellButton.addEventListener('click', () => history.back());

window.addEventListener('popstate', () => {
  const hash = decodeURIComponent(location.hash.slice(1));
  // During an exam only Help and the account page open; the address
  // goes back to the exam's board, which stays.
  if (examNow() && !['help', 'account', boardHash().slice(1)].includes(hash)) {
    history.replaceState(null, '', boardHash());
    showToast(EXAM_ON, { error: true });
    return;
  }
  if (hash === 'nutshell') {
    setNutshellOpen(true);
    session.nutshellReturnRow?.scrollIntoView({ block: 'center' });
    session.nutshellReturnRow?.focus({ preventScroll: true });
    session.nutshellReturnRow = null;
    return;
  }
  setNutshellOpen(false);
  if (hash === 'map') return setMapOpen(true);
  if (hash === 'library') return setLibraryOpen(true);
  if (hash === 'help') return setHelpOpen(true);
  if (hash === 'account') return setAccountOpen(true);
  // Anything else is a board: it shows, with no page over it.
  closePages();
  // Questions and designs keep their own boards.
  if (hash.startsWith('design:')) {
    const id = hash.slice('design:'.length);
    if (!(session.owner.type === 'design' && session.owner.id === id))
      openDesign(id);
    return;
  }
  if (hash.startsWith('q:')) {
    const id = hash.slice(2);
    if (!(session.owner.type === 'question' && session.owner.id === id)) {
      void openQuestionById(id);
    }
    return;
  }
  if (hash !== (session.currentTemplate?.id ?? '')) openTemplate(hash);
});

/** The Nutshell page covers the board; its address is #nutshell. */
/** Closes every page over the board, to show the board itself. */
export function closePages(): void {
  setNutshellOpen(false);
  setMapOpen(false);
  setLibraryOpen(false);
  setHelpOpen(false);
  setAccountOpen(false);
  setReaderOpen(false);
}

export function setNutshellOpen(open: boolean): void {
  if (open) setMapOpen(false);
  if (open) setLibraryOpen(false);
  if (open) setReaderOpen(false);
  if (open) setHelpOpen(false);
  if (open) setAccountOpen(false);
  const wasOpen = !nutshell.hidden;
  nutshell.hidden = !open;
  nutshellOpenButton.ariaPressed = String(open);
  setMenuOpen(false);
  if (open) history.replaceState(null, '', '#nutshell');
  else if (wasOpen) history.replaceState(null, '', boardHash());
  if (open) nutshell.scrollTop = 0;
}

/** Help covers the board like the other pages; its address is #help. */
export function setHelpOpen(open: boolean): void {
  if (open === !help.hidden) return;
  if (open) {
    setAccountOpen(false);
    setNutshellOpen(false);
    setLibraryOpen(false);
    setMapOpen(false);
    setReaderOpen(false);
    if (!helpContent.hasChildNodes()) renderHelp(helpContent, tryFromHelp);
    help.scrollTop = 0;
  }
  help.hidden = !open;
  setMenuOpen(false);
  history.replaceState(null, '', open ? '#help' : boardHash());
}
document
  .querySelector('#help-open')!
  .addEventListener('click', () => setHelpOpen(true));
document
  .querySelector('#help-close')!
  .addEventListener('click', () => setHelpOpen(false));

/** The account page covers the board too; its address is #account. */
export function setAccountOpen(open: boolean): void {
  if (open === !accountPage.hidden) return;
  if (open) {
    setNutshellOpen(false);
    setLibraryOpen(false);
    setMapOpen(false);
    setReaderOpen(false);
    setHelpOpen(false);
    showAccountPage();
    accountPage.scrollTop = 0;
  }
  accountPage.hidden = !open;
  setMenuOpen(false);
  history.replaceState(null, '', open ? '#account' : boardHash());
}

/** A guide's Try it: the board or page it's about. */
function tryFromHelp(target: HelpTry): void {
  setHelpOpen(false);
  if (examNow()) return showToast(EXAM_ON, { error: true });
  if (target.page === 'map') setMapOpen(true);
  if (target.page === 'library') setLibraryOpen(true);
  if (target.page === 'nutshell') setNutshellOpen(true);
  if (target.page === 'account') setAccountOpen(true);
  if (target.board !== undefined) openTemplate(target.board);
}
nutshellOpenButton.addEventListener('click', () =>
  setNutshellOpen(nutshell.hidden),
);
nutshellCloseButton.addEventListener('click', () => setNutshellOpen(false));

/** "back-of-the-envelope-estimation" as words, for a copy not here. */
const titleFromId = (id: string) =>
  id
    .split('/')
    .pop()!
    .replace(/-/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());

/** "4. A Framework…" reads out of order on the Map: the book's number goes. */
const withoutChapter = (title: string) => title.replace(/^\d+\.\s+/, '');

/** The map covers the board, like the Library and Nutshell pages. */
export function setMapOpen(open: boolean): void {
  if (open) {
    setNutshellOpen(false);
    setLibraryOpen(false);
    setReaderOpen(false);
    setHelpOpen(false);
    setAccountOpen(false);
  }
  const wasOpen = !map.hidden;
  map.hidden = !open;
  mapOpenButton.ariaPressed = String(open);
  setMenuOpen(false);
  // Its own address, so a reload or Back lands on it again.
  if (open) history.replaceState(null, '', '#map');
  else if (wasOpen) history.replaceState(null, '', boardHash());
  if (open) {
    map.scrollTop = 0;
    void showMap();
  }
}
mapOpenButton.addEventListener('click', () => setMapOpen(map.hidden));
mapCloseButton.addEventListener('click', () => setMapOpen(false));

export async function showMap(): Promise<void> {
  session.shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  const items = new Map(
    (await session.shelves).flatMap((shelf) =>
      shelf.items.map((i) => [i.id, i]),
    ),
  );
  const boards = new Map(
    SECTIONS.flatMap((s) => s.templates.map((t) => [t.id, t])),
  );
  const isDone = (ref: LevelRef) => readItem(levelKey(ref)) !== undefined;
  const isHere = (ref: LevelRef) =>
    'board' in ref ? boards.has(ref.board) : items.has(ref.reading);
  const isCleared = (id: string) => readItem(bossKey(id)) !== undefined;
  const states = worldStates(WORLDS, { isDone, isHere, isCleared });
  const worlds = WORLDS.map((world, i) => ({
    world,
    state: states[i],
    levels: world.levels.map((ref) => {
      const item = 'reading' in ref ? items.get(ref.reading) : undefined;
      return {
        ref,
        title:
          'board' in ref
            ? (boards.get(ref.board)?.title ?? ref.board)
            : withoutChapter(item?.title ?? titleFromId(ref.reading)),
        kind:
          'board' in ref
            ? ('Board' as const)
            : item?.kind === 'question'
              ? ('Question' as const)
              : ('Reading' as const),
        here: isHere(ref),
        done: isDone(ref),
      };
    }),
    bosses: world.bosses.map((id) => ({
      id,
      title: withoutChapter(items.get(id)?.title ?? titleFromId(id)),
      here: items.has(id),
      cleared: isCleared(id),
    })),
  }));
  const cases = items.get(CASE_STUDIES);
  renderMap(
    mapContent,
    worlds,
    (target: MapTarget) => {
      const openById = (id: string) => {
        const item = items.get(id);
        if (item) void openReading(item, 'map');
      };
      if ('boss' in target) return openById(target.boss);
      const { level } = target;
      if ('reading' in level) return openById(level.reading);
      setMapOpen(false);
      openTemplate(level.board);
    },
    cases ? () => void openReading(cases, 'map') : null,
  );
}

// The Library's readings once loaded, for what explains each component.
let loadedItems: ShelvedItem[] | null = null;

/** The Library's readings, or none yet: loading them redraws the drawer. */
export function libraryItems(): ShelvedItem[] {
  if (loadedItems) return loadedItems;
  session.shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  void session.shelves.then((loaded) => {
    if (loadedItems) return;
    loadedItems = loaded.flatMap((shelf) => shelf.items);
    session.drawerShowing = '';
  });
  return [];
}

/** The library covers the board, like the Nutshell page. */
export function setLibraryOpen(
  open: boolean,
  { keepPlace = false } = {},
): void {
  if (open && !nutshell.hidden) setNutshellOpen(false);
  if (open && !map.hidden) setMapOpen(false);
  if (open) setReaderOpen(false);
  if (open) setHelpOpen(false);
  if (open) setAccountOpen(false);
  const wasOpen = !library.hidden;
  library.hidden = !open;
  libraryOpenButton.ariaPressed = String(open);
  setMenuOpen(false);
  if (open) history.replaceState(null, '', '#library');
  else if (wasOpen) history.replaceState(null, '', boardHash());
  if (!open) return;
  const place = keepPlace ? library.scrollTop : 0;
  session.shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  session.shelves.then((loaded) => {
    renderLibrary(libraryContent, loaded, {
      openReading: (item) => void openReading(item, 'library'),
      openCard: (card, source) => void openCard(card, source),
      isDone: (id) => readItem(levelKey({ reading: id })) !== undefined,
      setDone: (id, done) =>
        writeItem(levelKey({ reading: id }), done ? Date.now() : null),
      isHidden: (id) => readItem(`hidden:${id}`) !== undefined,
      setHidden: (id, hidden) =>
        writeItem(`hidden:${id}`, hidden ? Date.now() : null),
    });
    library.scrollTop = place;
  });
}
libraryOpenButton.addEventListener('click', () =>
  setLibraryOpen(library.hidden),
);
libraryCloseButton.addEventListener('click', () => setLibraryOpen(false));

/** Where a full-page reading goes back to when it's closed. */
export type ReaderOrigin = 'library' | 'map' | null;
let readerOrigin: ReaderOrigin = null;

/** A reading (not a question) covers the board, full page. */
export function setReaderOpen(open: boolean): void {
  reader.hidden = !open;
  if (open) {
    setMenuOpen(false);
    reader.scrollTop = 0;
  }
}

export function closeReader(): void {
  setReaderOpen(false);
  if (readerOrigin === 'library') setLibraryOpen(true, { keepPlace: true });
  if (readerOrigin === 'map') setMapOpen(true);
  readerOrigin = null;
}
readerCloseButton.addEventListener('click', closeReader);

export function showInReader(
  reading: Reading,
  url: string,
  from: ReaderOrigin,
) {
  setLibraryOpen(false);
  setMapOpen(false);
  setNutshellOpen(false);
  readerOrigin = from;
  renderReading(readerContent, reading, url, closeReader, {
    backLabel:
      from === 'library' ? '← Library' : from === 'map' ? '← Map' : '← Board',
    extras: [doneControl({ reading: reading.id })],
  });
  setReaderOpen(true);
}
