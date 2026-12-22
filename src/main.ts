import {
  fitCamera,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from './board/camera.ts';
import { renderComponentInfo } from './ui/componentInfo.ts';
import { renderClientFix, renderComponentFix } from './ui/fixCard.ts';
import { describeStatus } from './simulation/status.ts';
import { findKind } from './content/components.ts';
import {
  copiesOf,
  Design,
  GROUP_HANDLE_HEIGHT,
  NODE_HEIGHT,
  type PortRef,
} from './model/design.ts';
import { rectBetween, type Point } from './model/geometry.ts';
import { UndoHistory } from './model/history.ts';
import { tidyUp } from './model/layout.ts';
import { boardToPng } from './board/exportImage.ts';
import { setUpFiles } from './app/files.ts';
import { createFlowPanel } from './ui/flowPanel.ts';
import { createScorePanel } from './ui/scorePanel.ts';
import { createEstimatePanel } from './ui/estimatePanel.ts';
import { createAdvice } from './ui/advice.ts';
import { adviseConnection } from './simulation/connections.ts';
import { checkFlow } from './simulation/flowCheck.ts';
import { computeScore } from './simulation/score.ts';
import { createCableToolbar } from './ui/cableToolbar.ts';
import { createLabelEditor } from './ui/labelEditor.ts';
import {
  AVERAGE_DAY,
  BUSY_AT,
  computeLoad,
  SPIKE_TIMES,
  WORST_DAY,
  describeUsers,
  usersOf,
  USER_LEVELS,
  COPY_LEVELS,
  formatRequests,
  requestRoutes,
  requestsFrom,
  type Scenario,
} from './simulation/load.ts';
import { computeLatency } from './simulation/latency.ts';
import { dotsPerSecond, tripReport } from './simulation/requests.ts';
import {
  STEP_SECONDS,
  TrafficRun,
  travelSecondsFor,
  type TrafficWorld,
} from './board/traffic.ts';
import { polylineLength } from './board/flow.ts';
import { renderTrace, renderWaiting } from './ui/trafficTrace.ts';
import { renderLesson } from './ui/lesson.ts';
import { renderLibrary } from './ui/library.ts';
import {
  answerBoardSection,
  renderLinkCard,
  renderReading,
} from './ui/reading.ts';
import { buildAnswerBoard, usualWiring } from './simulation/answerBoard.ts';
import { checkSection } from './ui/checkPanel.ts';
import { renderMap, type MapTarget } from './ui/map.ts';
import {
  hideToast,
  onToastUndo,
  showToast,
  toastShowing,
} from './app/toast.ts';
import {
  attemptsSection,
  createExamBar,
  examQuestions,
  examReport,
  startExamControl,
  type ExamState,
} from './ui/exam.ts';
import { gradeAttempt, type Attempt } from './simulation/exam.ts';
import { ON_THE_BOARD, type RuleResult } from './simulation/answerKey.ts';
import {
  bossKey,
  CASE_STUDIES,
  levelKey,
  WORLDS,
  worldStates,
  type LevelRef,
} from './model/progress.ts';
import {
  itemsWithPrefix,
  readItem,
  startSyncing,
  syncState,
  watch,
  writeItem,
  changePassword,
  currentAccount,
  recoverAccount,
  signIn,
  signOut,
  signUp,
} from './ui/userStore.ts';
import type { AnswerKey } from './simulation/answerKey.ts';
import {
  keyUrl,
  LINK_SOURCES,
  loadLibrary,
  readingsAbout,
  type LinkCard,
  type LinkSource,
  type Reading,
  type Shelf,
  type ShelvedItem,
} from './content/library.ts';
import { renderNutshell } from './ui/nutshell.ts';
import { renderHelp, type HelpTry } from './ui/help.ts';
import { renderAccount } from './ui/account.ts';
import { DRAG_FORMAT, renderPalette } from './ui/palette.ts';
import {
  GROUP_CORNER_RADIUS,
  render,
  type CableDraft,
  type Scene,
} from './board/render.ts';
import { createWheelPlacement, layoutRadialMenu } from './ui/radialMenu.ts';
import { createRope, reverseRope, stepRope } from './model/rope.ts';
import settings from './content/settings.json' with { type: 'json' };
import { findSnapTarget, portAt } from './board/snap.ts';
import { SECTIONS, type TemplateSection } from './content/templateLibrary.ts';
import { loadTemplate, toTemplate, type Template } from './model/templates.ts';
import {
  boardText,
  designKey,
  examBoardKey,
  freeName,
  newDesignId,
  questionBoardKey,
  savedDesigns,
  SCRATCH_KEY,
  type SavedBoard,
  type SavedDesign,
} from './model/myDesigns.ts';
import { renderDesigns } from './ui/myDesigns.ts';
import { formatAge } from './simulation/format.ts';

type Gesture =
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

const canvas = document.querySelector<HTMLCanvasElement>('#board')!;
const ctx = canvas.getContext('2d')!;
const palette = document.querySelector<HTMLElement>('#palette')!;
const templateSelect =
  document.querySelector<HTMLSelectElement>('#template-select')!;
const drawer = document.querySelector<HTMLElement>('#drawer')!;
const drawerContent = document.querySelector<HTMLElement>('#drawer-content')!;
const drawerCloseButton = document.querySelector<HTMLElement>('#drawer-close')!;
const lessonOpenButton = document.querySelector<HTMLElement>('#lesson-open')!;
const flowToggle = document.querySelector<HTMLInputElement>('#flow-toggle')!;
const worstToggle = document.querySelector<HTMLInputElement>('#worst-toggle')!;
const legendWorst = document.querySelector<HTMLElement>('#legend-worst')!;
const spikeToggle = document.querySelector<HTMLInputElement>('#spike-toggle')!;
const legendSpike = document.querySelector<HTMLElement>('#legend-spike')!;
const downButton = document.querySelector<HTMLElement>(
  '#node-toolbar [data-action="down"]',
)!;
const labelInput = document.querySelector<HTMLInputElement>('#label-editor')!;
const menuToggle = document.querySelector<HTMLElement>('#menu-toggle')!;
const menuBackdrop = document.querySelector<HTMLElement>('#menu-backdrop')!;
const advice = createAdvice(document.querySelector<HTMLElement>('#advice')!);
const blankBoardButton = document.querySelector<HTMLElement>('#blank-board')!;
const tidyUpButton = document.querySelector<HTMLElement>('#tidy-up')!;
const addGroupButton = document.querySelector<HTMLElement>('#add-group')!;
const selectBoxButton = document.querySelector<HTMLElement>('#select-box')!;
const sketchButton = document.querySelector<HTMLElement>('#sketch')!;
const myDesigns = document.querySelector<HTMLDetailsElement>('#my-designs')!;
const saveDesignForm = document.querySelector<HTMLFormElement>('#save-design')!;
const designNameInput =
  document.querySelector<HTMLInputElement>('#design-name')!;
const saveDesignButton = document.querySelector<HTMLElement>(
  '#save-design-button',
)!;
const designStatus = document.querySelector<HTMLElement>('#design-status')!;
const designList = document.querySelector<HTMLElement>('#design-list')!;
const sketchBar = document.querySelector<HTMLElement>('#sketch-bar')!;
const pickedBar = document.querySelector<HTMLElement>('#picked-bar')!;
const pickedCount = document.querySelector<HTMLElement>('#picked-count')!;
const backToNutshellButton =
  document.querySelector<HTMLElement>('#back-to-nutshell')!;
const shortcuts = document.querySelector<HTMLDetailsElement>('#shortcuts')!;
const trafficPanel = document.querySelector<HTMLElement>('#traffic-panel')!;
const trafficPlay = document.querySelector<HTMLElement>('#traffic-play')!;
const trafficStep = document.querySelector<HTMLElement>('#traffic-step')!;
const trafficSpeed =
  document.querySelector<HTMLSelectElement>('#traffic-speed')!;
const trafficFollow = document.querySelector<HTMLElement>('#traffic-follow')!;
const trafficScale = document.querySelector<HTMLElement>('#traffic-scale')!;
const trafficTrace = document.querySelector<HTMLElement>('#traffic-trace')!;
const nodeToolbar = document.querySelector<HTMLElement>('#node-toolbar')!;
const groupToolbar = document.querySelector<HTMLElement>('#group-toolbar')!;
layoutRadialMenu(nodeToolbar);
layoutRadialMenu(groupToolbar);
const placeGroupWheel = createWheelPlacement(groupToolbar.children.length);
const resizeButton = groupToolbar.querySelector<HTMLElement>(
  '[data-action="resize"]',
)!;
const placeNodeWheel = createWheelPlacement(nodeToolbar.children.length);
const usersButton = nodeToolbar.querySelector<HTMLElement>(
  '[data-action="users"]',
)!;
const usersPicker = document.querySelector<HTMLElement>('#users-picker')!;
const statusChip = document.querySelector<HTMLElement>('#status-chip')!;
const statusLabel = document.querySelector<HTMLElement>('#status-label')!;
const statusMeasure = document.querySelector<HTMLElement>('#status-measure')!;
const statusFigures = document.querySelector<HTMLElement>('#status-figures')!;
const statusDetail = document.querySelector<HTMLElement>('#status-detail')!;
const usersOptions = document.querySelector<HTMLElement>('#users-options')!;
const copiesPicker = document.querySelector<HTMLElement>('#copies-picker')!;
const copiesOptions = document.querySelector<HTMLElement>('#copies-options')!;
const copiesButton = nodeToolbar.querySelector<HTMLElement>(
  '[data-action="copies"]',
)!;
const fixButton = nodeToolbar.querySelector<HTMLElement>(
  '[data-action="fix"]',
)!;
const nodeInfoButton = nodeToolbar.querySelector<HTMLElement>(
  '[data-action="info"]',
)!;
const nutshell = document.querySelector<HTMLElement>('#nutshell')!;
const nutshellOpenButton =
  document.querySelector<HTMLElement>('#nutshell-open')!;
const nutshellCloseButton =
  document.querySelector<HTMLElement>('#nutshell-close')!;
const map = document.querySelector<HTMLElement>('#map')!;
const mapContent = document.querySelector<HTMLElement>('#map-content')!;
const mapOpenButton = document.querySelector<HTMLElement>('#map-open')!;
const mapCloseButton = document.querySelector<HTMLElement>('#map-close')!;
const library = document.querySelector<HTMLElement>('#library')!;
const libraryContent = document.querySelector<HTMLElement>('#library-content')!;
const libraryOpenButton = document.querySelector<HTMLElement>('#library-open')!;
const libraryCloseButton =
  document.querySelector<HTMLElement>('#library-close')!;
const reader = document.querySelector<HTMLElement>('#reader')!;
const help = document.querySelector<HTMLElement>('#help')!;
const accountPage = document.querySelector<HTMLElement>('#account')!;
const accountContent = document.querySelector<HTMLElement>('#account-content')!;
const accountOpenButton = document.querySelector<HTMLElement>('#account-open')!;
const helpContent = document.querySelector<HTMLElement>('#help-content')!;
const readerContent = document.querySelector<HTMLElement>('#reader-content')!;
const readerCloseButton = document.querySelector<HTMLElement>('#reader-close')!;
const dataStatus = document.querySelector<HTMLElement>('#data-status')!;
const cableToolbarElement =
  document.querySelector<HTMLElement>('#cable-toolbar')!;

// Space the drawer covers on the right of the board when open.
const DRAWER_SPACE = 472;
// Gap between the drawer and the bottom of the board on phones.
const DRAWER_GAP = 8;
// Physics steps run before showing a template, so cables appear settled.
const SETTLE_STEPS = 90;
// Each paste lands this far down and right of the last copy.
const PASTE_OFFSET = 40;
// A tap, rather than a drag, places a group this big.
const DEFAULT_GROUP_SIZE = { width: 420, height: 280 };
// Drags smaller than this count as a tap when drawing a group.
const MIN_GROUP_SIZE = 60;
// Room between the status chip and the wheel above it: the widest fans
// reach about this far below their centre.
const WHEEL_ABOVE_STATUS = 30;
// Each tap on a zoom button zooms this much.
const ZOOM_STEP = 1.25;
// How long a message stays; errors stay longer, so they can be read.
// Holding still on a cable this long (touch screens) opens its label field.
const LONG_PRESS_MS = 500;
// Pointer travel (screen pixels) that turns a press into a drag.
const DRAG_SLOP = 6;
// How often the board saves itself, when it has changed.
const AUTOSAVE_MS = 1500;
// Touches this soon after the Pencil lifts are taken for a resting palm.
const PALM_MS = 500;
// A finger is wider than a mouse pointer or a Pencil tip.
const TOUCH_PORT_REACH = 24;
const SKETCH_COLORS = ['#e0e0e0', '#ffb454', '#ff7a90', '#8fe3ff'];
const SKETCH_WIDTH = 3;

const design = new Design();
const undoHistory = new UndoHistory();
// Components taken down to see what happens: a what-if, not part of the board.
const down = new Set<string>();
const scene: Scene = {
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
// Requests as dots, while traffic is shown. Still, for those who ask for
// less motion, until they press play.
const traffic = new TrafficRun();
traffic.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastFrame = 0;
// What the follow panel shows, so it's only redrawn when that changes.
let traceShowing = '';
// Components picked together with a box, or Shift, Cmd or Ctrl-click.
const picked = scene.picked as Set<string>;
// Select mode: a drag on empty board draws a box (touch screens have no Shift).
let selectMode = false;
// Sketch mode: the Pencil (or mouse, or a finger on a screen with no Pencil)
// draws freehand over the board; the eraser rubs strokes out.
let sketchMode = false;
let erasing = false;
let sketchColor = SKETCH_COLORS[0];
// Once a Pencil has touched the board, fingers only pan, pinch and tap, as
// with iPadOS's "Only draw with Apple Pencil". Touches while the Pencil is
// down, or just after, are a resting palm, and are ignored.
let penSeen = false;
let penDown = false;
let penLiftedAt = -Infinity;
const ignoredPointers = new Set<number>();

/**
 * Whose board is on screen, so it can save itself as you work: a question's,
 * an exam's, one of your designs, or the blank board's. Lesson boards reset
 * when reopened, so they aren't saved unless you name them.
 */
type BoardOwner =
  | { type: 'question'; id: string }
  | { type: 'exam'; id: string }
  | { type: 'design'; id: string }
  | { type: 'scratch' }
  | { type: 'lesson' };
let owner: BoardOwner = { type: 'scratch' };
// What the board held when it was last saved or opened.
let savedText = '';
let gesture: Gesture = { type: 'idle' };
// Every pointer pressed on the board, by id, in client pixels, so a
// second finger turns the press into a pinch.
const activePointers = new Map<number, Point>();
let pointer: Point = { x: 0, y: 0 };
let currentTemplate: Template | null = null;
let currentSection: TemplateSection | null = null;
// A reading or linked question open in the drawer, in place of a lesson.
let currentReading:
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
    }
  | null = null;
// The last graded attempt, shown at the top of its question until another.
let lastResult: {
  readingId: string;
  attempt: Attempt;
  results: RuleResult[];
  clearedBoss: boolean;
} | null = null;
// What's typed into the exam's questions.
let examTyped = new Map<string, string>();
// Loaded once, the first time the library opens.
let shelves: Promise<Shelf[]> | null = null;
let lessonOpen = true;
// What the drawer currently shows, so it is only rebuilt when that changes.
let drawerShowing = '';
let copied: {
  kind: string;
  label?: string;
  users?: number;
  copies?: number;
  x: number;
  y: number;
} | null = null;
let longPress: { timer: number; start: Point } | null = null;
// The client whose "How many users?" picker is open.
let usersPickerFor: string | null = null;
// The component whose copies are being chosen, while that picker is open.
let copiesPickerFor: string | null = null;
// While on, pressing the board draws a new group instead.
let groupMode = false;
// Where the pointer last pressed on the board (world units), so a wheel
// opens clear of it. Presses elsewhere, like the sidebar, don't count.
let lastPress: Point | null = null;
// What the drawer explains about the selected component, when asked:
// what it is (Info, or a double-click) or how to unclog it (Fix).
let drawerRequest: { nodeId: string; view: 'info' | 'fix' } | null = null;
// The Nutshell row a board was opened from, to land back on it.
let nutshellReturnRow: HTMLElement | null = null;

const labelEditor = createLabelEditor({
  input: labelInput,
  toScreen: (world) => worldToScreen(scene.camera, world),
});

function editCableLabel(cableId: string): void {
  const findCable = () => design.cables.find((cable) => cable.id === cableId);
  labelEditor.open({
    text: findCable()?.label ?? '',
    placeholder: 'Label this cable',
    position: () => {
      const points = findCable()?.rope.points;
      return points ? points[Math.floor(points.length / 2)] : null;
    },
    save: (label) => {
      const cable = findCable();
      if (!cable || (cable.label ?? '') === label.trim()) return;
      undoHistory.record(design);
      design.setCableLabel(cableId, label);
    },
  });
}

/** Opens the name field over a group's title, where its name is drawn. */
function editGroupName(groupIndex: number): void {
  labelEditor.open({
    text: design.groups[groupIndex].label,
    placeholder: 'Name this group',
    position: () => {
      const group = design.groups[groupIndex];
      // The field is centred, so half its width (100) lines it up left.
      return group
        ? { x: group.x + 114, y: group.y + GROUP_HANDLE_HEIGHT / 2 }
        : null;
    },
    save: (name) => {
      const group = design.groups[groupIndex];
      const trimmed = name.trim();
      // A group always keeps a name, so its title strip can be grabbed.
      if (!group || !trimmed || trimmed === group.label) return;
      undoHistory.record(design);
      design.renameGroup(groupIndex, trimmed);
    },
  });
}

/** In group mode the next press on the board draws a group. */
function setGroupMode(on: boolean): void {
  groupMode = on;
  addGroupButton.ariaPressed = String(on);
  if (on) setSelectMode(false);
  if (!on) scene.groupDraft = null;
}
addGroupButton.addEventListener('click', () => setGroupMode(!groupMode));

function setSelectMode(on: boolean): void {
  selectMode = on;
  selectBoxButton.ariaPressed = String(on);
  if (on) setGroupMode(false);
}
selectBoxButton.addEventListener('click', () => setSelectMode(!selectMode));

function setSketchMode(on: boolean): void {
  sketchMode = on;
  sketchButton.ariaPressed = String(on);
  sketchBar.hidden = !on;
  if (on) {
    setGroupMode(false);
    setSelectMode(false);
    scene.selection = null;
    picked.clear();
  }
  showSketchTools();
}
sketchButton.addEventListener('click', () => setSketchMode(!sketchMode));

// Phones only: Select and Sketch sit in a … menu, closed once one is picked.
const boardActions = document.querySelector<HTMLElement>('.board-actions')!;
const moreToggle = document.querySelector<HTMLElement>('#more-toggle')!;
function setMoreOpen(open: boolean): void {
  boardActions.classList.toggle('more-open', open);
  moreToggle.ariaExpanded = String(open);
}
moreToggle.addEventListener('click', () =>
  setMoreOpen(!boardActions.classList.contains('more-open')),
);
document
  .querySelector('#more-actions')!
  .addEventListener('click', () => setMoreOpen(false));
document.addEventListener('pointerdown', (event) => {
  if (!boardActions.contains(event.target as Node)) setMoreOpen(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setMoreOpen(false);
});

function showSketchTools(): void {
  for (const button of sketchBar.querySelectorAll<HTMLElement>(
    '[data-color]',
  )) {
    button.ariaPressed = String(
      !erasing && button.dataset.color === sketchColor,
    );
  }
  sketchBar
    .querySelector<HTMLElement>('[data-action="erase"]')!
    .setAttribute('aria-pressed', String(erasing));
}
sketchBar.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLElement>('button');
  if (!button) return;
  if (button.dataset.color) {
    sketchColor = button.dataset.color;
    erasing = false;
  }
  if (button.dataset.action === 'erase') erasing = !erasing;
  if (button.dataset.action === 'clear' && design.sketches.length > 0) {
    undoHistory.record(design);
    design.sketches = [];
    showToast('Sketch cleared', { undo: true });
  }
  if (button.dataset.action === 'done') setSketchMode(false);
  showSketchTools();
});
for (const color of SKETCH_COLORS) {
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'sketch-swatch';
  swatch.dataset.color = color;
  swatch.style.setProperty('--swatch', color);
  swatch.ariaLabel = `Draw in ${color}`;
  sketchBar.insertBefore(
    swatch,
    sketchBar.querySelector('[data-action="erase"]'),
  );
}

/** A Pencil's pressure; a mouse or finger draws at half pressure. */
function pressureOf(event: PointerEvent): number {
  const pressure = event.pointerType === 'pen' ? event.pressure : 0.5;
  return Math.round(Math.min(1, Math.max(0.05, pressure)) * 100) / 100;
}

const rounded = (point: Point): [number, number] => [
  Math.round(point.x * 10) / 10,
  Math.round(point.y * 10) / 10,
];

/** Adds a point to the line being drawn, skipping ones too close to tell. */
function addSketchPoint(point: Point, pressure: number): void {
  const stroke = design.sketches.at(-1);
  if (!stroke) return;
  const { points } = stroke;
  const [x, y] = [points.at(-3)!, points.at(-2)!];
  if (Math.hypot(point.x - x, point.y - y) < 1.5 / scene.camera.scale) return;
  points.push(...rounded(point), pressure);
}

/** Rubs out every stroke under the eraser: one Undo for the whole rub. */
function eraseAt(point: Point): void {
  if (gesture.type !== 'erasing') return;
  const near = design.strokesNear(point, 10 / scene.camera.scale);
  if (near.length === 0) return;
  if (!gesture.recorded) undoHistory.record(design);
  gesture.recorded = true;
  design.removeStrokes(near);
}

/** One picked component is simply the selection; several have no wheel. */
function settlePicked(): void {
  if (picked.size === 1) {
    const [id] = picked;
    picked.clear();
    scene.selection = { type: 'node', id };
  } else if (picked.size > 1) {
    scene.selection = null;
  }
}

function finishBox(start: Point, end: Point, adding: boolean): void {
  scene.marquee = null;
  setSelectMode(false);
  if (!adding) picked.clear();
  if (adding && scene.selection?.type === 'node') {
    picked.add(scene.selection.id);
  }
  scene.selection = null;
  for (const node of design.nodesIn(rectBetween(start, end))) {
    picked.add(node.id);
  }
  settlePicked();
}

/** "3 selected", with Delete, while several components are picked. */
function syncPickedBar(): void {
  for (const id of picked) {
    if (!design.nodes.some((node) => node.id === id)) picked.delete(id);
  }
  pickedBar.hidden = picked.size < 2;
  setText(pickedCount, `${picked.size} selected`);
}
pickedBar.addEventListener('click', (event) => {
  const action = (event.target as Element).closest('button')?.dataset.action;
  if (action === 'delete') deleteSelection();
  if (action === 'clear') picked.clear();
});

tidyUpButton.addEventListener('click', () => {
  if (design.nodes.length === 0) return;
  undoHistory.record(design);
  tidyUp(design);
  fitToDesign();
  showToast('Tidied up', { undo: true });
});

function finishGroup(start: Point, end: Point): void {
  let area = rectBetween(start, end);
  if (area.width < MIN_GROUP_SIZE || area.height < MIN_GROUP_SIZE) {
    const { width, height } = DEFAULT_GROUP_SIZE;
    area = { x: start.x - width / 2, y: start.y - height / 2, width, height };
  }
  undoHistory.record(design);
  const index = design.addGroup({ label: 'Group', ...area });
  setGroupMode(false);
  editGroupName(index);
}

const cableToolbar = createCableToolbar({
  element: cableToolbarElement,
  design,
  toScreen: (world) => worldToScreen(scene.camera, world),
  actions: {
    setOneWay: (cableId, oneWay) => {
      if (Boolean(design.getCable(cableId).oneWay) === oneWay) return;
      undoHistory.record(design);
      design.setCableOneWay(cableId, oneWay);
    },
    flip: (cableId) => {
      undoHistory.record(design);
      design.flipCable(cableId);
    },
    label: (cableId) => editCableLabel(cableId),
    remove: () => deleteSelection(),
  },
});

renderPalette(palette, (kindId) => {
  setNutshellOpen(false);
  addAtViewCenter(kindId);
});
fillTemplateSelect();
renderNutshell(document.querySelector('#nutshell-content')!, (id, row) => {
  nutshellReturnRow = row;
  // A real history step, so the browser's Back button returns here too.
  history.pushState(null, '', `#${id}`);
  setNutshellOpen(false);
  openTemplate(id);
});

backToNutshellButton.addEventListener('click', () => history.back());

document
  .querySelector('#shortcuts-close')!
  .addEventListener('click', () => (shortcuts.open = false));

// Phones have no scroll wheel, so zooming gets buttons there.
document.querySelector('.zoom-controls')!.addEventListener('click', (event) => {
  const zoom = (event.target as HTMLElement).closest<HTMLElement>('[data-zoom]')
    ?.dataset.zoom;
  if (zoom === 'fit') return fitToDesign();
  if (!zoom) return;
  const { width, height } = visibleBoardSize();
  const factor = zoom === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP;
  const center = { x: width / 2, y: height / 2 };
  scene.camera = zoomAt(scene.camera, center, factor);
});

window.addEventListener('popstate', () => {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === 'nutshell') {
    setNutshellOpen(true);
    nutshellReturnRow?.scrollIntoView({ block: 'center' });
    nutshellReturnRow?.focus({ preventScroll: true });
    nutshellReturnRow = null;
    return;
  }
  setNutshellOpen(false);
  if (examNow() && ['map', 'library'].includes(hash)) return;
  if (hash === 'map') return setMapOpen(true);
  if (hash === 'library') return setLibraryOpen(true);
  if (hash === 'help') return setHelpOpen(true);
  if (hash === 'account') return setAccountOpen(true);
  // Questions and designs keep their own boards.
  if (hash.startsWith('design:')) {
    const id = hash.slice('design:'.length);
    if (!(owner.type === 'design' && owner.id === id)) openDesign(id);
    return;
  }
  if (hash.startsWith('q:')) {
    const id = hash.slice(2);
    if (!(owner.type === 'question' && owner.id === id)) {
      void openQuestionById(id);
    }
    return;
  }
  if (hash !== (currentTemplate?.id ?? '')) openTemplate(hash);
});

function ownerKey(): string | null {
  if (owner.type === 'question') return questionBoardKey(owner.id);
  if (owner.type === 'exam') return examBoardKey(owner.id);
  if (owner.type === 'design') return designKey(owner.id);
  if (owner.type === 'scratch') return SCRATCH_KEY;
  return null;
}

/** Saves the board for whoever it belongs to, if it changed. */
function autosave(): void {
  const key = ownerKey();
  if (!key || signingOut) return;
  const board = toTemplate(design);
  const text = boardText(board);
  if (text === savedText) return;
  savedText = text;
  const savedAt = Date.now();
  if (owner.type === 'design') {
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
      owner = { type: 'design', id };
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

const EXAM_ON = 'Finish the exam first: submit it, or let the time run out.';

/**
 * Before the board is replaced: what's on it is saved where it belongs.
 * False during an exam, whose board stays: it's the answer being graded.
 */
function leaveBoard(): boolean {
  autosave();
  if (owner.type !== 'exam' || !examNow()) return true;
  showToast(EXAM_ON, { error: true });
  return false;
}

/** After the board is replaced: it now belongs to `next`. */
function takeBoard(next: BoardOwner): void {
  owner = next;
  savedText = boardText(toTemplate(design));
  if (owner.type === 'design') templateSelect.value = `design:${owner.id}`;
  showDesigns();
}

/** Puts a saved board on the board; a damaged one leaves it empty. */
function loadBoard(board: Template): void {
  try {
    loadTemplate(design, board);
  } catch {
    design.clear();
    showToast("That saved board couldn't be read.", { error: true });
  }
}

const designsNow = () => savedDesigns(itemsWithPrefix<SavedDesign>('design:'));
const designNames = () => designsNow().map((d) => d.name);

/** Saves a board (this one unless told) as a new design; says its name. */
function keepAsDesign(name: string, board = toTemplate(design)): string {
  const named = freeName(name, designNames());
  writeItem(designKey(newDesignId()), {
    name: named,
    savedAt: Date.now(),
    board,
  } satisfies SavedDesign);
  showDesigns();
  return named;
}

/**
 * Saves the board under a name. A blank or lesson board then belongs to the
 * design and saves itself there; a question's board keeps saving to the
 * question, and the design is a copy.
 */
function saveDesign(name: string): void {
  if (owner.type === 'design') {
    renameDesign(owner.id, name);
    return;
  }
  const id = newDesignId();
  const named = freeName(
    name,
    designsNow().map((d) => d.name),
  );
  writeItem(designKey(id), {
    name: named,
    savedAt: Date.now(),
    board: toTemplate(design),
  } satisfies SavedDesign);
  const copy = owner.type === 'question' || owner.type === 'exam';
  if (!copy) {
    autosave();
    owner = { type: 'design', id };
    savedText = boardText(toTemplate(design));
    history.replaceState(null, '', `#design:${id}`);
  }
  showDesigns();
  showToast(copy ? `Saved a copy as “${named}”` : `Saved as “${named}”`);
}

function renameDesign(id: string, name: string): void {
  const kept = readItem<SavedDesign>(designKey(id));
  if (!kept || !name.trim() || name.trim() === kept.name) return;
  const others = designsNow()
    .filter((d) => d.id !== id)
    .map((d) => d.name);
  const named = freeName(name, others);
  writeItem(designKey(id), { ...kept, name: named });
  showDesigns();
  showToast(`Renamed to “${named}”`);
}

function openDesign(id: string): void {
  const kept = readItem<SavedDesign>(designKey(id));
  if (!kept) return;
  if (!leaveBoard()) return;
  setGroupMode(false);
  // The design has content of its own: an Undo mustn't replace it with the
  // board before, which is saved where it belongs anyway.
  undoHistory.clear();
  currentTemplate = null;
  currentSection = null;
  scene.selection = null;
  loadBoard(kept.board);
  takeBoard({ type: 'design', id });
  presentBoard(`#design:${id}`);
}

function deleteDesign(id: string): void {
  const key = designKey(id);
  const kept = readItem<SavedDesign>(key);
  if (!kept) return;
  const wasOpen = owner.type === 'design' && owner.id === id;
  // Not saved back into the design about to go.
  if (wasOpen) savedText = boardText(toTemplate(design));
  writeItem(key, null);
  // Its board leaves with it; the blank board comes back as you left it.
  if (wasOpen) openScratch({ quiet: true });
  showDesigns();
  showToast(`Deleted “${kept.name}”`, {
    onUndo: () => {
      writeItem(key, kept);
      showDesigns();
      if (wasOpen) openDesign(id);
    },
  });
}

/** Cmd/Ctrl+S: a design saves now; anything else opens My designs to name it. */
function saveShortcut(): void {
  if (owner.type === 'design') {
    autosave();
    showToast('Saved');
    return;
  }
  setMenuOpen(true);
  myDesigns.open = true;
  designNameInput.focus();
}

/** The My designs panel and the designs in Start from, as they are now. */
function showDesigns(): void {
  const designs = designsNow();
  const openId = owner.type === 'design' ? owner.id : null;
  renderDesigns(designList, designs, {
    openId,
    now: Date.now(),
    onOpen: (id) => {
      setNutshellOpen(false);
      openDesign(id);
    },
    onDelete: deleteDesign,
  });
  const open = designs.find((d) => d.id === openId);
  if (document.activeElement !== designNameInput) {
    designNameInput.value = open?.name ?? '';
  }
  setText(saveDesignButton, open ? 'Rename' : 'Save');
  setText(
    designStatus,
    open
      ? `Saves itself as you work, last ${formatAge(Date.now() - open.savedAt)}.`
      : owner.type === 'question'
        ? "This question's board saves itself. Save a copy to keep this version."
        : owner.type === 'exam'
          ? 'Your exam board saves itself as you go.'
          : owner.type === 'lesson'
            ? 'A lesson board resets when reopened: name it to keep your changes.'
            : 'This board comes back after a reload. Name it to keep it.',
  );
  // Start from lists your designs above the lessons.
  let group = templateSelect.querySelector<HTMLOptGroupElement>(
    'optgroup[data-designs]',
  );
  if (designs.length === 0) {
    group?.remove();
  } else {
    if (!group) {
      group = document.createElement('optgroup');
      group.label = 'My designs';
      group.dataset.designs = '';
      // Straight after Blank board, the select's first child.
      templateSelect.insertBefore(
        group,
        templateSelect.firstElementChild?.nextSibling ?? null,
      );
    }
    group.replaceChildren(
      ...designs.map((d) => new Option(d.name, `design:${d.id}`)),
    );
  }
  if (openId) templateSelect.value = `design:${openId}`;
}

saveDesignForm.addEventListener('submit', (event) => {
  event.preventDefault();
  saveDesign(designNameInput.value);
  designNameInput.blur();
});

/** A question by its id, from the Library or a linked site's cards. */
async function openQuestionById(id: string): Promise<void> {
  shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  const item = (await shelves)
    .flatMap((shelf) => shelf.items)
    .find((candidate) => candidate.id === id);
  if (item) return openReading(item);
  for (const source of LINK_SOURCES) {
    const card = source.cards.find((candidate) => candidate.id === id);
    if (card) return openCard(card, source);
  }
}

/** The blank board, as you left it. */
function openScratch({ quiet = false } = {}): void {
  const saved = readItem<SavedBoard>(SCRATCH_KEY);
  currentTemplate = null;
  currentSection = null;
  templateSelect.value = '';
  if (saved) loadBoard(saved.board);
  else design.clear();
  takeBoard({ type: 'scratch' });
  presentBoard('#');
  if (saved && saved.board.nodes.length > 0 && !quiet) {
    showToast('Your board is back, as you left it.');
  }
}

const isLessonBoard = (id: string) =>
  SECTIONS.some(({ templates }) => templates.some((t) => t.id === id));

// The sidebar's width, kept on this device: drag its edge, or use the
// arrow keys on it; a double-click puts it back.
const SIDEBAR_WIDTH_KEY = 'sdp:sidebar-width';
const SIDEBAR_WIDTHS = { min: 220, max: 480, normal: 280 };
const sidebarResizer = document.querySelector<HTMLElement>('#sidebar-resizer')!;

function setSidebarWidth(width: number, remember = true): void {
  const { min, max } = SIDEBAR_WIDTHS;
  const clamped = Math.round(Math.min(max, Math.max(min, width)));
  document.documentElement.style.setProperty('--sidebar-width', `${clamped}px`);
  sidebarResizer.ariaValueNow = String(clamped);
  if (remember) localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped));
}
setSidebarWidth(
  Number(localStorage.getItem(SIDEBAR_WIDTH_KEY)) || SIDEBAR_WIDTHS.normal,
  false,
);
sidebarResizer.addEventListener('pointerdown', (event) => {
  sidebarResizer.setPointerCapture(event.pointerId);
  sidebarResizer.classList.add('resizing');
});
sidebarResizer.addEventListener('pointermove', (event) => {
  if (!sidebarResizer.hasPointerCapture(event.pointerId)) return;
  setSidebarWidth(event.clientX);
});
sidebarResizer.addEventListener('pointerup', () =>
  sidebarResizer.classList.remove('resizing'),
);
sidebarResizer.addEventListener('dblclick', () =>
  setSidebarWidth(SIDEBAR_WIDTHS.normal),
);
sidebarResizer.addEventListener('keydown', (event) => {
  const step =
    event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 : 0;
  if (!step) return;
  event.preventDefault();
  event.stopPropagation();
  setSidebarWidth(Number(sidebarResizer.ariaValueNow) + step);
});

function fillTemplateSelect(): void {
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
function openTemplate(id: string): void {
  if (!leaveBoard()) return;
  setGroupMode(false);
  currentSection =
    SECTIONS.find(({ templates }) =>
      templates.some((candidate) => candidate.id === id),
    ) ?? null;
  currentTemplate =
    currentSection?.templates.find((template) => template.id === id) ?? null;
  templateSelect.value = currentTemplate?.id ?? '';
  scene.selection = null;
  if (currentTemplate) {
    // A lesson board brings its own lesson; Blank board keeps a reading.
    currentReading = null;
    undoHistory.clear();
    loadTemplate(design, currentTemplate);
  } else {
    if (design.nodes.length > 0) {
      undoHistory.record(design);
      showToast('Board cleared', { undo: true });
    }
    design.clear();
  }
  takeBoard(currentTemplate ? { type: 'lesson' } : { type: 'scratch' });
  presentBoard(currentTemplate ? `#${id}` : '#');
}

/** Lets the cables settle, then shows the board's lesson and fits it in view. */
function presentBoard(hash: string): void {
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
function showImportedBoard(board: Template): boolean {
  if (!leaveBoard()) return false;
  setNutshellOpen(false);
  setGroupMode(false);
  undoHistory.record(design);
  currentTemplate = null;
  currentSection = null;
  templateSelect.value = '';
  scene.selection = null;
  loadTemplate(design, board);
  takeBoard({ type: 'scratch' });
  // Saved at once: an import is a change, even before it's edited.
  savedText = '';
  autosave();
  presentBoard('#');
  return true;
}

setUpFiles({
  design,
  boardName: () => currentTemplate?.id ?? 'my-board',
  png: () => boardToPng(design, scene.flow, scene.load, down),
  showImportedBoard,
  beforeImport: () => setMenuOpen(false),
});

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
function syncDrawer(): void {
  const node = nodeToExplain();
  const hasLesson = currentReading !== null || currentTemplate !== null;
  const showLesson = !node && hasLesson && lessonOpen;
  const lessonId = currentReading
    ? `read:${currentReading.type === 'reading' ? currentReading.reading.id : currentReading.card.id}`
    : `lesson:${currentTemplate?.id}`;
  const showing = node
    ? `${drawerRequest!.view}:${node.id}:${node.label ?? ''}:${fixState(node.id)}`
    : showLesson
      ? lessonId
      : '';

  lessonOpenButton.hidden =
    !hasLesson || lessonOpen || scene.selection?.type === 'node';
  setText(
    lessonOpenButton,
    currentReading ? 'Back to the reading' : 'Learn why',
  );
  if (showing === drawerShowing) return;
  drawerShowing = showing;
  drawer.hidden = showing === '';
  // On a phone a reading takes the whole screen; Board switches back.
  drawer.classList.toggle('drawer-reading', showLesson && !!currentReading);
  drawer.classList.toggle(
    'drawer-wide',
    showLesson && !!currentReading && questionWide(),
  );

  const backToBoard = () => setLessonOpen(false);
  if (node && drawerRequest!.view === 'fix') {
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
  } else if (showLesson && currentReading?.type === 'reading') {
    const { reading, url, check, key, attempts } = currentReading;
    const exam = examNow();
    if (exam?.readingId === reading.id && key) {
      renderReading(drawerContent, reading, url, backToBoard, {
        extras: [examQuestions(key, examTyped)],
        exam: true,
        actions: [layoutToggle()],
      });
    } else {
      const showMe = ([id]: string[]) => showNode(id);
      const result = lastResult?.readingId === reading.id ? lastResult : null;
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
  } else if (showLesson && currentReading?.type === 'card') {
    const { card, source, check, answer } = currentReading;
    renderLinkCard(
      drawerContent,
      card,
      source,
      backToBoard,
      [check, ...(answer ? [answerControl(answer)] : [])],
      [layoutToggle()],
    );
  } else if (showLesson) {
    renderLesson(drawerContent, currentTemplate!, currentSection!, [
      doneControl({ board: currentTemplate!.id }),
    ]);
  }
  drawerContent.scrollTop = 0;
  drawer.scrollTop = 0;
}

function fitToDesign(): void {
  const bounds = design.bounds();
  if (!bounds) {
    scene.camera = { x: 0, y: 0, scale: 1 };
    return;
  }
  scene.camera = fitCamera(bounds, visibleBoardSize(), 48);
}

templateSelect.addEventListener('change', () => {
  setNutshellOpen(false);
  const value = templateSelect.value;
  if (value.startsWith('design:')) openDesign(value.slice('design:'.length));
  else openTemplate(value);
  templateSelect.blur();
});

/** On phones the sidebar slides in over the board. */
function setMenuOpen(open: boolean): void {
  document.body.classList.toggle('menu-open', open);
  menuToggle.ariaExpanded = String(open);
}
menuToggle.addEventListener('click', () =>
  setMenuOpen(!document.body.classList.contains('menu-open')),
);
menuBackdrop.addEventListener('click', () => setMenuOpen(false));

/** The Nutshell page covers the board; its address is #nutshell. */
function setNutshellOpen(open: boolean): void {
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
function setHelpOpen(open: boolean): void {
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
function setAccountOpen(open: boolean): void {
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
// Whose page is showing, so it's redrawn when that changes: when the server
// answers who's signed in, or a session ends. Not mid sign-in, though: the
// page shows the outcome itself (a recovery code must stay until saved).
let accountShownFor: string | null | undefined;
let accountBusy = false;

function showAccountPage(): void {
  accountShownFor = currentAccount();
  renderAccount(accountContent, accountActions);
}

function whileBusy<A extends unknown[], R>(
  work: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args) => {
    accountBusy = true;
    try {
      return await work(...args);
    } finally {
      accountBusy = false;
      accountShownFor = currentAccount();
    }
  };
}

// Signing out reloads the app: nothing of the last person stays on screen.
let signingOut = false;
const accountActions = {
  account: currentAccount,
  signIn: whileBusy(signIn),
  signUp: whileBusy(signUp),
  recover: whileBusy(recoverAccount),
  changePassword,
  signOut: async () => {
    autosave();
    signingOut = true;
    try {
      await signOut();
    } catch (problem) {
      // Still signed in: keep saving the board.
      signingOut = false;
      throw problem;
    }
    location.replace(location.pathname);
  },
};
accountOpenButton.addEventListener('click', () => setAccountOpen(true));
document
  .querySelector('#account-close')!
  .addEventListener('click', () => setAccountOpen(false));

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

/** The board's own address: its question, design or lesson. */
function boardHash(): string {
  if (owner.type === 'question') return `#q:${owner.id}`;
  if (owner.type === 'design') return `#design:${owner.id}`;
  return currentTemplate ? `#${currentTemplate.id}` : '#';
}
nutshellOpenButton.addEventListener('click', () =>
  setNutshellOpen(nutshell.hidden),
);
nutshellCloseButton.addEventListener('click', () => setNutshellOpen(false));

async function fetchJson(url: string): Promise<unknown | null> {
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
function doneControl(ref: LevelRef): HTMLElement {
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
function setMapOpen(open: boolean): void {
  if (open) {
    setNutshellOpen(false);
    setLibraryOpen(false);
    setReaderOpen(false);
    setHelpOpen(false);
    setAccountOpen(false);
  }
  map.hidden = !open;
  mapOpenButton.ariaPressed = String(open);
  setMenuOpen(false);
  if (open) {
    map.scrollTop = 0;
    void showMap();
  }
}
mapOpenButton.addEventListener('click', () => setMapOpen(map.hidden));
mapCloseButton.addEventListener('click', () => setMapOpen(false));

async function showMap(): Promise<void> {
  shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  const items = new Map(
    (await shelves).flatMap((shelf) => shelf.items.map((i) => [i.id, i])),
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
function libraryItems(): ShelvedItem[] {
  if (loadedItems) return loadedItems;
  shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  void shelves.then((loaded) => {
    if (loadedItems) return;
    loadedItems = loaded.flatMap((shelf) => shelf.items);
    drawerShowing = '';
  });
  return [];
}

/** The library covers the board, like the Nutshell page. */
function setLibraryOpen(open: boolean, { keepPlace = false } = {}): void {
  if (open && !nutshell.hidden) setNutshellOpen(false);
  if (open && !map.hidden) setMapOpen(false);
  if (open) setReaderOpen(false);
  if (open) setHelpOpen(false);
  if (open) setAccountOpen(false);
  library.hidden = !open;
  libraryOpenButton.ariaPressed = String(open);
  setMenuOpen(false);
  if (!open) return;
  const place = keepPlace ? library.scrollTop : 0;
  shelves ??= loadLibrary(import.meta.env.BASE_URL, fetchJson);
  shelves.then((loaded) => {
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
type ReaderOrigin = 'library' | 'map' | null;
let readerOrigin: ReaderOrigin = null;

/** A reading (not a question) covers the board, full page. */
function setReaderOpen(open: boolean): void {
  reader.hidden = !open;
  if (open) {
    setMenuOpen(false);
    reader.scrollTop = 0;
  }
}

function closeReader(): void {
  setReaderOpen(false);
  if (readerOrigin === 'library') setLibraryOpen(true, { keepPlace: true });
  if (readerOrigin === 'map') setMapOpen(true);
  readerOrigin = null;
}
readerCloseButton.addEventListener('click', closeReader);

function showInReader(reading: Reading, url: string, from: ReaderOrigin) {
  readerOrigin = from;
  library.hidden = true;
  map.hidden = true;
  nutshell.hidden = true;
  renderReading(readerContent, reading, url, closeReader, {
    backLabel:
      from === 'library' ? '← Library' : from === 'map' ? '← Map' : '← Board',
    extras: [doneControl({ reading: reading.id })],
  });
  setReaderOpen(true);
}

/**
 * Opens a reading full page. A question opens in the drawer instead,
 * beside an empty board to answer it on.
 */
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

async function openReading(
  item: { url: string; title: string; kind?: Reading['kind'] },
  from: ReaderOrigin = null,
) {
  const ticket = ++opening;
  // Only questions have answer keys.
  const [reading, key] = await Promise.all([
    fetchJson(item.url) as Promise<Reading | null>,
    (item.kind === 'reading'
      ? null
      : fetchJson(keyUrl(item.url))) as Promise<AnswerKey | null>,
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
  currentReading = {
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

const isBoss = (readingId: string) =>
  WORLDS.some((world) => world.bosses.includes(readingId));

/** For a boss in a locked world: the world to clear first; 0 otherwise. */
function lockedUntil(readingId: string): number {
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
function showAttempts(): void {
  if (currentReading?.type !== 'reading') return;
  const history = attemptsSection(attemptsAt(currentReading.reading.id));
  currentReading.attempts.replaceChildren(...(history ? [history] : []));
}

function saveAttempt(attempt: Attempt): void {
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

/** The exam under way, kept with your data so a reload carries on. */
const examNow = () => readItem<ExamState>('exam:current');

const examBar = createExamBar(
  document.querySelector<HTMLElement>('#exam-bar')!,
  {
    submit: () => void submitExam(),
    quit: () => {
      writeItem('exam:current', null);
      applyExamMode();
      showToast('Exam ended without a grade.');
    },
  },
);

/**
 * Starts an exam on the open question: a clean board (the practice board
 * stays saved with the question) and the aids hidden until it's submitted.
 */
function startExam(minutes: number): void {
  if (currentReading?.type !== 'reading') return;
  const { reading, url } = currentReading;
  if (!leaveBoard()) return;
  // Nothing from before comes back with an Undo: the practice board stays
  // saved with the question.
  undoHistory.clear();
  design.clear();
  // Saved empty at once, so a reload never brings back the last attempt.
  writeItem(examBoardKey(reading.id), {
    savedAt: Date.now(),
    board: toTemplate(design),
  } satisfies SavedBoard);
  takeBoard({ type: 'exam', id: reading.id });
  currentTemplate = null;
  currentSection = null;
  templateSelect.value = '';
  scene.selection = null;
  down.clear();
  history.replaceState(null, '', '#');
  const now = Date.now();
  writeItem('exam:current', {
    readingId: reading.id,
    readingUrl: url,
    title: reading.title,
    startedAt: now,
    endsAt: now + minutes * 60_000,
  } satisfies ExamState);
  examTyped = new Map();
  lastResult = null;
  applyExamMode();
}

/** Hides the aids during an exam, and brings them back after. */
function applyExamMode(): void {
  const exam = examNow();
  document.body.classList.toggle('exam-on', !!exam);
  if (exam) {
    examBar.show(exam);
    setLibraryOpen(false);
    setMapOpen(false);
    setNutshellOpen(false);
    setReaderOpen(false);
  } else {
    examBar.hide();
  }
  lessonOpen = true;
  drawerShowing = '';
  syncDrawer();
}

/**
 * After an exam, its board stays on screen and becomes the question's own
 * board, where the next edits save. A practice board with work on it is
 * kept as a design first; says its name, if so.
 */
function examBoardToQuestion(readingId: string, title: string): string | null {
  if (owner.type !== 'exam') return null;
  const practice = readItem<SavedBoard>(questionBoardKey(readingId));
  const kept =
    practice && practice.board.nodes.length > 0
      ? keepAsDesign(`${title}: practice board`, practice.board)
      : null;
  writeItem(questionBoardKey(readingId), {
    savedAt: Date.now(),
    board: toTemplate(design),
  } satisfies SavedBoard);
  takeBoard({ type: 'question', id: readingId });
  history.replaceState(null, '', boardHash());
  return kept;
}

// One submit at a time: the timer and the button can both ask.
let submitting = false;

/**
 * Grades the exam on the board as it is and what was typed. A pass clears
 * the boss, opening the next world; either way the answer unlocks.
 */
async function submitExam(): Promise<void> {
  if (submitting || !examNow()) return;
  submitting = true;
  try {
    await gradeExam();
  } finally {
    submitting = false;
  }
}

async function gradeExam(): Promise<void> {
  const exam = examNow();
  if (!exam) return;
  if (
    currentReading?.type !== 'reading' ||
    currentReading.reading.id !== exam.readingId
  ) {
    await openReading({ url: exam.readingUrl, title: exam.title });
  }
  // Submitted or ended elsewhere meanwhile.
  if (!examNow()) return;
  if (currentReading?.type !== 'reading' || !currentReading.key) return;
  const { reading, key } = currentReading;
  const report = computeScore(design);
  writeItem('exam:current', null);
  const keptPractice = examBoardToQuestion(reading.id, reading.title);
  const practiceNote = keptPractice
    ? ` Your practice board is in My designs as “${keptPractice}”.`
    : '';
  if (!report) {
    applyExamMode();
    showToast(
      'Nothing on the board answers yet, so there was nothing to grade.' +
        practiceNote,
      {
        error: true,
      },
    );
    return;
  }
  const { attempt, results } = gradeAttempt({
    design,
    report,
    key,
    typed: examTyped,
    mode: 'exam',
    startedAt: exam.startedAt,
    finishedAt: Date.now(),
  });
  saveAttempt(attempt);
  const clearedBoss = attempt.passed && isBoss(reading.id);
  if (clearedBoss) writeItem(bossKey(reading.id), attempt.finishedAt);
  // The answer unlocks, whatever the result.
  writeItem(`revealed:${reading.id}`, reading.sections.length);
  lastResult = { readingId: reading.id, attempt, results, clearedBoss };
  showAttempts();
  applyExamMode();
  showToast(
    (clearedBoss
      ? 'Boss cleared: the next world is open.'
      : attempt.passed
        ? 'Passed.'
        : 'Not yet: the report shows what to work on.') + practiceNote,
  );
}

/** Picks a component and opens its wheel; on a phone, shows the board. */
function showNode(id: string): void {
  // A result can point at something deleted since.
  if (!design.nodes.some((node) => node.id === id)) return;
  scene.selection = { type: 'node', id };
  scene.openWheel = `node:${id}`;
  if (isPhoneLayout()) setLessonOpen(false);
}

/**
 * A linked question, checked with the keys of readings that answer the
 * same question (those that exist here) and your own rules.
 */
async function openCard(card: LinkCard, source: LinkSource) {
  const ticket = ++opening;
  const loaded = shelves ? await shelves : [];
  const keys: { source: string; key: AnswerKey }[] = [];
  for (const id of card.keys ?? []) {
    for (const shelf of loaded) {
      const item = shelf.items.find((candidate) => candidate.id === id);
      const key =
        item && ((await fetchJson(keyUrl(item.url))) as AnswerKey | null);
      if (key) keys.push({ source: shelf.name, key });
    }
  }
  if (ticket !== opening || examElsewhere(card.id)) return;
  emptyBoardFor(card.id);
  currentReading = {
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
function answerControl(answer: KeyedAnswer): HTMLElement {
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
function putAnswerOnBoard({ key }: KeyedAnswer): void {
  const yours = design.nodes.length > 0 ? computeScore(design) : null;
  if (yours) scorePanel.keep('a', design, yours, 'your board');
  // Your own board is kept as a design, since the answer saves over it.
  const kept =
    design.nodes.length > 0 && currentReading?.type === 'reading'
      ? keepAsDesign(`${currentReading.reading.title}: my board`)
      : null;
  undoHistory.record(design);
  setGroupMode(false);
  scene.selection = null;
  currentTemplate = null;
  currentSection = null;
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

/**
 * A question opens on its own board: the one you left it with, saved as you
 * went, or an empty one. An empty one can take the board you had with Undo.
 */
function emptyBoardFor(questionId: string): void {
  if (owner.type === 'question' && owner.id === questionId) return;
  if (examNow() || !leaveBoard()) return;
  setGroupMode(false);
  currentTemplate = null;
  currentSection = null;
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

function showLessonFor(): void {
  setLibraryOpen(false);
  setMapOpen(false);
  scene.selection = null;
  drawerRequest = null;
  lessonOpen = true;
  drawerShowing = '';
  syncDrawer();
}

blankBoardButton.addEventListener('click', () => {
  setNutshellOpen(false);
  openTemplate('');
});

onToastUndo(() => {
  undo();
  fitToDesign();
});

/**
 * The selected component, if its explanation was asked for. Selecting
 * alone doesn't open the drawer, so it never covers what you're arranging.
 */
function nodeToExplain() {
  const selection = scene.selection;
  if (selection?.type !== 'node' || drawerRequest?.nodeId !== selection.id) {
    return null;
  }
  return design.getNode(selection.id);
}

/**
 * What the Fix card's words depend on, so it is redrawn as soon as they
 * change: after adding a copy, or changing the number of users.
 */
function fixState(nodeId: string): string {
  if (drawerRequest?.view !== 'fix') return '';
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
      design.copyWithConnections(nodeId);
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
      drawerRequest = { nodeId: id, view: 'fix' };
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
    );
  }
}

/** Busy components, and clients whose users suffer, offer a Fix. */
function needsFix(nodeId: string): boolean {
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
function forgetInfoOnceDeselected(): void {
  const selection = scene.selection;
  const selectedNodeId = selection?.type === 'node' ? selection.id : null;
  if (drawerRequest?.nodeId !== selectedNodeId) drawerRequest = null;
  // A Fix card speaks about traffic, so it closes when traffic is hidden.
  if (drawerRequest?.view === 'fix' && !scene.load) drawerRequest = null;
}

/** Opens the drawer on a component's Info or Fix; the same again closes it. */
function toggleDrawer(nodeId: string, view: 'info' | 'fix'): void {
  const isOpen =
    drawerRequest?.nodeId === nodeId && drawerRequest.view === view;
  drawerRequest = isOpen ? null : { nodeId, view };
  syncDrawer();
}

function setInfoOpen(nodeId: string | null): void {
  drawerRequest = nodeId ? { nodeId, view: 'info' } : null;
  syncDrawer();
}

drawerCloseButton.addEventListener('click', () => {
  // Closing a component's explanation falls back to the lesson; the
  // component stays selected, with Info ready to reopen it.
  if (nodeToExplain()) setInfoOpen(null);
  else setLessonOpen(false);
});

nodeToolbar.addEventListener('click', (event) => {
  const action = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-action]',
  )?.dataset.action;
  const selection = scene.selection;
  if (selection?.type !== 'node') return;
  if (action === 'users') usersPickerFor = selection.id;
  if (action === 'copies') copiesPickerFor = selection.id;
  if (action === 'info') toggleDrawer(selection.id, 'info');
  if (action === 'fix') toggleDrawer(selection.id, 'fix');
  if (action === 'duplicate' && copySelectedComponent()) pasteComponent();
  if (action === 'down') {
    if (!down.delete(selection.id)) down.add(selection.id);
  }
  if (action === 'delete') deleteSelection();
});

for (const type of ['pointerdown', 'pointerup'] as const) {
  document.addEventListener(
    type,
    (event) => {
      const onBoard = (event.target as Element).closest('.board') !== null;
      lastPress = onBoard ? toWorld(event) : null;
    },
    { capture: true },
  );
}

function pressOnScreen(): Point | null {
  return lastPress && worldToScreen(scene.camera, lastPress);
}

groupToolbar.addEventListener('click', (event) => {
  const action = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-action]',
  )?.dataset.action;
  const index = selectedGroup();
  if (index === null) return;
  if (action === 'rename') editGroupName(index);
  if (action === 'resize') {
    scene.resizingGroup = scene.resizingGroup === index ? null : index;
  }
  if (action === 'delete') deleteSelection();
});

function selectedGroup(): number | null {
  const selection = scene.selection;
  return selection?.type === 'group' ? Number(selection.id) : null;
}

/** Resize handles belong to the selected group; selecting else hides them. */
function forgetResizeOnceDeselected(): void {
  if (scene.resizingGroup !== selectedGroup()) scene.resizingGroup = null;
}

/** Fans the group's options out above its name while it sits still. */
function syncGroupToolbar(): void {
  const index = selectedGroup();
  const group = index === null ? undefined : design.groups[index];
  const show = group !== undefined && gesture.type === 'idle' && isWheelOpen();
  groupToolbar.hidden = !show;
  if (!show) {
    placeGroupWheel(null, { x: 0, y: 0 }, null);
    return;
  }
  // Over the name, which sits at the left of the title strip.
  const name = { x: group.x + Math.min(100, group.width / 2), y: group.y - 6 };
  const target = worldToScreen(scene.camera, name);
  const { x, y } = placeGroupWheel(String(index), target, pressOnScreen());
  groupToolbar.style.left = `${x}px`;
  groupToolbar.style.top = `${y}px`;
  resizeButton.ariaPressed = String(scene.resizingGroup === index);
}

/** Fans the component's options out above it while it sits still. */
function syncNodeToolbar(): void {
  const selection = scene.selection;
  const show =
    selection?.type === 'node' &&
    gesture.type === 'idle' &&
    isWheelOpen() &&
    usersPickerFor === null &&
    copiesPickerFor === null;
  nodeToolbar.hidden = !show;
  if (!show) {
    placeNodeWheel(null, { x: 0, y: 0 }, null);
    return;
  }
  const node = design.getNode(selection.id);
  // Only clients have users, and only struggling things need a fix, so
  // only their wheels offer those options.
  const fixOpen =
    drawerRequest?.nodeId === node.id && drawerRequest.view === 'fix';
  const offersUsers = node.kind === 'client';
  const examOn = document.body.classList.contains('exam-on');
  const offersFix = !examOn && (needsFix(node.id) || fixOpen);
  // Anything but users can be taken down, or stand for several copies.
  const offersDown = node.kind !== 'client';
  if (
    usersButton.hidden === offersUsers ||
    fixButton.hidden === offersFix ||
    downButton.hidden === offersDown ||
    copiesButton.hidden === offersDown
  ) {
    usersButton.hidden = !offersUsers;
    fixButton.hidden = !offersFix;
    downButton.hidden = !offersDown;
    copiesButton.hidden = !offersDown;
    layoutRadialMenu(nodeToolbar);
  }
  const isDown = down.has(node.id);
  downButton.ariaPressed = String(isDown);
  setText(
    downButton.querySelector('.radial-label')!,
    isDown ? 'Restore' : 'Take down',
  );
  fixButton.ariaPressed = String(fixOpen);
  // The wheel's centre sits just above the component, so the fan clears
  // it, and above the status chip when that shows.
  const top = { x: node.x, y: node.y - NODE_HEIGHT / 2 - 6 };
  const target = worldToScreen(scene.camera, top);
  if (!statusChip.hidden) {
    target.y -= statusChip.offsetHeight + WHEEL_ABOVE_STATUS;
  }
  const { x, y } = placeNodeWheel(node.id, target, pressOnScreen());
  nodeToolbar.style.left = `${x}px`;
  nodeToolbar.style.top = `${y}px`;
  nodeInfoButton.ariaPressed = String(
    drawerRequest?.nodeId === node.id && drawerRequest.view === 'info',
  );
}
// One choice per user level, each with what that size feels like.
for (const { users, story } of USER_LEVELS) {
  const option = document.createElement('button');
  option.type = 'button';
  option.role = 'radio';
  option.dataset.users = String(users);
  option.innerHTML = '<strong></strong><span></span>';
  option.children[0].textContent = describeUsers(users).replace(' users', '');
  option.children[1].textContent = story;
  usersOptions.append(option);
}

usersOptions.addEventListener('click', (event) => {
  const option = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-users]',
  );
  if (!option || !usersPickerFor) return;
  const users = Number(option.dataset.users);
  if (usersOf(design.getNode(usersPickerFor)) !== users) {
    undoHistory.record(design);
    design.setUsers(usersPickerFor, users);
  }
  // Done: back to the board, to watch what the new traffic does.
  usersPickerFor = null;
  scene.openWheel = null;
});

/** How the selected component is doing, in two lines just above it. */
function syncStatusChip(): void {
  const selection = scene.selection;
  const node = selection?.type === 'node' ? design.getNode(selection.id) : null;
  const load = scene.load;
  statusChip.hidden =
    !node || !load || usersPickerFor !== null || copiesPickerFor !== null;
  if (!node || !load || statusChip.hidden) return;

  const weakestId = load.weakestLink.get(node.id);
  const weakest = weakestId ? design.getNode(weakestId) : undefined;
  const status = describeStatus(
    node,
    load.nodes.get(node.id),
    load.health.get(node.id),
    weakest && (weakest.label ?? findKind(weakest.kind).label),
    scenario(),
    weakestId !== undefined && down.has(weakestId),
  );
  statusChip.dataset.tone = status.tone;
  // Only touched when the words change, not on every frame.
  setText(statusLabel, status.label);
  setText(statusMeasure, status.measure ? `· ${status.measure}` : '');
  setText(statusFigures, status.figures);
  setText(statusDetail, status.detail);
  statusDetail.hidden = status.detail === '';

  const top = { x: node.x, y: node.y - NODE_HEIGHT / 2 };
  const { x, y } = worldToScreen(scene.camera, top);
  statusChip.style.left = `${x}px`;
  statusChip.style.top = `${y}px`;
}

function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** Shows the picker above its client while that client stays selected. */
function syncUsersPicker(): void {
  const selection = scene.selection;
  const stillSelected =
    selection?.type === 'node' && selection.id === usersPickerFor;
  if (!stillSelected || !design.nodes.some((n) => n.id === usersPickerFor)) {
    usersPickerFor = null;
  }
  usersPicker.hidden = usersPickerFor === null;
  if (usersPickerFor === null) return;
  const node = design.getNode(usersPickerFor);
  const top = { x: node.x, y: node.y - NODE_HEIGHT / 2 };
  const { x, y } = worldToScreen(scene.camera, top);
  usersPicker.style.left = `${x}px`;
  usersPicker.style.top = `${y}px`;
  for (const option of usersOptions.children) {
    const chosen = Number((option as HTMLElement).dataset.users);
    option.ariaChecked = String(chosen === usersOf(node));
  }
}

for (const { copies, story } of COPY_LEVELS) {
  const option = document.createElement('button');
  option.type = 'button';
  option.role = 'radio';
  option.dataset.copies = String(copies);
  option.innerHTML = '<strong></strong><span></span>';
  option.children[0].textContent = copies === 1 ? '1' : `× ${copies}`;
  option.children[1].textContent = story;
  copiesOptions.append(option);
}

copiesOptions.addEventListener('click', (event) => {
  const option = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-copies]',
  );
  if (!option || !copiesPickerFor) return;
  const copies = Number(option.dataset.copies);
  if (copiesOf(design.getNode(copiesPickerFor)) !== copies) {
    undoHistory.record(design);
    design.setCopies(copiesPickerFor, copies);
  }
  copiesPickerFor = null;
  scene.openWheel = null;
});

/** The copies picker sits above its component, like the users picker. */
function syncCopiesPicker(): void {
  const selection = scene.selection;
  const stillSelected =
    selection?.type === 'node' && selection.id === copiesPickerFor;
  if (!stillSelected || !design.nodes.some((n) => n.id === copiesPickerFor)) {
    copiesPickerFor = null;
  }
  copiesPicker.hidden = copiesPickerFor === null;
  if (copiesPickerFor === null) return;
  const node = design.getNode(copiesPickerFor);
  const { x, y } = worldToScreen(scene.camera, {
    x: node.x,
    y: node.y - NODE_HEIGHT / 2,
  });
  copiesPicker.style.left = `${x}px`;
  copiesPicker.style.top = `${y}px`;
  for (const option of copiesOptions.children) {
    const chosen = Number((option as HTMLElement).dataset.copies);
    option.ariaChecked = String(chosen === copiesOf(node));
  }
}

lessonOpenButton.addEventListener('click', () => setLessonOpen(true));

function setLessonOpen(open: boolean): void {
  lessonOpen = open;
  syncDrawer();
  fitToDesign();
}

/**
 * The part of the board the drawer leaves uncovered: it sits on the right,
 * or along the bottom on phones (where the menu button shows).
 */
function visibleBoardSize(): { width: number; height: number } {
  const { width, height } = boardSize();
  if (drawer.hidden) return { width, height };
  return bottomSheet.matches
    ? { width, height: height - drawer.offsetHeight - DRAWER_GAP }
    : { width: width - DRAWER_SPACE, height };
}

// Phones get the bottom sheet and tap-for-info. Tablets share the menu
// button, and the bottom sheet when held upright.
const phoneScreen = matchMedia('(max-width: 720px)');
const bottomSheet = matchMedia(
  '(max-width: 720px), (max-width: 1180px) and (orientation: portrait)',
);

function isPhoneLayout(): boolean {
  return phoneScreen.matches;
}

function boardSize() {
  return {
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    pixelRatio: window.devicePixelRatio || 1,
  };
}

function resize(): void {
  const { width, height, pixelRatio } = boardSize();
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
}
new ResizeObserver(resize).observe(canvas);

function toWorld(event: MouseEvent): Point {
  const bounds = canvas.getBoundingClientRect();
  const screenPoint = {
    x: event.clientX - bounds.left,
    y: event.clientY - bounds.top,
  };
  return screenToWorld(scene.camera, screenPoint);
}

function addAtViewCenter(kindId: string): void {
  const { width, height } = visibleBoardSize();
  const center = screenToWorld(scene.camera, { x: width / 2, y: height / 2 });
  // Nudge each click-added component so they don't stack exactly.
  const jitter = () => (Math.random() - 0.5) * 80;
  undoHistory.record(design);
  const node = design.addNode(kindId, {
    x: center.x + jitter(),
    y: center.y + jitter(),
  });
  scene.selection = { type: 'node', id: node.id };
}

function canPlugInto(from: PortRef) {
  return (port: PortRef) => design.canConnect(from, port);
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  const isTouch = event.pointerType === 'touch';
  if (event.pointerType === 'pen') {
    penDown = true;
    if (!penSeen) {
      penSeen = true;
      showToast(
        'Apple Pencil: draw and edit with it. Fingers pan, pinch and tap.',
      );
    }
    // A palm that landed first is let go of, and its moves and lift are
    // ignored from now on.
    if (gesture.type === 'panning' || gesture.type === 'pinching') {
      gesture = { type: 'idle' };
    }
    for (const id of activePointers.keys()) ignoredPointers.add(id);
    activePointers.clear();
  } else if (
    isTouch &&
    (penDown || performance.now() - penLiftedAt < PALM_MS)
  ) {
    ignoredPointers.add(event.pointerId);
    return;
  }
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // Events made up by tests have no real pointer to capture.
  }
  pointer = toWorld(event);
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (activePointers.size >= 2) return startPinch();

  // With a Pencil about, a finger selects what it taps but only ever pans.
  const fingerOnly = isTouch && penSeen;
  if (sketchMode && !fingerOnly) {
    scene.selection = null;
    picked.clear();
    if (erasing) {
      gesture = { type: 'erasing', recorded: false };
      eraseAt(pointer);
    } else {
      undoHistory.record(design);
      design.sketches.push({
        points: [...rounded(pointer), pressureOf(event)],
        color: sketchColor,
        width: SKETCH_WIDTH,
      });
      gesture = { type: 'sketching' };
    }
    return;
  }
  if (fingerOnly) {
    const node = design.nodeAt(pointer);
    const cable = node ? null : design.cableAt(pointer);
    picked.clear();
    scene.selection = node
      ? { type: 'node', id: node.id }
      : cable
        ? { type: 'cable', id: cable.id }
        : null;
    gesture = { type: 'panning', last: { x: event.clientX, y: event.clientY } };
    return;
  }

  if (groupMode) {
    scene.selection = null;
    gesture = { type: 'drawing-group', start: pointer };
    return;
  }

  const additive = event.shiftKey || event.metaKey || event.ctrlKey;
  const pressedNode = design.nodeAt(pointer);
  const reach = isTouch ? TOUCH_PORT_REACH : undefined;
  const onPort = portAt(design.nodes, pointer, reach) !== null;
  const onEmpty =
    !pressedNode &&
    !onPort &&
    !design.cableAt(pointer) &&
    design.groupHandleAt(pointer) < 0;
  // Select mode, Shift, or the Pencil on empty board: drag out a box.
  if (
    onEmpty &&
    (selectMode || event.shiftKey || event.pointerType === 'pen')
  ) {
    gesture = { type: 'boxing', start: pointer, adding: event.shiftKey };
    scene.marquee = rectBetween(pointer, pointer);
    return;
  }
  // Shift, Cmd or Ctrl on a component picks it too, or puts it back.
  if (pressedNode && !onPort && additive) {
    if (scene.selection?.type === 'node') picked.add(scene.selection.id);
    if (!picked.delete(pressedNode.id)) picked.add(pressedNode.id);
    settlePicked();
    if (picked.size > 1 && picked.has(pressedNode.id)) {
      gesture = { type: 'moving-picked', last: pointer, moved: false };
    }
    return;
  }
  // Dragging any of several picked components moves them all.
  if (pressedNode && !onPort && picked.has(pressedNode.id)) {
    gesture = { type: 'moving-picked', last: pointer, moved: false };
    return;
  }
  picked.clear();

  // Corner handles sit on top of everything while a group is resized.
  if (scene.resizingGroup !== null) {
    const reach = (GROUP_CORNER_RADIUS * 2) / scene.camera.scale;
    const index = scene.resizingGroup;
    const fixedCorner = design.groupCornerAt(index, pointer, reach);
    if (fixedCorner) {
      gesture = { type: 'resizing-group', index, fixedCorner, moved: false };
      return;
    }
  }

  const port = portAt(design.nodes, pointer, reach);
  // Shift-dragging a port picks up its newest cable instead of a new one.
  const newestCable = port && design.cablesAtPort(port).at(-1);
  if (event.shiftKey && port && newestCable) {
    const end = newestCable.from.nodeId === port.nodeId ? 'from' : 'to';
    unplug(newestCable.id, end);
    return;
  }
  if (port) {
    const start = design.portPoint(port);
    scene.draft = { from: port, rope: createRope(start, start), snap: null };
    gesture = { type: 'drawing-cable' };
    return;
  }

  const node = design.nodeAt(pointer);
  if (node) {
    design.bringToFront(node.id);
    scene.selection = { type: 'node', id: node.id };
    gesture = {
      type: 'moving-node',
      nodeId: node.id,
      grabOffset: { x: pointer.x - node.x, y: pointer.y - node.y },
      moved: false,
    };
    return;
  }

  const cable = design.cableAt(pointer);
  scene.selection = cable ? { type: 'cable', id: cable.id } : null;
  if (cable) {
    const grabbed = design.cableEndAt(pointer);
    if (grabbed) {
      gesture = {
        type: 'holding-cable-end',
        cableId: grabbed.cable.id,
        end: grabbed.end,
        start: { x: event.clientX, y: event.clientY },
      };
    }
    longPress = {
      timer: window.setTimeout(() => editCableLabel(cable.id), LONG_PRESS_MS),
      start: { x: event.clientX, y: event.clientY },
    };
    return;
  }

  const groupIndex = design.groupHandleAt(pointer);
  if (groupIndex >= 0) {
    scene.selection = { type: 'group', id: String(groupIndex) };
    gesture = {
      type: 'moving-group',
      index: groupIndex,
      nodeIds: design.nodesTouching(groupIndex).map((node) => node.id),
      last: pointer,
      moved: false,
    };
    // Touch screens have no double-click: holding the name renames it.
    longPress = {
      timer: window.setTimeout(() => editGroupName(groupIndex), LONG_PRESS_MS),
      start: { x: event.clientX, y: event.clientY },
    };
    return;
  }
  gesture = { type: 'panning', last: { x: event.clientX, y: event.clientY } };
});

/** The midpoint and spread of the first two fingers on the board. */
function pinchState(): { center: Point; distance: number } {
  const [a, b] = activePointers.values();
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

/** A second finger drops whatever the first one started and zooms. */
function startPinch(): void {
  cancelLongPress();
  scene.draft = null;
  scene.groupDraft = null;
  scene.openWheel = null;
  pressStart = null;
  gesture = { type: 'pinching', ...pinchState() };
}

function movePinch(next: { center: Point; distance: number }): void {
  if (gesture.type !== 'pinching') return;
  const bounds = canvas.getBoundingClientRect();
  scene.camera.x += next.center.x - gesture.center.x;
  scene.camera.y += next.center.y - gesture.center.y;
  scene.camera = zoomAt(
    scene.camera,
    { x: next.center.x - bounds.left, y: next.center.y - bounds.top },
    next.distance / gesture.distance,
  );
  gesture = { type: 'pinching', ...next };
}

/**
 * A finger lifted mid-pinch: keep pinching with the others, or let the
 * one left pan, so the board never jumps or acts on a stray tap.
 */
function liftPinchFinger(): void {
  const [rest] = activePointers.values();
  if (activePointers.size >= 2) gesture = { type: 'pinching', ...pinchState() };
  else if (rest) gesture = { type: 'panning', last: rest };
  else gesture = { type: 'idle' };
}

function cancelLongPress(): void {
  if (longPress) window.clearTimeout(longPress.timer);
  longPress = null;
}

canvas.addEventListener('dblclick', (event) => {
  cancelLongPress();
  const point = toWorld(event);
  const node = design.nodeAt(point);
  if (node) return setInfoOpen(node.id);
  const cable = design.cableAt(point);
  if (cable) return editCableLabel(cable.id);
  const groupIndex = design.groupHandleAt(point);
  if (groupIndex >= 0) editGroupName(groupIndex);
});

canvas.addEventListener('pointermove', (event) => {
  if (ignoredPointers.has(event.pointerId)) return;
  if (gesture.type === 'sketching' || gesture.type === 'erasing') {
    // A Pencil sends many points between frames: keep them all, smooth.
    const events = event.getCoalescedEvents?.() ?? [];
    for (const each of events.length > 0 ? events : [event]) {
      const point = toWorld(each);
      if (gesture.type === 'erasing') eraseAt(point);
      else addSketchPoint(point, pressureOf(each));
    }
    pointer = toWorld(event);
    return;
  }
  pointer = toWorld(event);
  if (activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  if (gesture.type === 'pinching') {
    if (activePointers.size >= 2) movePinch(pinchState());
    return;
  }
  if (longPress) {
    const moved = Math.hypot(
      event.clientX - longPress.start.x,
      event.clientY - longPress.start.y,
    );
    if (moved > DRAG_SLOP) cancelLongPress();
  }
  if (gesture.type === 'holding-cable-end') {
    const { start, cableId, end } = gesture;
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (moved > DRAG_SLOP) unplug(cableId, end);
  }

  switch (gesture.type) {
    case 'moving-node':
      // Only a real drag moves it: a click, even a shaky tap, leaves it
      // in place and leaves no empty undo step behind.
      if (!gesture.moved && !draggedPastSlop(event)) break;
      if (!gesture.moved) undoHistory.record(design);
      gesture.moved = true;
      design.moveNode(gesture.nodeId, {
        x: pointer.x - gesture.grabOffset.x,
        y: pointer.y - gesture.grabOffset.y,
      });
      break;
    case 'resizing-group':
      if (!gesture.moved) undoHistory.record(design);
      gesture.moved = true;
      design.resizeGroup(gesture.index, gesture.fixedCorner, pointer);
      break;
    case 'drawing-group': {
      const area = rectBetween(gesture.start, pointer);
      scene.groupDraft = { label: '', ...area };
      break;
    }
    case 'boxing':
      scene.marquee = rectBetween(gesture.start, pointer);
      break;
    case 'moving-picked': {
      if (!gesture.moved && !draggedPastSlop(event)) break;
      if (!gesture.moved) undoHistory.record(design);
      gesture.moved = true;
      design.moveNodes(picked, {
        x: pointer.x - gesture.last.x,
        y: pointer.y - gesture.last.y,
      });
      gesture.last = pointer;
      break;
    }
    case 'moving-group': {
      if (!gesture.moved && !draggedPastSlop(event)) break;
      if (!gesture.moved) undoHistory.record(design);
      gesture.moved = true;
      const delta = {
        x: pointer.x - gesture.last.x,
        y: pointer.y - gesture.last.y,
      };
      design.moveGroup(gesture.index, delta, gesture.nodeIds);
      gesture.last = pointer;
      break;
    }
    case 'drawing-cable':
      scene.draft!.snap = findSnapTarget(
        design.nodes,
        pointer,
        canPlugInto(scene.draft!.from),
      );
      break;
    case 'panning':
      scene.camera.x += event.clientX - gesture.last.x;
      scene.camera.y += event.clientY - gesture.last.y;
      gesture.last = { x: event.clientX, y: event.clientY };
      break;
  }

  updateHover();
});

canvas.addEventListener('pointerup', (event) => {
  if (ignoredPointers.has(event.pointerId)) return;
  if (event.pointerType === 'pen') {
    penDown = false;
    penLiftedAt = performance.now();
  }
  activePointers.delete(event.pointerId);
  if (gesture.type === 'pinching') return liftPinchFinger();
  cancelLongPress();
  if (gesture.type === 'drawing-group') finishGroup(gesture.start, pointer);
  if (gesture.type === 'sketching') {
    // A tap leaves a dot: the same point twice.
    const stroke = design.sketches.at(-1);
    if (stroke && stroke.points.length === 3) {
      stroke.points.push(...stroke.points);
    }
  }
  if (gesture.type === 'boxing') {
    finishBox(gesture.start, pointer, gesture.adding);
  }
  const draft = scene.draft;
  if (
    gesture.type === 'drawing-cable' &&
    draft?.snap &&
    design.canConnect(draft.from, draft.snap)
  ) {
    const cable = plugIn(draft, draft.snap);
    if (cable) {
      scene.selection = { type: 'cable', id: cable.id };
      adviseOnCable(cable.id);
    }
  }
  scene.draft = null;
  gesture = { type: 'idle' };
  updateHover();
});

/** Pops up advice when a new cable joins two things that don't belong. */
function adviseOnCable(cableId: string): void {
  const cable = design.getCable(cableId);
  const from = design.getNode(cable.from.nodeId);
  const to = design.getNode(cable.to.nodeId);
  const found = adviseConnection(from.kind, to.kind);
  if (!found) return;
  const nameOf = (node: typeof from) => node.label ?? findKind(node.kind).label;
  advice.showConnection(
    found,
    { from: nameOf(from), to: nameOf(to) },
    {
      flipCable: () => {
        undoHistory.record(design);
        design.flipCable(cableId);
      },
      removeCable: () => {
        undoHistory.record(design);
        design.removeCable(cableId);
        scene.selection = null;
      },
    },
  );
}

const flowPanel = createFlowPanel(
  document.querySelector<HTMLDetailsElement>('#flow-panel')!,
  (id) => {
    scene.selection = { type: 'node', id };
    scene.openWheel = `node:${id}`;
  },
);
const scorePanel = createScorePanel(
  document.querySelector<HTMLDetailsElement>('#score-panel')!,
  (id) => {
    scene.selection = { type: 'node', id };
    scene.openWheel = `node:${id}`;
  },
);
const estimatePanel = createEstimatePanel(
  document.querySelector<HTMLDetailsElement>('#estimate-panel')!,
);
// The check, score and estimates rerun only when what they depend on changes.
let checkedFor = '';

function syncFlowPanel(): void {
  const key = JSON.stringify([
    design.nodes.map(({ id, kind, users, label, copies }) => [
      id,
      kind,
      users,
      label,
      copies,
    ]),
    design.cables.map(({ from, to }) => [from.nodeId, to.nodeId]),
    worstToggle.checked,
    spikeToggle.checked,
    [...down],
  ]);
  if (key === checkedFor) return;
  checkedFor = key;
  flowPanel.update(checkFlow(design, scenario()));
  const score = computeScore(design);
  scorePanel.update(design, score, worstToggle.checked);
  estimatePanel.update(design, score, worstToggle.checked);
}

/** Pulls one end of a cable out; the cable then follows the pointer. */
function unplug(cableId: string, end: 'from' | 'to'): void {
  cancelLongPress();
  const cable = design.cables.find((candidate) => candidate.id === cableId);
  if (!cable) return;
  undoHistory.record(design);
  design.removeCable(cableId);
  // The draft always grows from the end that stays plugged in.
  const reversed = end === 'from';
  if (reversed) reverseRope(cable.rope);
  scene.draft = {
    from: reversed ? cable.to : cable.from,
    rope: cable.rope,
    snap: null,
    unplugged: { label: cable.label, oneWay: cable.oneWay, reversed },
  };
  scene.selection = null;
  gesture = { type: 'drawing-cable' };
}

function plugIn(draft: CableDraft, target: PortRef) {
  const { unplugged, rope } = draft;
  if (!unplugged) {
    undoHistory.record(design);
    return design.connect(draft.from, target, { rope });
  }
  // A re-plugged cable keeps the way round it was drawn, so its traffic
  // still flows the same direction. Unplugging already recorded an undo step.
  if (unplugged.reversed) reverseRope(rope);
  const [from, to] = unplugged.reversed
    ? [target, draft.from]
    : [draft.from, target];
  const { label, oneWay } = unplugged;
  return design.connect(from, to, { rope, label, oneWay });
}

/*
 * Wheels open on a click, never after a drag. These listeners run after
 * the board's own, so they see what the press ended up selecting.
 */
let pressStart: Point | null = null;
let pressedItem: string | null = null;

canvas.addEventListener('pointerdown', (event) => {
  if (gesture.type === 'pinching' || ignoredPointers.has(event.pointerId)) {
    return;
  }
  pressStart = { x: event.clientX, y: event.clientY };
  // Ports, corners and drawing select nothing to open a wheel for.
  pressedItem =
    gesture.type.startsWith('drawing') || gesture.type === 'resizing-group'
      ? null
      : selectionKey();
});

canvas.addEventListener('pointerup', (event) => {
  if (ignoredPointers.delete(event.pointerId)) return;
  const clicked = pressStart !== null && !draggedPastSlop(event);
  scene.openWheel =
    clicked && pressedItem === selectionKey() ? pressedItem : null;
  pressStart = null;
});

function draggedPastSlop(event: PointerEvent): boolean {
  if (!pressStart) return false;
  const moved = Math.hypot(
    event.clientX - pressStart.x,
    event.clientY - pressStart.y,
  );
  return moved > DRAG_SLOP;
}

function selectionKey(): string | null {
  const selection = scene.selection;
  return selection ? `${selection.type}:${selection.id}` : null;
}

/** A wheel shows only while what it was opened for is still selected. */
function isWheelOpen(): boolean {
  return scene.openWheel !== null && scene.openWheel === selectionKey();
}

// The browser took the touch over (or the finger left the screen's
// reach): drop it without finishing a cable or group.
canvas.addEventListener('pointercancel', (event) => {
  if (ignoredPointers.delete(event.pointerId)) return;
  if (event.pointerType === 'pen') {
    penDown = false;
    penLiftedAt = performance.now();
  }
  activePointers.delete(event.pointerId);
  if (gesture.type === 'pinching') return liftPinchFinger();
  cancelLongPress();
  scene.draft = null;
  scene.groupDraft = null;
  scene.marquee = null;
  pressStart = null;
  gesture = { type: 'idle' };
});

// Safari zooms the whole page on a pinch unless told not to.
canvas.addEventListener('gesturestart', (event) => event.preventDefault());

canvas.addEventListener('pointerleave', () => {
  if (gesture.type !== 'idle') return;
  scene.hoveredNodeId = null;
  scene.hoveredPort = null;
});

canvas.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault();
    const bounds = canvas.getBoundingClientRect();
    const screenPoint = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
    const factor = Math.exp(-event.deltaY * 0.0015);
    scene.camera = zoomAt(scene.camera, screenPoint, factor);
  },
  { passive: false },
);

canvas.addEventListener('dragover', (event) => {
  if (event.dataTransfer?.types.includes(DRAG_FORMAT)) event.preventDefault();
});

canvas.addEventListener('drop', (event) => {
  const kindId = event.dataTransfer?.getData(DRAG_FORMAT);
  if (!kindId) return;
  event.preventDefault();
  undoHistory.record(design);
  const node = design.addNode(kindId, toWorld(event));
  scene.selection = { type: 'node', id: node.id };
});

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLSelectElement) return;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === 's') {
    event.preventDefault();
    saveShortcut();
    return;
  }
  // Typing in a field is typing, never a board shortcut.
  if (
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement
  ) {
    return;
  }
  // The board is hidden behind the Nutshell or Library page: leave it alone.
  if (!nutshell.hidden) {
    if (key === 'escape') setNutshellOpen(false);
    return;
  }
  if (!help.hidden) {
    if (key === 'escape') setHelpOpen(false);
    return;
  }
  if (!accountPage.hidden) {
    if (key === 'escape') setAccountOpen(false);
    return;
  }
  if (!reader.hidden) {
    if (key === 'escape') closeReader();
    return;
  }
  if (!library.hidden) {
    if (key === 'escape') setLibraryOpen(false);
    return;
  }
  if (!map.hidden) {
    if (key === 'escape') setMapOpen(false);
    return;
  }
  // Ctrl on Windows and Linux, Cmd on macOS.
  const shortcut = event.ctrlKey || event.metaKey;

  if (shortcut && key === 'z' && !event.shiftKey) {
    event.preventDefault();
    undo();
  } else if (shortcut && key === 'c') {
    // Let the browser copy any text selected in the drawer.
    if (window.getSelection()?.toString()) return;
    if (copySelectedComponent()) event.preventDefault();
  } else if (shortcut && key === 'v') {
    if (!copied) return;
    event.preventDefault();
    pasteComponent();
  } else if (key === 'escape') {
    setMenuOpen(false);
    shortcuts.open = false;
    setGroupMode(false);
    setSelectMode(false);
    setSketchMode(false);
    picked.clear();
    scene.marquee = null;
    scene.draft = null;
    scene.selection = null;
    gesture = { type: 'idle' };
  } else if (key === 'delete' || key === 'backspace') {
    deleteSelection();
  } else if (key === 'f' && !shortcut && !event.altKey) {
    fitToDesign();
  } else if (event.key === '?') {
    setHelpOpen(true);
  }
});

function deleteSelection(): void {
  if (picked.size > 0) {
    undoHistory.record(design);
    const count = picked.size;
    for (const id of picked) design.removeNode(id);
    picked.clear();
    showToast(`Deleted ${count} components`, { undo: true });
    return;
  }
  const selection = scene.selection;
  if (!selection) return;
  undoHistory.record(design);
  if (selection.type === 'node') design.removeNode(selection.id);
  else if (selection.type === 'cable') design.removeCable(selection.id);
  else design.removeGroup(Number(selection.id));
  scene.selection = null;
}

function copySelectedComponent(): boolean {
  if (scene.selection?.type !== 'node') return false;
  const { kind, label, users, copies, x, y } = design.getNode(
    scene.selection.id,
  );
  copied = { kind, label, users, copies, x, y };
  return true;
}

function pasteComponent(): void {
  if (!copied) return;
  // Move the stored copy too, so repeated pastes fan out in a diagonal.
  copied.x += PASTE_OFFSET;
  copied.y += PASTE_OFFSET;
  undoHistory.record(design);
  const position = { x: copied.x, y: copied.y };
  const node = design.addNode(copied.kind, position, copied.label);
  if (copied.users !== undefined) design.setUsers(node.id, copied.users);
  if (copied.copies !== undefined) design.setCopies(node.id, copied.copies);
  scene.selection = { type: 'node', id: node.id };
}

function undo(): void {
  if (!undoHistory.undo(design)) return;
  hideToast();
  scene.draft = null;
  gesture = { type: 'idle' };
  forgetMissingSelection();
}

/** Lets go of a selection whose part has gone (undone, synced, replaced). */
function forgetMissingSelection(): void {
  const selection = scene.selection;
  if (!selection) return;
  const stillThere =
    selection.type === 'node'
      ? design.nodes.some((node) => node.id === selection.id)
      : selection.type === 'group'
        ? Number(selection.id) < design.groups.length
        : design.cables.some((cable) => cable.id === selection.id);
  if (!stillThere) scene.selection = null;
}

function updateHover(): void {
  const port = portAt(design.nodes, pointer);
  scene.hoveredPort = port;
  scene.hoveredNodeId = port?.nodeId ?? design.nodeAt(pointer)?.id ?? null;
  const overCableEnd =
    !scene.hoveredNodeId && design.cableEndAt(pointer) !== null;
  const groupIndex =
    gesture.type === 'moving-group'
      ? gesture.index
      : !scene.hoveredNodeId && !overCableEnd
        ? design.groupHandleAt(pointer)
        : -1;
  scene.hoveredGroup = groupIndex >= 0 ? groupIndex : null;
  const grabbable =
    scene.hoveredNodeId !== null || overCableEnd || groupIndex >= 0;
  const reach = (GROUP_CORNER_RADIUS * 2) / scene.camera.scale;
  const overCorner =
    gesture.type === 'resizing-group' ||
    (scene.resizingGroup !== null &&
      design.groupCornerAt(scene.resizingGroup, pointer, reach) !== null);
  canvas.style.cursor = overCorner
    ? 'nwse-resize'
    : cursorFor(port !== null, grabbable);
}

function cursorFor(overPort: boolean, grabbable: boolean): string {
  if (groupMode || selectMode || gesture.type === 'drawing-cable' || overPort) {
    return 'crosshair';
  }
  if (gesture.type !== 'idle') return 'grabbing';
  return grabbable ? 'grab' : 'default';
}

/**
 * The day on the board: the worst day pushes designs the way real rushes
 * do, a spike multiplies the traffic, and components can be taken down.
 */
function scenario(): Scenario {
  const day = worstToggle.checked ? WORST_DAY : AVERAGE_DAY;
  // Forget components that are gone (deleted, or undone away).
  for (const id of down) {
    if (!design.nodes.some((node) => node.id === id)) down.delete(id);
  }
  const spike = spikeToggle.checked ? SPIKE_TIMES : 1;
  return { ...day, peak: day.peak * spike, down };
}

flowToggle.checked = scene.flow.enabled;
flowToggle.addEventListener('change', () => {
  scene.flow.enabled = flowToggle.checked;
});

/** Shown for a selected cable, unless it is being dragged or labelled. */
function syncCableToolbar(): void {
  const selection = scene.selection;
  const busy = gesture.type !== 'idle' || !labelInput.hidden;
  const cableId =
    selection?.type === 'cable' && !busy && isWheelOpen() ? selection.id : null;
  cableToolbar.show(cableId, pressOnScreen());
}

/** What the dots need: the routes, the load and how long each cable takes. */
function trafficWorld(load: NonNullable<typeof scene.load>): TrafficWorld {
  return {
    design,
    routes: requestRoutes(design),
    live: requestRoutes(design, down),
    load,
    down,
    scenario: scenario(),
    travelSeconds: (from, to) => {
      const cable = design.cables.find(
        (c) =>
          (c.from.nodeId === from && c.to.nodeId === to) ||
          (c.from.nodeId === to && c.to.nodeId === from),
      );
      return travelSecondsFor(cable ? polylineLength(cable.rope.points) : 200);
    },
  };
}

/** Moves the dots on, and keeps the play, scale and follow panel current. */
function syncTraffic(seconds: number): void {
  const clients = design.nodes.filter((node) => node.kind === 'client');
  trafficPanel.hidden = scene.load === null || design.nodes.length === 0;
  if (!scene.load || clients.length === 0) {
    scene.traffic = null;
    if (traffic.count > 0 || traffic.followed) traffic.clear();
    return;
  }
  const world = trafficWorld(scene.load);
  traffic.tick(seconds, world);
  if (traffic.playing) scene.trafficTime += seconds * traffic.speed;
  scene.traffic = traffic.dots(world);

  const busiest = Math.max(
    ...clients.map((c) => requestsFrom(c, world.scenario)),
  );
  const perDot = busiest / dotsPerSecond(busiest);
  setText(
    trafficScale,
    perDot < 1
      ? 'Light traffic: dots come more often than requests really do.'
      : perDot < 1.5
        ? 'Each dot is about one request.'
        : `Each dot stands for about ${formatRequests(perDot)} requests.`,
  );
  syncTrace(world);
}

function syncTrace(world: TrafficWorld): void {
  const followed = traffic.followed;
  const key = !followed ? '' : `${followed.trip.from}:${followed.ended}`;
  const following = key !== '' || traceShowing === 'asked';
  trafficTrace.hidden = !following;
  trafficFollow.ariaPressed = String(following);
  if (key === traceShowing || (!followed && traceShowing === 'asked')) return;
  traceShowing = key;
  if (!followed) return;
  const nameOf = (id: string) => {
    const node = design.nodes.find((candidate) => candidate.id === id);
    return node ? (node.label ?? findKind(node.kind).label) : 'a removed part';
  };
  if (!followed.ended) {
    renderWaiting(trafficTrace, nameOf(followed.trip.from), stopFollowing);
    return;
  }
  const latency = computeLatency(design, world.load, world.scenario).get(
    followed.trip.from,
  );
  renderTrace(trafficTrace, {
    trip: followed.trip,
    report: tripReport(world, followed.trip),
    nameOf,
    p50Ms: latency?.p50Ms ?? null,
    p99Ms: latency?.p99Ms ?? null,
    onAnother: followOne,
    onStop: stopFollowing,
  });
}

function followOne(): void {
  traffic.follow();
  traceShowing = 'asked';
  trafficTrace.hidden = false;
  renderWaiting(trafficTrace, 'the busiest users', stopFollowing);
}

function stopFollowing(): void {
  traffic.stopFollowing();
  traceShowing = '';
  trafficTrace.hidden = true;
}

function showPlaying(): void {
  setText(trafficPlay, traffic.playing ? '⏸' : '▶');
  trafficPlay.ariaLabel = traffic.playing ? 'Pause' : 'Play';
  trafficStep.toggleAttribute('disabled', traffic.playing);
}
trafficPlay.addEventListener('click', () => {
  traffic.playing = !traffic.playing;
  showPlaying();
});
trafficStep.addEventListener('click', () => {
  if (!scene.load) return;
  traffic.step(trafficWorld(scene.load));
  scene.trafficTime += STEP_SECONDS;
});
trafficSpeed.addEventListener('change', () => {
  traffic.speed = Number(trafficSpeed.value);
});
trafficFollow.addEventListener('click', () =>
  traffic.followed || traceShowing === 'asked' ? stopFollowing() : followOne(),
);
showPlaying();

function frame(now: number): void {
  scene.time = now / 1000;
  const seconds = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
  lastFrame = now;
  forgetMissingSelection();
  design.step();
  if (scene.draft) {
    const { from, snap, rope } = scene.draft;
    const end = snap ? design.portPoint(snap) : pointer;
    stepRope(rope, design.portPoint(from), end);
  }
  // Load follows the "Show traffic" toggle: both are about traffic.
  scene.load = scene.flow.enabled ? computeLoad(design, scenario()) : null;
  legendWorst.hidden = !worstToggle.checked;
  legendSpike.hidden = !spikeToggle.checked;
  // The dots and the legend explain what traffic looks like.
  syncTraffic(seconds);
  forgetInfoOnceDeselected();
  syncFlowPanel();
  syncDrawer();
  labelEditor.follow();
  syncCableToolbar();
  syncUsersPicker();
  syncCopiesPicker();
  // Before the wheel, which makes room above the chip.
  syncStatusChip();
  syncNodeToolbar();
  syncPickedBar();
  forgetResizeOnceDeselected();
  syncGroupToolbar();
  // Nothing to clear on a blank board that is already showing.
  blankBoardButton.hidden = !currentTemplate && design.nodes.length === 0;
  backToNutshellButton.hidden = !nutshellReturnRow;
  scene.visible = visibleBoardSize();
  render(ctx, scene, boardSize());
  requestAnimationFrame(frame);
}

resize();

const GUEST_HINT_KEY = 'sdp:guest-hint';
const GUEST_HINT_AFTER_MS = 20_000;

/** Where your notes, rules and progress stand: synced, or only here. */
function showDataStatus(): void {
  const status = syncState();
  const account = currentAccount();
  dataStatus.textContent =
    status.state === 'synced'
      ? `Synced to ${account} at ${new Date(status.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
      : status.state === 'syncing'
        ? 'Syncing…'
        : status.state === 'signed-out'
          ? 'Saved in this browser only. Sign in to sync across your devices.'
          : 'Saved in this browser only: no server to sync with right now.';
  setText(accountOpenButton, account ? account : 'Sign in');
  accountOpenButton.title = account ? 'Your account' : 'Sign in to sync';
  // Once, a little after a guest first arrives (not over the first screen):
  // progress stays in this browser.
  if (status.state === 'signed-out' && !localStorage.getItem(GUEST_HINT_KEY)) {
    localStorage.setItem(GUEST_HINT_KEY, 'shown');
    window.setTimeout(() => {
      if (toastShowing() || currentAccount()) return;
      showToast(
        'Your progress is saved in this browser. Sign in (top of the sidebar) to sync it across devices.',
      );
    }, GUEST_HINT_AFTER_MS);
  }
}
/**
 * Another device changed the board on screen: shown here too, unless it was
 * changed here since the last save (then the newer change here wins).
 */
function takeSyncedBoard(): void {
  const key = ownerKey();
  if (!key || boardText(toTemplate(design)) !== savedText) return;
  const kept = readItem<SavedBoard>(key);
  if (!kept || boardText(kept.board) === savedText) return;
  loadBoard(kept.board);
  savedText = boardText(toTemplate(design));
}

watch((arrived) => {
  showDataStatus();
  if (arrived) {
    takeSyncedBoard();
    showDesigns();
  }
  if (
    !accountPage.hidden &&
    !accountBusy &&
    currentAccount() !== accountShownFor
  ) {
    showAccountPage();
  }
  if (arrived && !!examNow() !== document.body.classList.contains('exam-on')) {
    void resumeExam();
  }
  if (arrived && !map.hidden) void showMap();
  // Another device's notes or steps: show them, unless you're typing here.
  if (arrived && !drawer.contains(document.activeElement)) {
    drawerShowing = '';
    syncDrawer();
  }
});
showDataStatus();
// Before syncing starts, so a last change is saved before it's sent.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) autosave();
});
window.addEventListener('pagehide', autosave);
startSyncing();

/** An exam left running (a reload, another device) carries on. */
async function resumeExam(): Promise<void> {
  const exam = examNow();
  // Submitted or ended on another device: this board is the question's now.
  if (!exam && owner.type === 'exam') {
    const kept = examBoardToQuestion(owner.id, 'Exam');
    if (kept) showToast(`Your practice board is in My designs as “${kept}”.`);
  }
  if (
    exam &&
    (currentReading?.type !== 'reading' ||
      currentReading.reading.id !== exam.readingId)
  ) {
    await openReading({ url: exam.readingUrl, title: exam.title });
  }
  // The exam's board, as it was when the page was left.
  if (exam && !(owner.type === 'exam' && owner.id === exam.readingId)) {
    leaveBoard();
    const saved = readItem<SavedBoard>(examBoardKey(exam.readingId));
    if (saved) loadBoard(saved.board);
    else design.clear();
    takeBoard({ type: 'exam', id: exam.readingId });
    presentBoard('#');
  }
  applyExamMode();
}
if (examNow()) void resumeExam();

const startHash = decodeURIComponent(location.hash.slice(1));
const startDesign = startHash.startsWith('design:')
  ? startHash.slice('design:'.length)
  : null;
if (startDesign && readItem(designKey(startDesign))) openDesign(startDesign);
else if (isLessonBoard(startHash)) openTemplate(startHash);
else openScratch({ quiet: startHash.startsWith('q:') });
// The landing page links straight to these.
if (startHash.startsWith('q:')) void openQuestionById(startHash.slice(2));
if (startHash === 'nutshell') setNutshellOpen(true);
if (startHash === 'map') setMapOpen(true);
if (startHash === 'library') setLibraryOpen(true);
if (startHash === 'help') setHelpOpen(true);
if (startHash === 'account') setAccountOpen(true);
requestAnimationFrame(frame);
