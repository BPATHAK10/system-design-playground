/**
 * Which board is open and whose it is (a question's, an exam's, a design,
 * the blank board or a lesson): autosave, switching boards safely, and the
 * address each board has.
 */
import {
  type BoardOwner,
  design,
  down,
  picked,
  scene,
  session,
  undoHistory,
} from './state.ts';
import { loadTemplate, type Template, toTemplate } from '../model/templates.ts';
import { SECTIONS } from '../content/templateLibrary.ts';
import {
  boardText,
  designKey,
  examBoardKey,
  freeName,
  newDesignId,
  questionBoardKey,
  type SavedBoard,
  type SavedDesign,
  SCRATCH_KEY,
} from '../model/myDesigns.ts';
import { readItem, writeItem } from '../ui/userStore.ts';
import { designNames, showDesigns } from './designs.ts';
import { examNow } from './exam.ts';
import { showToast } from './toast.ts';
import { setGroupMode, setSelectMode, sketch } from './pointer.ts';
import { syncDrawer } from './drawer.ts';
import { fitToDesign } from './view.ts';
import { closePages, setNutshellOpen } from './pages.ts';
import { formatAge } from '../simulation/format.ts';

export const templateSelect =
  document.querySelector<HTMLSelectElement>('#template-select')!;
export const blankBoardButton =
  document.querySelector<HTMLElement>('#blank-board')!;
// Physics steps run before showing a template, so cables appear settled.
const SETTLE_STEPS = 90;
// How often the board saves itself, when it has changed.
const AUTOSAVE_MS = 1500;

function ownerKey(): string | null {
  if (session.owner.type === 'question')
    return questionBoardKey(session.owner.id);
  if (session.owner.type === 'exam') return examBoardKey(session.owner.id);
  if (session.owner.type === 'design') return designKey(session.owner.id);
  if (session.owner.type === 'scratch') return SCRATCH_KEY;
  return null;
}

/** Saves the board for whoever it belongs to, if it changed. */
export function autosave(): void {
  const key = ownerKey();
  if (!key || session.signingOut) return;
  const board = toTemplate(design);
  const text = boardText(board);
  if (text === session.savedText) return;
  session.savedText = text;
  const savedAt = Date.now();
  if (session.owner.type === 'design') {
    const kept = readItem<SavedDesign>(key);
    // Deleted on another device while open here: what's on the board is
    // kept as a design of its own rather than lost.
    if (!kept) {
      const id = newDesignId();
      writeItem(designKey(id), {
        name: freeName('Recovered board', designNames()),
        savedAt,
        board,
      } satisfies SavedDesign);
      session.owner = { type: 'design', id };
      history.replaceState(null, '', boardHash());
    } else {
      writeItem(key, { ...kept, board, savedAt } satisfies SavedDesign);
    }
  } else {
    writeItem(key, { savedAt, board } satisfies SavedBoard);
  }
  showDesigns();
}
window.setInterval(autosave, AUTOSAVE_MS);

export const EXAM_ON =
  'Finish the exam first: submit it, or let the time run out.';

/**
 * Before the board is replaced: what's on it is saved where it belongs.
 * False during an exam, whose board stays: it's the answer being graded.
 */
export function leaveBoard(): boolean {
  autosave();
  if (session.owner.type !== 'exam' || !examNow()) return true;
  showToast(EXAM_ON, { error: true });
  return false;
}

/** After the board is replaced: it now belongs to `next`. */
export function takeBoard(next: BoardOwner): void {
  session.owner = next;
  session.savedText = boardText(toTemplate(design));
  // What was selected, picked or explained belonged to the board before.
  scene.selection = null;
  scene.openWheel = null;
  picked.clear();
  session.drawerRequest = null;
  session.usersPickerFor = null;
  session.copiesPickerFor = null;
  setGroupMode(false);
  setSelectMode(false);
  sketch.set(false);
  if (session.owner.type === 'design')
    templateSelect.value = `design:${session.owner.id}`;
  showDesigns();
}

/** Puts a saved board on the board; a damaged one leaves it empty. */
export function loadBoard(board: Template): void {
  try {
    loadTemplate(design, board);
  } catch {
    design.clear();
    showToast("That saved board couldn't be read.", { error: true });
  }
}

export function openDesign(id: string): void {
  const kept = readItem<SavedDesign>(designKey(id));
  if (!kept) return;
  if (!leaveBoard()) return;
  setGroupMode(false);
  // The design has content of its own: an Undo mustn't replace it with the
  // board before, which is saved where it belongs anyway.
  undoHistory.clear();
  session.currentReading = null;
  session.currentTemplate = null;
  session.currentSection = null;
  loadBoard(kept.board);
  takeBoard({ type: 'design', id });
  presentBoard(`#design:${id}`);
}

/** The blank board, as you left it. */
export function openScratch({ quiet = false } = {}): void {
  const saved = readItem<SavedBoard>(SCRATCH_KEY);
  // Its own content: an Undo mustn't bring the board before over it.
  undoHistory.clear();
  session.currentReading = null;
  session.currentTemplate = null;
  session.currentSection = null;
  templateSelect.value = '';
  if (saved) loadBoard(saved.board);
  else design.clear();
  takeBoard({ type: 'scratch' });
  presentBoard('#');
  if (saved && saved.board.nodes.length > 0 && !quiet) {
    showToast('Your board is back, as you left it.');
  }
}

export const isLessonBoard = (id: string) =>
  SECTIONS.some(({ templates }) => templates.some((t) => t.id === id));

export function fillTemplateSelect(): void {
  templateSelect.append(new Option('Blank board', ''));
  for (const { name, templates } of SECTIONS) {
    const group = document.createElement('optgroup');
    group.label = name;
    templates.forEach((template, index) => {
      group.append(new Option(`${index + 1}. ${template.title}`, template.id));
    });
    templateSelect.append(group);
  }
}

/**
 * Opens a template, or a blank board when `id` matches none. Only
 * clearing can be undone: undoing into an old board under a new template's
 * lesson would be confusing.
 */
export function openTemplate(id: string): void {
  // On a question, Blank board clears the question's own board: the
  // question stays, and so does where its work is saved.
  if (id === '' && session.owner.type === 'question') return clearBoard();
  if (!leaveBoard()) return;
  setGroupMode(false);
  session.currentSection =
    SECTIONS.find(({ templates }) =>
      templates.some((candidate) => candidate.id === id),
    ) ?? null;
  session.currentTemplate =
    session.currentSection?.templates.find((template) => template.id === id) ??
    null;
  templateSelect.value = session.currentTemplate?.id ?? '';
  scene.selection = null;
  // A lesson board brings its own lesson; the blank board has none.
  session.currentReading = null;
  if (session.currentTemplate) {
    undoHistory.clear();
    loadTemplate(design, session.currentTemplate);
  } else {
    if (design.nodes.length > 0) {
      undoHistory.record(design);
      showToast('Board cleared', { undo: true });
    }
    design.clear();
  }
  takeBoard(session.currentTemplate ? { type: 'lesson' } : { type: 'scratch' });
  presentBoard(session.currentTemplate ? `#${id}` : '#');
}

/** Empties the board where it is, one Undo away. */
function clearBoard(): void {
  if (
    design.nodes.length + design.groups.length + design.sketches.length ===
    0
  ) {
    return;
  }
  undoHistory.record(design);
  design.clear();
  scene.selection = null;
  showToast('Board cleared', { undo: true });
}

/** Lets the cables settle, then shows the board's lesson and fits it in view. */
export function presentBoard(hash: string): void {
  down.clear();
  for (let i = 0; i < SETTLE_STEPS; i++) design.step();
  syncDrawer();
  history.replaceState(null, '', hash);
  fitToDesign();
}

/**
 * An imported board replaces the current one, as one undoable step. False
 * when it can't (during an exam).
 */
export function showImportedBoard(board: Template): boolean {
  if (!leaveBoard()) return false;
  setNutshellOpen(false);
  setGroupMode(false);
  undoHistory.record(design);
  session.currentTemplate = null;
  session.currentSection = null;
  templateSelect.value = '';
  scene.selection = null;
  loadTemplate(design, board);
  takeBoard({ type: 'scratch' });
  // Saved at once: an import is a change, even before it's edited.
  session.savedText = '';
  autosave();
  presentBoard('#');
  return true;
}

templateSelect.addEventListener('change', () => {
  closePages();
  const value = templateSelect.value;
  if (value.startsWith('design:')) openDesign(value.slice('design:'.length));
  else openTemplate(value);
  templateSelect.blur();
});

/** The board's own address: its question, design or lesson. */
export function boardHash(): string {
  if (session.owner.type === 'question') return `#q:${session.owner.id}`;
  if (session.owner.type === 'design') return `#design:${session.owner.id}`;
  return session.currentTemplate ? `#${session.currentTemplate.id}` : '#';
}

/**
 * A question opens on its own board: the one you left it with, saved as you
 * went, or an empty one. An empty one can take the board you had with Undo.
 */
export function emptyBoardFor(questionId: string): void {
  if (session.owner.type === 'question' && session.owner.id === questionId)
    return;
  if (examNow() || !leaveBoard()) return;
  setGroupMode(false);
  session.currentTemplate = null;
  session.currentSection = null;
  templateSelect.value = '';
  down.clear();
  const saved = readItem<SavedBoard>(questionBoardKey(questionId));
  const savedWork = !!saved && saved.board.nodes.length > 0;
  const hadWork =
    design.nodes.length > 0 ||
    design.groups.length > 0 ||
    design.sketches.length > 0;
  // An empty board can take the one before with an Undo, to start from it;
  // a board with work of its own can't be replaced that way.
  if (savedWork) undoHistory.clear();
  else if (hadWork) undoHistory.record(design);
  if (saved) loadBoard(saved.board);
  else design.clear();
  takeBoard({ type: 'question', id: questionId });
  presentBoard(`#q:${questionId}`);
  if (savedWork) {
    showToast(
      `Your board for this question is back, from ${formatAge(Date.now() - saved.savedAt)}.`,
    );
  } else if (hadWork) {
    showToast('A clean board for this question', { undo: true });
  }
}

blankBoardButton.addEventListener('click', () => {
  closePages();
  openTemplate('');
});
/**
 * Another device changed the board on screen: shown here too, unless it was
 * changed here since the last save (then the newer change here wins).
 */
export function takeSyncedBoard(): void {
  const key = ownerKey();
  if (!key || boardText(toTemplate(design)) !== session.savedText) return;
  const kept = readItem<SavedBoard>(key);
  if (!kept || boardText(kept.board) === session.savedText) return;
  loadBoard(kept.board);
  session.savedText = boardText(toTemplate(design));
  // An Undo would bring back the board from before, over the other device's.
  undoHistory.clear();
}
