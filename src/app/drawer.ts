/**
 * The drawer beside the board: a lesson, a question or reading, or what the
 * selected component is and how to unclog it (Info and Fix).
 */
import { readItem, writeItem } from '../ui/userStore.ts';
import { design, scene, session, undoHistory } from './state.ts';
import { setText } from '../ui/dom.ts';
import { findKind } from '../content/components.ts';
import { renderComponentInfo } from '../ui/componentInfo.ts';
import { readingsAbout } from '../content/library.ts';
import { libraryItems, setLibraryOpen, setMapOpen } from './pages.ts';
import {
  answerControl,
  doneControl,
  isBoss,
  lockedUntil,
  openReading,
  putAnswerOnBoard,
} from './questions.ts';
import { examNow, startExam } from './exam.ts';
import { renderLinkCard, renderReading } from '../ui/reading.ts';
import { examQuestions, examReport, startExamControl } from '../ui/exam.ts';
import { renderLesson } from '../ui/lesson.ts';
import { isPhoneLayout } from './layout.ts';
import {
  BUSY_AT,
  DATABASES,
  readsGoElsewhere,
  usersOf,
} from '../simulation/load.ts';
import { copiesOf } from '../model/design.ts';
import { SECTIONS } from '../content/templateLibrary.ts';
import { renderClientFix, renderComponentFix } from '../ui/fixCard.ts';
import { fixesFor } from '../simulation/fixes.ts';
import { fitToDesign } from './view.ts';

export const drawer = document.querySelector<HTMLElement>('#drawer')!;
const drawerContent = document.querySelector<HTMLElement>('#drawer-content')!;
const drawerCloseButton = document.querySelector<HTMLElement>('#drawer-close')!;
const lessonOpenButton = document.querySelector<HTMLElement>('#lesson-open')!;

const WIDE_KEY = 'pref:question-wide';
const questionWide = () => readItem<boolean>(WIDE_KEY) === true;

/** A question sits beside the board, or covers it to be read full screen. */
function layoutToggle(): HTMLElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary-button reading-layout';
  const show = () => {
    const wide = questionWide();
    button.textContent = wide ? 'Side by side' : 'Full screen';
    button.ariaPressed = String(wide);
    drawer.classList.toggle('drawer-wide', wide);
  };
  button.addEventListener('click', () => {
    writeItem(WIDE_KEY, questionWide() ? null : true);
    show();
  });
  show();
  return button;
}

/**
 * The drawer explains the selected component; with nothing selected it
 * shows the template's lesson, unless the lesson was closed.
 */
export function syncDrawer(): void {
  const node = nodeToExplain();
  const hasLesson =
    session.currentReading !== null || session.currentTemplate !== null;
  const showLesson = !node && hasLesson && session.lessonOpen;
  const lessonId = session.currentReading
    ? `read:${session.currentReading.type === 'reading' ? session.currentReading.reading.id : session.currentReading.card.id}`
    : `lesson:${session.currentTemplate?.id}`;
  const showing = node
    ? `${session.drawerRequest!.view}:${node.id}:${node.label ?? ''}:${fixState(node.id)}`
    : showLesson
      ? lessonId
      : '';

  lessonOpenButton.hidden =
    !hasLesson || session.lessonOpen || scene.selection?.type === 'node';
  setText(
    lessonOpenButton,
    session.currentReading ? 'Back to the reading' : 'Learn why',
  );
  if (showing === session.drawerShowing) return;
  session.drawerShowing = showing;
  drawer.hidden = showing === '';
  // On a phone a reading takes the whole screen; Board switches back.
  drawer.classList.toggle(
    'drawer-reading',
    showLesson && !!session.currentReading,
  );
  drawer.classList.toggle(
    'drawer-wide',
    showLesson && !!session.currentReading && questionWide(),
  );

  const backToBoard = () => setLessonOpen(false);
  if (node && session.drawerRequest!.view === 'fix') {
    renderFix(node.id);
  } else if (node) {
    const kind = findKind(node.kind);
    renderComponentInfo(
      drawerContent,
      kind,
      node.label,
      readingsAbout(kind, libraryItems()).map((item) => ({
        title: item.title,
        open: () => void openReading(item),
      })),
    );
  } else if (showLesson && session.currentReading?.type === 'reading') {
    const { reading, url, check, key, attempts } = session.currentReading;
    const exam = examNow();
    if (exam?.readingId === reading.id && key) {
      renderReading(drawerContent, reading, url, backToBoard, {
        extras: [examQuestions(key, session.examTyped)],
        exam: true,
        actions: [layoutToggle()],
      });
    } else {
      const showMe = ([id]: string[]) => showNode(id);
      const result =
        session.lastResult?.readingId === reading.id
          ? session.lastResult
          : null;
      const answer = key ? { source: reading.source, key } : null;
      renderReading(drawerContent, reading, url, backToBoard, {
        actions: [layoutToggle()],
        answerBoard: answer ? answerControl(answer) : undefined,
        // Revealing the whole answer fills an empty board with it.
        onAllRevealed: () => {
          if (answer && design.nodes.length === 0) putAnswerOnBoard(answer);
        },
        lead: result
          ? examReport(
              result.attempt,
              result.results,
              result.clearedBoss,
              showMe,
            )
          : undefined,
        extras: [
          ...(check ? [check] : []),
          ...(key && !exam
            ? [
                startExamControl(
                  isBoss(reading.id),
                  (m) => startExam(m),
                  lockedUntil(reading.id),
                ),
              ]
            : []),
          attempts,
          doneControl({ reading: reading.id }),
        ],
      });
    }
  } else if (showLesson && session.currentReading?.type === 'card') {
    const { card, source, check, answer } = session.currentReading;
    renderLinkCard(
      drawerContent,
      card,
      source,
      backToBoard,
      [check, ...(answer ? [answerControl(answer)] : [])],
      [layoutToggle()],
    );
  } else if (showLesson) {
    renderLesson(
      drawerContent,
      session.currentTemplate!,
      session.currentSection!,
      [doneControl({ board: session.currentTemplate!.id })],
    );
  }
  drawerContent.scrollTop = 0;
  drawer.scrollTop = 0;
}

/** Picks a component and opens its wheel; on a phone, shows the board. */
export function showNode(id: string): void {
  // A result can point at something deleted since.
  if (!design.hasNode(id)) return;
  scene.selection = { type: 'node', id };
  scene.openWheel = `node:${id}`;
  if (isPhoneLayout()) setLessonOpen(false);
}

export function showLessonFor(): void {
  setLibraryOpen(false);
  setMapOpen(false);
  scene.selection = null;
  session.drawerRequest = null;
  session.lessonOpen = true;
  session.drawerShowing = '';
  syncDrawer();
}

/**
 * The selected component, if its explanation was asked for. Selecting
 * alone doesn't open the drawer, so it never covers what you're arranging.
 */
function nodeToExplain() {
  const selection = scene.selection;
  if (
    selection?.type !== 'node' ||
    session.drawerRequest?.nodeId !== selection.id
  ) {
    return null;
  }
  return design.nodes.find((node) => node.id === selection.id) ?? null;
}

/**
 * What the Fix card's words depend on, so it is redrawn as soon as they
 * change: after adding a copy, or changing the number of users.
 */
function fixState(nodeId: string): string {
  if (session.drawerRequest?.view !== 'fix') return '';
  const node = design.getNode(nodeId);
  const load = scene.load?.nodes.get(nodeId);
  const weakest = scene.load?.weakestLink.get(nodeId);
  return [
    Math.round(load?.requests ?? 0),
    design.nodes.length,
    usersOf(node),
    scene.load?.health.get(nodeId),
    weakest,
  ].join(':');
}

function renderFix(nodeId: string): void {
  const node = design.getNode(nodeId);
  const actions = {
    addCopy: () => {
      undoHistory.record(design);
      // Fed by a database, a separate copy would get every change too:
      // copies of the one part share them instead.
      const fedByData = design.cables.some(
        (cable) =>
          cable.to.nodeId === nodeId &&
          DATABASES.has(design.getNode(cable.from.nodeId).kind),
      );
      if (fedByData) design.setCopies(nodeId, copiesOf(node) + 1);
      else design.copyWithConnections(nodeId);
    },
    boardName: (id: string) => {
      for (const { itemName, templates } of SECTIONS) {
        const index = templates.findIndex((template) => template.id === id);
        if (index >= 0) {
          return `${itemName} ${index + 1}, ${templates[index].title}`;
        }
      }
      return null;
    },
    showMe: (id: string) => {
      scene.selection = { type: 'node', id };
      scene.openWheel = `node:${id}`;
      session.drawerRequest = { nodeId: id, view: 'fix' };
    },
  };
  if (node.kind === 'client') {
    const weakestId = scene.load?.weakestLink.get(nodeId);
    renderClientFix(
      drawerContent,
      node,
      scene.load?.health.get(nodeId),
      weakestId ? design.getNode(weakestId) : undefined,
      weakestId ? scene.load?.nodes.get(weakestId) : undefined,
      actions,
    );
  } else {
    renderComponentFix(
      drawerContent,
      node,
      scene.load?.nodes.get(nodeId),
      actions,
      fixesFor(node.kind, { readsElsewhere: readsGoElsewhere(design, nodeId) }),
    );
  }
}

/** Busy components, and clients whose users suffer, offer a Fix. */
export function needsFix(nodeId: string): boolean {
  const node = design.getNode(nodeId);
  if (node.kind === 'client') {
    const health = scene.load?.health.get(nodeId);
    return health !== undefined && health !== 'fast';
  }
  return (scene.load?.nodes.get(nodeId)?.ratio ?? 0) >= BUSY_AT;
}

/**
 * Info is asked for one selection only. Once anything else is selected the
 * request is forgotten, so clicking that component again later just selects
 * it instead of reopening the drawer.
 */
export function forgetInfoOnceDeselected(): void {
  const selection = scene.selection;
  const selectedNodeId = selection?.type === 'node' ? selection.id : null;
  if (session.drawerRequest?.nodeId !== selectedNodeId)
    session.drawerRequest = null;
  // A Fix card speaks about traffic, so it closes when traffic is hidden.
  if (session.drawerRequest?.view === 'fix' && !scene.load)
    session.drawerRequest = null;
}

/** Opens the drawer on a component's Info or Fix; the same again closes it. */
export function toggleDrawer(nodeId: string, view: 'info' | 'fix'): void {
  const isOpen =
    session.drawerRequest?.nodeId === nodeId &&
    session.drawerRequest.view === view;
  session.drawerRequest = isOpen ? null : { nodeId, view };
  syncDrawer();
}

export function setInfoOpen(nodeId: string | null): void {
  session.drawerRequest = nodeId ? { nodeId, view: 'info' } : null;
  syncDrawer();
}

drawerCloseButton.addEventListener('click', () => {
  // Closing a component's explanation falls back to the lesson; the
  // component stays selected, with Info ready to reopen it.
  if (nodeToExplain()) setInfoOpen(null);
  else setLessonOpen(false);
});

lessonOpenButton.addEventListener('click', () => setLessonOpen(true));

function setLessonOpen(open: boolean): void {
  session.lessonOpen = open;
  syncDrawer();
  fitToDesign();
}
