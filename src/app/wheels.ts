/**
 * What opens over a selected part or group: its wheel of actions, the users
 * and copies pickers, the status chip, name and label editing, and the cable
 * toolbar.
 */
import { createWheelPlacement, layoutRadialMenu } from '../ui/radialMenu.ts';
import { type Point } from '../model/geometry.ts';
import { createLabelEditor } from '../ui/labelEditor.ts';
import { worldToScreen } from '../board/camera.ts';
import { design, down, scene, session, undoHistory } from './state.ts';
import { copiesOf, GROUP_HANDLE_HEIGHT, NODE_HEIGHT } from '../model/design.ts';
import { createCableToolbar } from '../ui/cableToolbar.ts';
import {
  copySelectedComponent,
  deleteSelection,
  pasteComponent,
} from './keyboard.ts';
import { needsFix, toggleDrawer } from './drawer.ts';
import { toWorld } from './view.ts';
import { isWheelOpen } from './pointer.ts';
import { setText } from '../ui/dom.ts';
import {
  COPY_LEVELS,
  describeUsers,
  USER_LEVELS,
  usersOf,
} from '../simulation/load.ts';
import { describeStatus } from '../simulation/status.ts';
import { findKind } from '../content/components.ts';
import { scenario } from './panels.ts';

const downButton = document.querySelector<HTMLElement>(
  '#node-toolbar [data-action="down"]',
)!;
const labelInput = document.querySelector<HTMLInputElement>('#label-editor')!;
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
const cableToolbarElement =
  document.querySelector<HTMLElement>('#cable-toolbar')!;
// Room between the status chip and the wheel above it: the widest fans
// reach about this far below their centre.
const WHEEL_ABOVE_STATUS = 30;
// Where the pointer last pressed on the board (world units), so a wheel
// opens clear of it. Presses elsewhere, like the sidebar, don't count.
let lastPress: Point | null = null;

export const labelEditor = createLabelEditor({
  input: labelInput,
  toScreen: (world) => worldToScreen(scene.camera, world),
});

export function editCableLabel(cableId: string): void {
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
export function editGroupName(groupId: string): void {
  // Looked up each time: groups before it may come and go meanwhile.
  const current = () => design.groups[design.groupIndexOf(groupId)];
  const start = current();
  if (!start) return;
  labelEditor.open({
    text: start.label,
    placeholder: 'Name this group',
    position: () => {
      const group = current();
      // The field is centred, so half its width (100) lines it up left.
      return group
        ? { x: group.x + 114, y: group.y + GROUP_HANDLE_HEIGHT / 2 }
        : null;
    },
    save: (name) => {
      const group = current();
      const trimmed = name.trim();
      // A group always keeps a name, so its title strip can be grabbed.
      if (!group || !trimmed || trimmed === group.label) return;
      undoHistory.record(design);
      design.renameGroup(design.groupIndexOf(groupId), trimmed);
    },
  });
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

nodeToolbar.addEventListener('click', (event) => {
  const action = (event.target as HTMLElement).closest<HTMLElement>(
    '[data-action]',
  )?.dataset.action;
  const selection = scene.selection;
  if (selection?.type !== 'node') return;
  if (action === 'users') session.usersPickerFor = selection.id;
  if (action === 'copies') session.copiesPickerFor = selection.id;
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
  if (action === 'rename') editGroupName(design.groups[index].id!);
  if (action === 'resize') {
    scene.resizingGroup = scene.resizingGroup === index ? null : index;
  }
  if (action === 'delete') deleteSelection();
});

/** Where the selected group is now, if a group is selected. */
function selectedGroup(): number | null {
  const selection = scene.selection;
  if (selection?.type !== 'group') return null;
  const index = design.groupIndexOf(selection.id);
  return index >= 0 ? index : null;
}

/** Resize handles belong to the selected group; selecting else hides them. */
export function forgetResizeOnceDeselected(): void {
  if (scene.resizingGroup !== selectedGroup()) scene.resizingGroup = null;
}

/** Fans the group's options out above its name while it sits still. */
export function syncGroupToolbar(): void {
  const index = selectedGroup();
  const group = index === null ? undefined : design.groups[index];
  const show =
    group !== undefined && session.gesture.type === 'idle' && isWheelOpen();
  groupToolbar.hidden = !show;
  if (!show) {
    placeGroupWheel(null, { x: 0, y: 0 }, null);
    return;
  }
  // Over the name, which sits at the left of the title strip.
  const name = { x: group.x + Math.min(100, group.width / 2), y: group.y - 6 };
  const target = worldToScreen(scene.camera, name);
  const { x, y } = placeGroupWheel(group.id!, target, pressOnScreen());
  groupToolbar.style.left = `${x}px`;
  groupToolbar.style.top = `${y}px`;
  resizeButton.ariaPressed = String(scene.resizingGroup === index);
}

/** Fans the component's options out above it while it sits still. */
export function syncNodeToolbar(): void {
  const selection = scene.selection;
  const show =
    selection?.type === 'node' &&
    session.gesture.type === 'idle' &&
    isWheelOpen() &&
    session.usersPickerFor === null &&
    session.copiesPickerFor === null;
  nodeToolbar.hidden = !show;
  if (!show) {
    placeNodeWheel(null, { x: 0, y: 0 }, null);
    return;
  }
  const node = design.getNode(selection.id);
  // Only clients have users, and only struggling things need a fix, so
  // only their wheels offer those options.
  const fixOpen =
    session.drawerRequest?.nodeId === node.id &&
    session.drawerRequest.view === 'fix';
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
    session.drawerRequest?.nodeId === node.id &&
      session.drawerRequest.view === 'info',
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
  if (!option || !session.usersPickerFor) return;
  const users = Number(option.dataset.users);
  if (usersOf(design.getNode(session.usersPickerFor)) !== users) {
    undoHistory.record(design);
    design.setUsers(session.usersPickerFor, users);
  }
  // Done: back to the board, to watch what the new traffic does.
  session.usersPickerFor = null;
  scene.openWheel = null;
});

/** How the selected component is doing, in two lines just above it. */
export function syncStatusChip(): void {
  const selection = scene.selection;
  const node = selection?.type === 'node' ? design.getNode(selection.id) : null;
  const load = scene.load;
  statusChip.hidden =
    !node ||
    !load ||
    session.usersPickerFor !== null ||
    session.copiesPickerFor !== null;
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

/** Shows the picker above its client while that client stays selected. */
export function syncUsersPicker(): void {
  const selection = scene.selection;
  const stillSelected =
    selection?.type === 'node' && selection.id === session.usersPickerFor;
  if (
    !stillSelected ||
    !session.usersPickerFor ||
    !design.hasNode(session.usersPickerFor)
  ) {
    session.usersPickerFor = null;
  }
  usersPicker.hidden = session.usersPickerFor === null;
  if (session.usersPickerFor === null) return;
  const node = design.getNode(session.usersPickerFor);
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
  if (!option || !session.copiesPickerFor) return;
  const copies = Number(option.dataset.copies);
  if (copiesOf(design.getNode(session.copiesPickerFor)) !== copies) {
    undoHistory.record(design);
    design.setCopies(session.copiesPickerFor, copies);
  }
  session.copiesPickerFor = null;
  scene.openWheel = null;
});

/** The copies picker sits above its component, like the users picker. */
export function syncCopiesPicker(): void {
  const selection = scene.selection;
  const stillSelected =
    selection?.type === 'node' && selection.id === session.copiesPickerFor;
  if (
    !stillSelected ||
    !session.copiesPickerFor ||
    !design.hasNode(session.copiesPickerFor)
  ) {
    session.copiesPickerFor = null;
  }
  copiesPicker.hidden = session.copiesPickerFor === null;
  if (session.copiesPickerFor === null) return;
  const node = design.getNode(session.copiesPickerFor);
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

/** Shown for a selected cable, unless it is being dragged or labelled. */
export function syncCableToolbar(): void {
  const selection = scene.selection;
  const busy = session.gesture.type !== 'idle' || !labelInput.hidden;
  const cableId =
    selection?.type === 'cable' && !busy && isWheelOpen() ? selection.id : null;
  cableToolbar.show(cableId, pressOnScreen());
}
