/**
 * What the app's parts share: the design on the board, its undo history,
 * the scene drawn on the canvas, and `session`, the few things about the
 * current moment that several parts read and change.
 */
import type {
  LinkCard,
  LinkSource,
  Reading,
  Shelf,
} from '../content/library.ts';
import type { TemplateSection } from '../content/templateLibrary.ts';
import type { Template } from '../model/templates.ts';
import type { AnswerKey, RuleResult } from '../simulation/answerKey.ts';
import type { Attempt } from '../simulation/exam.ts';
import settings from '../content/settings.json' with { type: 'json' };
import { type Point } from '../model/geometry.ts';
import { Design } from '../model/design.ts';
import { UndoHistory } from '../model/history.ts';
import { type Scene } from '../board/render.ts';

export type Gesture =
  | { type: 'idle' }
  | { type: 'moving-node'; nodeId: string; grabOffset: Point; moved: boolean }
  | { type: 'drawing-cable' }
  | {
      type: 'holding-cable-end';
      cableId: string;
      end: 'from' | 'to';
      start: Point;
    }
  | {
      type: 'moving-group';
      index: number;
      // Captured when grabbed, so components it passes over stay behind.
      nodeIds: string[];
      last: Point;
      moved: boolean;
    }
  | { type: 'drawing-group'; start: Point }
  // A box dragged out to pick components; `adding` keeps what was picked.
  | { type: 'boxing'; start: Point; adding: boolean }
  | { type: 'moving-picked'; last: Point; moved: boolean }
  // A freehand line being drawn, or strokes being rubbed out.
  | { type: 'sketching' }
  | { type: 'erasing'; recorded: boolean }
  | {
      type: 'resizing-group';
      index: number;
      fixedCorner: Point;
      moved: boolean;
    }
  | { type: 'panning'; last: Point }
  // Two fingers: `center` and `distance` are in screen pixels.
  | { type: 'pinching'; center: Point; distance: number };

export const canvas = document.querySelector<HTMLCanvasElement>('#board')!;
export const ctx = canvas.getContext('2d')!;

export const design = new Design();
export const undoHistory = new UndoHistory();
// Components taken down to see what happens: a what-if, not part of the board.
export const down = new Set<string>();
export const scene: Scene = {
  design,
  camera: { x: 0, y: 0, scale: 1 },
  selection: null,
  hoveredNodeId: null,
  hoveredGroup: null,
  groupDraft: null,
  openWheel: null,
  load: null,
  down,
  resizingGroup: null,
  hoveredPort: null,
  draft: null,
  flow: { ...settings.flow },
  time: 0,
  picked: new Set(),
  marquee: null,
  trafficTime: 0,
  traffic: null,
};
// Components picked together with a box, or Shift, Cmd or Ctrl-click.
export const picked = scene.picked as Set<string>;

/**
 * Whose board is on screen, so it can save itself as you work: a question's,
 * an exam's, one of your designs, or the blank board's. Lesson boards reset
 * when reopened, so they aren't saved unless you name them.
 */
export type BoardOwner =
  | { type: 'question'; id: string }
  | { type: 'exam'; id: string }
  | { type: 'design'; id: string }
  | { type: 'scratch' }
  | { type: 'lesson' };

/** A reading or linked question open in the drawer, in place of a lesson. */
export type OpenReading =
  | {
      type: 'reading';
      reading: Reading;
      url: string;
      key: AnswerKey | null;
      check?: HTMLElement;
      /** Filled with the attempt history, and refilled after each check. */
      attempts: HTMLElement;
      openedAt: number;
    }
  | {
      type: 'card';
      card: LinkCard;
      source: LinkSource;
      check: HTMLElement;
      /** A key that answers the same question, to put on the board. */
      answer: { source: string; key: AnswerKey } | null;
    };

/** The last graded attempt, shown at the top of its question until another. */
export interface LastResult {
  readingId: string;
  attempt: Attempt;
  results: RuleResult[];
  clearedBoss: boolean;
}

export const session: {
  /**
   * Whose board this is. Nothing until the first board opens, so opening the
   * app at a lesson or a design never saves the empty start over the blank
   * board.
   */
  owner: BoardOwner;
  /** What the board held when it was last saved or opened. */
  savedText: string;
  gesture: Gesture;
  /** Where the pointer is on the board, in board coordinates. */
  pointer: Point;
  currentTemplate: Template | null;
  currentSection: TemplateSection | null;
  currentReading: OpenReading | null;
  lastResult: LastResult | null;
  /** What's typed into the exam's questions (filled at start-up). */
  examTyped: Map<string, string>;
  /** Loaded once, the first time the library opens. */
  shelves: Promise<Shelf[]> | null;
  lessonOpen: boolean;
  /** What the drawer currently shows, so it is only rebuilt when that changes. */
  drawerShowing: string;
  /** The client whose "How many users?" picker is open. */
  usersPickerFor: string | null;
  /** The component whose copies are being chosen, while that picker is open. */
  copiesPickerFor: string | null;
  /**
   * What the drawer explains about the selected component, when asked: what
   * it is (Info, or a double-click) or how to unclog it (Fix).
   */
  drawerRequest: { nodeId: string; view: 'info' | 'fix' } | null;
  /** The Nutshell row a board was opened from, to land back on it. */
  nutshellReturnRow: HTMLElement | null;
  /**
   * Whose account page is showing, so it's redrawn when that changes: when
   * the server answers who's signed in, or a session ends. Not mid sign-in,
   * though: the page shows the outcome itself (a recovery code must stay).
   */
  accountShownFor: string | null | undefined;
  accountBusy: boolean;
  /** Signing out reloads the app: nothing of the last person stays on screen. */
  signingOut: boolean;
} = {
  owner: { type: 'lesson' },
  savedText: '',
  gesture: { type: 'idle' },
  pointer: { x: 0, y: 0 },
  currentTemplate: null,
  currentSection: null,
  currentReading: null,
  lastResult: null,
  examTyped: new Map(),
  shelves: null,
  lessonOpen: true,
  drawerShowing: '',
  usersPickerFor: null,
  copiesPickerFor: null,
  drawerRequest: null,
  nutshellReturnRow: null,
  accountShownFor: undefined,
  accountBusy: false,
  signingOut: false,
};
