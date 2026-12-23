/**
 * Starts the playground: wires the parts in src/app together, opens the
 * board the address asks for, and draws a frame on every screen refresh.
 */
import { renderPalette } from './ui/palette.ts';
import {
  accountPage,
  backToNutshellButton,
  closePages,
  map,
  setAccountOpen,
  setHelpOpen,
  setLibraryOpen,
  setMapOpen,
  setNutshellOpen,
  showMap,
} from './app/pages.ts';
import {
  addAtViewCenter,
  boardSize,
  fitToDesign,
  resize,
  visibleBoardSize,
} from './app/view.ts';
import {
  autosave,
  blankBoardButton,
  fillTemplateSelect,
  isLessonBoard,
  openDesign,
  openScratch,
  openTemplate,
  showImportedBoard,
  takeSyncedBoard,
} from './app/boards.ts';
import { renderNutshell } from './ui/nutshell.ts';
import { setUpFiles } from './app/files.ts';
import { ctx, design, down, scene, session } from './app/state.ts';
import { boardToPng } from './board/exportImage.ts';
import { setMenuOpen } from './app/layout.ts';
import { onToastUndo } from './app/toast.ts';
import { forgetMissingSelection, undo } from './app/keyboard.ts';
import { stepRope } from './model/rope.ts';
import { computeLoad } from './simulation/load.ts';
import {
  legendSpike,
  legendWorst,
  scenario,
  spikeToggle,
  syncFlowPanel,
  trafficPanel,
  worstToggle,
} from './app/panels.ts';
import { drawer, forgetInfoOnceDeselected, syncDrawer } from './app/drawer.ts';
import {
  forgetResizeOnceDeselected,
  labelEditor,
  syncCableToolbar,
  syncCopiesPicker,
  syncGroupToolbar,
  syncNodeToolbar,
  syncStatusChip,
  syncUsersPicker,
} from './app/wheels.ts';
import { syncPickedBar } from './app/pointer.ts';
import { render } from './board/render.ts';
import {
  currentAccount,
  readItem,
  startSyncing,
  watch,
} from './ui/userStore.ts';
import { showAccountPage, showDataStatus } from './app/account.ts';
import { showDesigns } from './app/designs.ts';
import { examNow, restoreExamAnswers, resumeExam } from './app/exam.ts';
import { designKey } from './model/myDesigns.ts';
import { openQuestionById } from './app/questions.ts';

const palette = document.querySelector<HTMLElement>('#palette')!;
let lastFrame = 0;

restoreExamAnswers();

renderPalette(palette, (kindId) => {
  closePages();
  addAtViewCenter(kindId);
});
fillTemplateSelect();
renderNutshell(document.querySelector('#nutshell-content')!, (id, row) => {
  session.nutshellReturnRow = row;
  // A real history step, so the browser's Back button returns here too.
  history.pushState(null, '', `#${id}`);
  setNutshellOpen(false);
  openTemplate(id);
});

setUpFiles({
  design,
  boardName: () => session.currentTemplate?.id ?? 'my-board',
  png: () => boardToPng(design, scene.flow, scene.load, down),
  showImportedBoard,
  beforeImport: () => setMenuOpen(false),
});

onToastUndo(() => {
  undo();
  fitToDesign();
});

function frame(now: number): void {
  scene.time = now / 1000;
  const seconds = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0;
  lastFrame = now;
  forgetMissingSelection();
  design.step();
  if (scene.draft) {
    const { from, snap, rope } = scene.draft;
    const end = snap ? design.portPoint(snap) : session.pointer;
    stepRope(rope, design.portPoint(from), end);
  }
  // Load follows the "Show traffic" toggle: both are about traffic.
  scene.load = scene.flow.enabled ? computeLoad(design, scenario()) : null;
  legendWorst.hidden = !worstToggle.checked;
  legendSpike.hidden = !spikeToggle.checked;
  // The dots and the legend explain what traffic looks like.
  trafficPanel.sync(seconds);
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
  blankBoardButton.hidden =
    !session.currentTemplate && design.nodes.length === 0;
  backToNutshellButton.hidden = !session.nutshellReturnRow;
  scene.visible = visibleBoardSize();
  render(ctx, scene, boardSize());
  requestAnimationFrame(frame);
}

resize();

watch((arrived) => {
  showDataStatus();
  if (arrived) {
    takeSyncedBoard();
    showDesigns();
  }
  if (
    !accountPage.hidden &&
    !session.accountBusy &&
    currentAccount() !== session.accountShownFor
  ) {
    showAccountPage();
  }
  if (arrived && !!examNow() !== document.body.classList.contains('exam-on')) {
    void resumeExam();
  }
  if (arrived && !map.hidden) void showMap();
  // Another device's notes or steps: show them, unless you're typing here.
  if (arrived && !drawer.contains(document.activeElement)) {
    session.drawerShowing = '';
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
