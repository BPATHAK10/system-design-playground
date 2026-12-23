/**
 * The board's size on screen, the part the drawer leaves uncovered, zooming,
 * and fitting the design in view.
 */
import { canvas, design, scene, undoHistory } from './state.ts';
import { fitCamera, screenToWorld, zoomAt } from '../board/camera.ts';
import { drawer } from './drawer.ts';
import { bottomSheet } from './layout.ts';
import { type Point } from '../model/geometry.ts';

// The drawer's gap from the board's right edge, and the same again beside it.
const DRAWER_MARGIN = 32;
// Gap between the drawer and the bottom of the board on phones.
const DRAWER_GAP = 8;
// Each tap on a zoom button zooms this much.
const ZOOM_STEP = 1.25;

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

export function fitToDesign(): void {
  const bounds = design.bounds();
  if (!bounds) {
    scene.camera = { x: 0, y: 0, scale: 1 };
    return;
  }
  scene.camera = fitCamera(bounds, visibleBoardSize(), 48);
}

/**
 * The part of the board the drawer leaves uncovered: it sits on the right,
 * or along the bottom on phones (where the menu button shows).
 */
export function visibleBoardSize(): { width: number; height: number } {
  const { width, height } = boardSize();
  if (drawer.hidden) return { width, height };
  return bottomSheet.matches
    ? { width, height: height - drawer.offsetHeight - DRAWER_GAP }
    : { width: width - drawerWidth() - DRAWER_MARGIN, height };
}

/** Side by side, even while a reading is full screen. */
function drawerWidth(): number {
  const root = document.documentElement;
  return parseFloat(getComputedStyle(root).getPropertyValue('--drawer-width'));
}

export function boardSize() {
  return {
    width: canvas.clientWidth,
    height: canvas.clientHeight,
    pixelRatio: window.devicePixelRatio || 1,
  };
}

export function resize(): void {
  const { width, height, pixelRatio } = boardSize();
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
}
new ResizeObserver(resize).observe(canvas);

export function toWorld(event: MouseEvent): Point {
  const bounds = canvas.getBoundingClientRect();
  const screenPoint = {
    x: event.clientX - bounds.left,
    y: event.clientY - bounds.top,
  };
  return screenToWorld(scene.camera, screenPoint);
}

export function addAtViewCenter(kindId: string): void {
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
