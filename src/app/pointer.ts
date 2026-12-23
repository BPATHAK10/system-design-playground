/**
 * Mouse, finger and Apple Pencil on the board: picking, moving, cabling,
 * groups, box selection, sketching, pinch to zoom, and keeping a palm that
 * lands first from counting.
 */
import {
  canvas,
  design,
  picked,
  scene,
  session,
  undoHistory,
} from './state.ts';
import { type Point, rectBetween } from '../model/geometry.ts';
import { createSketchTools } from './sketch.ts';
import { setText } from '../ui/dom.ts';
import { deleteSelection } from './keyboard.ts';
import { tidyUp } from '../model/layout.ts';
import { fitToDesign, toWorld } from './view.ts';
import { showToast } from './toast.ts';
import { editCableLabel, editGroupName } from './wheels.ts';
import { type PortRef } from '../model/design.ts';
import { findSnapTarget, portAt } from '../board/snap.ts';
import { type CableDraft, GROUP_CORNER_RADIUS } from '../board/render.ts';
import { createRope, reverseRope } from '../model/rope.ts';
import { zoomAt } from '../board/camera.ts';
import { setInfoOpen } from './drawer.ts';
import { adviseOnCable } from './panels.ts';
import { DRAG_FORMAT } from '../ui/palette.ts';

const tidyUpButton = document.querySelector<HTMLElement>('#tidy-up')!;
const addGroupButton = document.querySelector<HTMLElement>('#add-group')!;
const selectBoxButton = document.querySelector<HTMLElement>('#select-box')!;
const pickedBar = document.querySelector<HTMLElement>('#picked-bar')!;
const pickedCount = document.querySelector<HTMLElement>('#picked-count')!;
// A tap, rather than a drag, places a group this big.
const DEFAULT_GROUP_SIZE = { width: 420, height: 280 };
// Drags smaller than this count as a tap when drawing a group.
const MIN_GROUP_SIZE = 60;
// Holding still on a cable this long (touch screens) opens its label field.
const LONG_PRESS_MS = 500;
// Pointer travel (screen pixels) that turns a press into a drag.
const DRAG_SLOP = 6;
// Touches this soon after the Pencil lifts are taken for a resting palm.
const PALM_MS = 500;
// A finger is wider than a mouse pointer or a Pencil tip.
const TOUCH_PORT_REACH = 24;
// Select mode: a drag on empty board draws a box (touch screens have no Shift).
let selectMode = false;
// Sketch mode: the Pencil (or mouse, or a finger on a screen with no Pencil)
// draws freehand over the board; the eraser rubs strokes out.
// Once a Pencil has touched the board, fingers only pan, pinch and tap, as
// with iPadOS's "Only draw with Apple Pencil". Touches while the Pencil is
// down, or just after, are a resting palm, and are ignored.
let penSeen = false;
let penDown = false;
let penLiftedAt = -Infinity;
const ignoredPointers = new Set<number>();
// Every pointer pressed on the board, by id, in client pixels, so a
// second finger turns the press into a pinch.
const activePointers = new Map<number, Point>();
let longPress: { timer: number; start: Point } | null = null;
// While on, pressing the board draws a new group instead.
let groupMode = false;

/** In group mode the next press on the board draws a group. */
export function setGroupMode(on: boolean): void {
  groupMode = on;
  addGroupButton.ariaPressed = String(on);
  if (on) setSelectMode(false);
  if (!on) scene.groupDraft = null;
}
addGroupButton.addEventListener('click', () => setGroupMode(!groupMode));

export function setSelectMode(on: boolean): void {
  selectMode = on;
  selectBoxButton.ariaPressed = String(on);
  if (on) setGroupMode(false);
}
selectBoxButton.addEventListener('click', () => setSelectMode(!selectMode));

export const sketch = createSketchTools({
  design,
  scene,
  record: () => undoHistory.record(design),
  onTurnOn: () => {
    setGroupMode(false);
    setSelectMode(false);
    scene.selection = null;
    picked.clear();
  },
});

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
export function syncPickedBar(): void {
  for (const id of picked) {
    if (!design.hasNode(id)) picked.delete(id);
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
  editGroupName(design.groups[index].id!);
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
    if (
      session.gesture.type === 'panning' ||
      session.gesture.type === 'pinching'
    ) {
      session.gesture = { type: 'idle' };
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
  session.pointer = toWorld(event);
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (activePointers.size >= 2) return startPinch();

  // With a Pencil about, a finger selects what it taps but only ever pans.
  const fingerOnly = isTouch && penSeen;
  if (sketch.on && !fingerOnly) {
    scene.selection = null;
    picked.clear();
    if (sketch.erasing) {
      const rub = { type: 'erasing' as const, recorded: false };
      session.gesture = rub;
      sketch.erase(session.pointer, rub);
    } else {
      sketch.beginStroke(session.pointer, event);
      session.gesture = { type: 'sketching' };
    }
    return;
  }
  if (fingerOnly) {
    const node = design.nodeAt(session.pointer);
    const cable = node ? null : design.cableAt(session.pointer);
    picked.clear();
    scene.selection = node
      ? { type: 'node', id: node.id }
      : cable
        ? { type: 'cable', id: cable.id }
        : null;
    session.gesture = {
      type: 'panning',
      last: { x: event.clientX, y: event.clientY },
    };
    return;
  }

  if (groupMode) {
    scene.selection = null;
    session.gesture = { type: 'drawing-group', start: session.pointer };
    return;
  }

  const additive = event.shiftKey || event.metaKey || event.ctrlKey;
  const pressedNode = design.nodeAt(session.pointer);
  const reach = isTouch ? TOUCH_PORT_REACH : undefined;
  const onPort = portAt(design.nodes, session.pointer, reach) !== null;
  const onEmpty =
    !pressedNode &&
    !onPort &&
    !design.cableAt(session.pointer) &&
    design.groupHandleAt(session.pointer) < 0;
  // Select mode, Shift, or the Pencil on empty board: drag out a box.
  if (
    onEmpty &&
    (selectMode || event.shiftKey || event.pointerType === 'pen')
  ) {
    session.gesture = {
      type: 'boxing',
      start: session.pointer,
      adding: event.shiftKey,
    };
    scene.marquee = rectBetween(session.pointer, session.pointer);
    return;
  }
  // Shift, Cmd or Ctrl on a component picks it too, or puts it back.
  if (pressedNode && !onPort && additive) {
    if (scene.selection?.type === 'node') picked.add(scene.selection.id);
    if (!picked.delete(pressedNode.id)) picked.add(pressedNode.id);
    settlePicked();
    if (picked.size > 1 && picked.has(pressedNode.id)) {
      session.gesture = {
        type: 'moving-picked',
        last: session.pointer,
        moved: false,
      };
    }
    return;
  }
  // Dragging any of several picked components moves them all.
  if (pressedNode && !onPort && picked.has(pressedNode.id)) {
    session.gesture = {
      type: 'moving-picked',
      last: session.pointer,
      moved: false,
    };
    return;
  }
  picked.clear();

  // Corner handles sit on top of everything while a group is resized.
  if (scene.resizingGroup !== null) {
    const reach = (GROUP_CORNER_RADIUS * 2) / scene.camera.scale;
    const index = scene.resizingGroup;
    const fixedCorner = design.groupCornerAt(index, session.pointer, reach);
    if (fixedCorner) {
      session.gesture = {
        type: 'resizing-group',
        index,
        fixedCorner,
        moved: false,
      };
      return;
    }
  }

  const port = portAt(design.nodes, session.pointer, reach);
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
    session.gesture = { type: 'drawing-cable' };
    return;
  }

  const node = design.nodeAt(session.pointer);
  if (node) {
    design.bringToFront(node.id);
    scene.selection = { type: 'node', id: node.id };
    session.gesture = {
      type: 'moving-node',
      nodeId: node.id,
      grabOffset: {
        x: session.pointer.x - node.x,
        y: session.pointer.y - node.y,
      },
      moved: false,
    };
    return;
  }

  const cable = design.cableAt(session.pointer);
  scene.selection = cable ? { type: 'cable', id: cable.id } : null;
  if (cable) {
    const grabbed = design.cableEndAt(session.pointer);
    if (grabbed) {
      session.gesture = {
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

  const groupIndex = design.groupHandleAt(session.pointer);
  if (groupIndex >= 0) {
    const groupId = design.groups[groupIndex].id!;
    scene.selection = { type: 'group', id: groupId };
    session.gesture = {
      type: 'moving-group',
      index: groupIndex,
      nodeIds: design.nodesTouching(groupIndex).map((node) => node.id),
      last: session.pointer,
      moved: false,
    };
    // Touch screens have no double-click: holding the name renames it.
    longPress = {
      timer: window.setTimeout(() => editGroupName(groupId), LONG_PRESS_MS),
      start: { x: event.clientX, y: event.clientY },
    };
    return;
  }
  session.gesture = {
    type: 'panning',
    last: { x: event.clientX, y: event.clientY },
  };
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
  session.gesture = { type: 'pinching', ...pinchState() };
}

function movePinch(next: { center: Point; distance: number }): void {
  if (session.gesture.type !== 'pinching') return;
  const bounds = canvas.getBoundingClientRect();
  scene.camera.x += next.center.x - session.gesture.center.x;
  scene.camera.y += next.center.y - session.gesture.center.y;
  scene.camera = zoomAt(
    scene.camera,
    { x: next.center.x - bounds.left, y: next.center.y - bounds.top },
    next.distance / session.gesture.distance,
  );
  session.gesture = { type: 'pinching', ...next };
}

/**
 * A finger lifted mid-pinch: keep pinching with the others, or let the
 * one left pan, so the board never jumps or acts on a stray tap.
 */
function liftPinchFinger(): void {
  const [rest] = activePointers.values();
  if (activePointers.size >= 2)
    session.gesture = { type: 'pinching', ...pinchState() };
  else if (rest) session.gesture = { type: 'panning', last: rest };
  else session.gesture = { type: 'idle' };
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
  if (groupIndex >= 0) editGroupName(design.groups[groupIndex].id!);
});

canvas.addEventListener('pointermove', (event) => {
  if (ignoredPointers.has(event.pointerId)) return;
  if (
    session.gesture.type === 'sketching' ||
    session.gesture.type === 'erasing'
  ) {
    // A Pencil sends many points between frames: keep them all, smooth.
    const events = event.getCoalescedEvents?.() ?? [];
    for (const each of events.length > 0 ? events : [event]) {
      const point = toWorld(each);
      if (session.gesture.type === 'erasing')
        sketch.erase(point, session.gesture);
      else sketch.extendStroke(point, each);
    }
    session.pointer = toWorld(event);
    return;
  }
  session.pointer = toWorld(event);
  if (activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  if (session.gesture.type === 'pinching') {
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
  if (session.gesture.type === 'holding-cable-end') {
    const { start, cableId, end } = session.gesture;
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (moved > DRAG_SLOP) unplug(cableId, end);
  }

  switch (session.gesture.type) {
    case 'moving-node':
      // Only a real drag moves it: a click, even a shaky tap, leaves it
      // in place and leaves no empty undo step behind.
      if (!session.gesture.moved && !draggedPastSlop(event)) break;
      if (!session.gesture.moved) undoHistory.record(design);
      session.gesture.moved = true;
      design.moveNode(session.gesture.nodeId, {
        x: session.pointer.x - session.gesture.grabOffset.x,
        y: session.pointer.y - session.gesture.grabOffset.y,
      });
      break;
    case 'resizing-group':
      if (!session.gesture.moved) undoHistory.record(design);
      session.gesture.moved = true;
      design.resizeGroup(
        session.gesture.index,
        session.gesture.fixedCorner,
        session.pointer,
      );
      break;
    case 'drawing-group': {
      const area = rectBetween(session.gesture.start, session.pointer);
      scene.groupDraft = { label: '', ...area };
      break;
    }
    case 'boxing':
      scene.marquee = rectBetween(session.gesture.start, session.pointer);
      break;
    case 'moving-picked': {
      if (!session.gesture.moved && !draggedPastSlop(event)) break;
      if (!session.gesture.moved) undoHistory.record(design);
      session.gesture.moved = true;
      design.moveNodes(picked, {
        x: session.pointer.x - session.gesture.last.x,
        y: session.pointer.y - session.gesture.last.y,
      });
      session.gesture.last = session.pointer;
      break;
    }
    case 'moving-group': {
      if (!session.gesture.moved && !draggedPastSlop(event)) break;
      if (!session.gesture.moved) undoHistory.record(design);
      session.gesture.moved = true;
      const delta = {
        x: session.pointer.x - session.gesture.last.x,
        y: session.pointer.y - session.gesture.last.y,
      };
      design.moveGroup(session.gesture.index, delta, session.gesture.nodeIds);
      session.gesture.last = session.pointer;
      break;
    }
    case 'drawing-cable':
      scene.draft!.snap = findSnapTarget(
        design.nodes,
        session.pointer,
        canPlugInto(scene.draft!.from),
      );
      break;
    case 'panning':
      scene.camera.x += event.clientX - session.gesture.last.x;
      scene.camera.y += event.clientY - session.gesture.last.y;
      session.gesture.last = { x: event.clientX, y: event.clientY };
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
  if (session.gesture.type === 'pinching') return liftPinchFinger();
  cancelLongPress();
  if (session.gesture.type === 'drawing-group')
    finishGroup(session.gesture.start, session.pointer);
  if (session.gesture.type === 'sketching') {
    // A tap leaves a dot: the same point twice.
    const stroke = design.sketches.at(-1);
    if (stroke && stroke.points.length === 3) {
      stroke.points.push(...stroke.points);
    }
  }
  if (session.gesture.type === 'boxing') {
    finishBox(session.gesture.start, session.pointer, session.gesture.adding);
  }
  const draft = scene.draft;
  if (
    session.gesture.type === 'drawing-cable' &&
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
  session.gesture = { type: 'idle' };
  updateHover();
});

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
  session.gesture = { type: 'drawing-cable' };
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
  if (
    session.gesture.type === 'pinching' ||
    ignoredPointers.has(event.pointerId)
  ) {
    return;
  }
  pressStart = { x: event.clientX, y: event.clientY };
  // Ports, corners and drawing select nothing to open a wheel for.
  pressedItem =
    session.gesture.type.startsWith('drawing') ||
    session.gesture.type === 'resizing-group'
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
export function isWheelOpen(): boolean {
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
  if (session.gesture.type === 'pinching') return liftPinchFinger();
  cancelLongPress();
  // The system took the touch (an iPad gesture): a cable pulled out goes
  // back where it was, rather than being deleted.
  if (scene.draft?.unplugged) undoHistory.undo(design);
  scene.draft = null;
  scene.groupDraft = null;
  scene.marquee = null;
  pressStart = null;
  session.gesture = { type: 'idle' };
});

// Safari zooms the whole page on a pinch unless told not to.
canvas.addEventListener('gesturestart', (event) => event.preventDefault());

canvas.addEventListener('pointerleave', () => {
  if (session.gesture.type !== 'idle') return;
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

function updateHover(): void {
  const port = portAt(design.nodes, session.pointer);
  scene.hoveredPort = port;
  scene.hoveredNodeId =
    port?.nodeId ?? design.nodeAt(session.pointer)?.id ?? null;
  const overCableEnd =
    !scene.hoveredNodeId && design.cableEndAt(session.pointer) !== null;
  const groupIndex =
    session.gesture.type === 'moving-group'
      ? session.gesture.index
      : !scene.hoveredNodeId && !overCableEnd
        ? design.groupHandleAt(session.pointer)
        : -1;
  scene.hoveredGroup = groupIndex >= 0 ? groupIndex : null;
  const grabbable =
    scene.hoveredNodeId !== null || overCableEnd || groupIndex >= 0;
  const reach = (GROUP_CORNER_RADIUS * 2) / scene.camera.scale;
  const overCorner =
    session.gesture.type === 'resizing-group' ||
    (scene.resizingGroup !== null &&
      design.groupCornerAt(scene.resizingGroup, session.pointer, reach) !==
        null);
  canvas.style.cursor = overCorner
    ? 'nwse-resize'
    : cursorFor(port !== null, grabbable);
}

function cursorFor(overPort: boolean, grabbable: boolean): string {
  if (
    groupMode ||
    selectMode ||
    session.gesture.type === 'drawing-cable' ||
    overPort
  ) {
    return 'crosshair';
  }
  if (session.gesture.type !== 'idle') return 'grabbing';
  return grabbable ? 'grab' : 'default';
}
