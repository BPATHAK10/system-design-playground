/**
 * Readings and questions: opening them (a question beside its own board),
 * checking a design against answer keys, attempts, and putting a key's
 * answer on the board.
 */
import {
  keyUrl,
  LINK_SOURCES,
  type LinkCard,
  type LinkSource,
  loadLibrary,
  type Reading,
} from '../content/library.ts';
import {
  type AnswerKey,
  asAnswerKey,
  ON_THE_BOARD,
} from '../simulation/answerKey.ts';
import {
  bossKey,
  levelKey,
  type LevelRef,
  WORLDS,
  worldStates,
} from '../model/progress.ts';
import { itemsWithPrefix, readItem, writeItem } from '../ui/userStore.ts';
import { examNow } from './exam.ts';
import { showToast } from './toast.ts';
import {
  boardHash,
  emptyBoardFor,
  EXAM_ON,
  presentBoard,
  templateSelect,
} from './boards.ts';
import { type ReaderOrigin, showInReader } from './pages.ts';
import { showLessonFor, showNode } from './drawer.ts';
import { type Attempt, gradeAttempt } from '../simulation/exam.ts';
import { attemptsSection } from '../ui/exam.ts';
import { computeScore } from '../simulation/score.ts';
import { design, scene, session, undoHistory } from './state.ts';
import { buildAnswerBoard, usualWiring } from '../simulation/answerBoard.ts';
import { SECTIONS } from '../content/templateLibrary.ts';
import { Design } from '../model/design.ts';
import { answerBoardSection } from '../ui/reading.ts';
import { findKind } from '../content/components.ts';
import { scorePanel } from './panels.ts';
import { keepAsDesign } from './designs.ts';
import { setGroupMode } from './pointer.ts';
import { checkSection } from '../ui/checkPanel.ts';

/** A question by its id, from the Library or a linked site's cards. */
export async function openQuestionById(id: string): Promise<void> {
  session.shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  const item = (await session.shelves)
    .flatMap((shelf) => shelf.items)
    .find((candidate) => candidate.id === id);
  if (item) return openReading(item);
  for (const source of LINK_SOURCES) {
    const card = source.cards.find((candidate) => candidate.id === id);
    if (card) return openCard(card, source);
  }
}

export async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    return response.ok ? await response.json() : null;
  } catch {
    // Missing (no personal copies here) or not JSON: nothing to show.
    return null;
  }
}

/** Marks a level done, or not, with your data; the map ticks it. */
export function doneControl(ref: LevelRef): HTMLElement {
  const key = levelKey(ref);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary-button level-done';
  const show = () => {
    const done = readItem(key) !== undefined;
    button.textContent = done ? '✓ Done (tap to undo)' : 'Mark as done';
    button.ariaPressed = String(done);
  };
  button.addEventListener('click', () => {
    writeItem(key, readItem(key) === undefined ? Date.now() : null);
    show();
  });
  show();
  return button;
}

// Counts what's been asked to open, so a slow fetch that comes back after
// something else was opened doesn't replace it.
let opening = 0;

/** A question can't take the board while an exam is on another one. */
function examElsewhere(questionId: string): boolean {
  const exam = examNow();
  if (!exam || exam.readingId === questionId) return false;
  showToast(EXAM_ON, { error: true });
  return true;
}

/**
 * Opens a reading full page. A question opens in the drawer instead,
 * beside an empty board to answer it on.
 */
export async function openReading(
  item: { url: string; title: string; kind?: Reading['kind'] },
  from: ReaderOrigin = null,
) {
  const ticket = ++opening;
  // Only questions have answer keys.
  const [reading, key] = await Promise.all([
    fetchJson(item.url) as Promise<Reading | null>,
    item.kind === 'reading'
      ? null
      : fetchJson(keyUrl(item.url)).then(asAnswerKey),
  ]);
  if (ticket !== opening) return;
  if (!reading) {
    showToast(`Couldn't open "${item.title}".`, { error: true });
    return;
  }
  if (reading.kind !== 'question') {
    showInReader(reading, item.url, from);
    return;
  }
  if (examElsewhere(reading.id)) return;
  emptyBoardFor(reading.id);
  const openedAt = Date.now();
  const check =
    reading.kind === 'question'
      ? checkFor(
          reading.id,
          key ? [{ source: reading.source, key }] : [],
          key ? (typed) => savePractice(key, typed, openedAt) : undefined,
        )
      : undefined;
  const attempts = document.createElement('div');
  session.currentReading = {
    type: 'reading',
    reading,
    url: item.url,
    key,
    check,
    attempts,
    openedAt,
  };
  showAttempts();
  showLessonFor();
}

export const isBoss = (readingId: string) =>
  WORLDS.some((world) => world.bosses.includes(readingId));

/** For a boss in a locked world: the world to clear first; 0 otherwise. */
export function lockedUntil(readingId: string): number {
  const world = WORLDS.findIndex((w) => w.bosses.includes(readingId));
  if (world <= 0) return 0;
  const states = worldStates(WORLDS, {
    isDone: () => false,
    isHere: () => true,
    isCleared: (id) => readItem(bossKey(id)) !== undefined,
  });
  return states[world].unlocked ? 0 : world;
}

const attemptsAt = (readingId: string) =>
  itemsWithPrefix<Attempt>(`attempt:${readingId}:`).map(([, a]) => a);

/** Refills the open question's history, without redrawing the drawer. */
export function showAttempts(): void {
  if (session.currentReading?.type !== 'reading') return;
  const history = attemptsSection(
    attemptsAt(session.currentReading.reading.id),
  );
  session.currentReading.attempts.replaceChildren(
    ...(history ? [history] : []),
  );
}

export function saveAttempt(attempt: Attempt): void {
  writeItem(`attempt:${attempt.readingId}:${attempt.finishedAt}`, attempt);
}

/** A practice check is an attempt too: it never clears a boss. */
function savePractice(
  key: AnswerKey,
  typed: ReadonlyMap<string, string>,
  openedAt: number,
): void {
  const report = computeScore(design);
  if (!report) return;
  const { attempt } = gradeAttempt({
    design,
    report,
    key,
    typed,
    mode: 'practice',
    startedAt: openedAt,
    finishedAt: Date.now(),
  });
  saveAttempt(attempt);
  showAttempts();
}

/**
 * A linked question, checked with the keys of readings that answer the
 * same question (those that exist here) and your own rules.
 */
export async function openCard(card: LinkCard, source: LinkSource) {
  const ticket = ++opening;
  const loaded = session.shelves ? await session.shelves : [];
  const keys: { source: string; key: AnswerKey }[] = [];
  for (const id of card.keys ?? []) {
    for (const shelf of loaded) {
      const item = shelf.items.find((candidate) => candidate.id === id);
      const key = item && asAnswerKey(await fetchJson(keyUrl(item.url)));
      if (key) keys.push({ source: shelf.name, key });
    }
  }
  if (ticket !== opening || examElsewhere(card.id)) return;
  emptyBoardFor(card.id);
  session.currentReading = {
    type: 'card',
    card,
    source,
    check: checkFor(card.id, keys),
    answer:
      keys.find(({ key }) =>
        key.rules.some((rule) => ON_THE_BOARD.has(rule.type)),
      ) ?? null,
  };
  showLessonFor();
}

// Parts a key doesn't connect are wired the way the lesson boards wire them.
const ANSWER_WIRING = usualWiring(
  SECTIONS.flatMap((section) => section.templates),
);

type KeyedAnswer = { source: string; key: AnswerKey };

/** What putting a key's answer on the board would do, and a button for it. */
export function answerControl(answer: KeyedAnswer): HTMLElement {
  const preview = buildAnswerBoard(new Design(), answer.key, ANSWER_WIRING);
  return answerBoardSection({
    source: answer.source,
    wired: preview.wiredAsUsual.map((kind) => findKind(kind).label),
    sizedFor: preview.sizedFor,
    put: () => putAnswerOnBoard(answer),
  });
}

/**
 * Replaces the board with the key's answer, as one undoable step. Your
 * board and the answer go into Score's Compare as A and B.
 */
export function putAnswerOnBoard({ key }: KeyedAnswer): void {
  const yours = design.nodes.length > 0 ? computeScore(design) : null;
  if (yours) scorePanel.keep('a', design, yours, 'your board');
  // Your own board is kept as a design, since the answer saves over it.
  const title =
    session.currentReading?.type === 'reading'
      ? session.currentReading.reading.title
      : session.currentReading?.type === 'card'
        ? session.currentReading.card.title
        : null;
  const kept =
    design.nodes.length > 0 && title
      ? keepAsDesign(`${title}: my board`)
      : null;
  undoHistory.record(design);
  setGroupMode(false);
  scene.selection = null;
  session.currentTemplate = null;
  session.currentSection = null;
  templateSelect.value = '';
  buildAnswerBoard(design, key, ANSWER_WIRING);
  presentBoard(boardHash());
  const answer = computeScore(design);
  if (answer) scorePanel.keep('b', design, answer, 'the answer');
  showToast(
    kept
      ? `The answer is on the board. Yours is in My designs as “${kept}”, and in Score → Compare as A.`
      : 'The answer is on the board.',
    { undo: true },
  );
}

function checkFor(
  ownerId: string,
  keys: { source: string; key: AnswerKey }[],
  onCheck?: (typed: ReadonlyMap<string, string>) => void,
): HTMLElement {
  return checkSection({
    keys,
    ownerId,
    design,
    showMe: ([id]) => showNode(id),
    onCheck,
  });
}
