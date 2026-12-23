import type { Scene } from '../board/render.ts';
import type { Point } from '../model/geometry.ts';
import type { Design } from '../model/design.ts';
import { showToast } from './toast.ts';

/**
 * Sketching over the board: freehand strokes with the Pencil, a mouse or a
 * finger, thicker when pressed harder, in four colours, with an eraser.
 */
const COLORS = ['#e0e0e0', '#ffb454', '#ff7a90', '#8fe3ff'];
const WIDTH = 3;

const sketchButton = document.querySelector<HTMLElement>('#sketch')!;
const sketchBar = document.querySelector<HTMLElement>('#sketch-bar')!;

export interface SketchTools {
  readonly on: boolean;
  /** Whether a press rubs out rather than draws. */
  readonly erasing: boolean;
  set(on: boolean): void;
  /** Starts a stroke where the press landed. */
  beginStroke(point: Point, event: PointerEvent): void;
  /** Carries the stroke on to `point`. */
  extendStroke(point: Point, event: PointerEvent): void;
  /** Rubs out every stroke under the eraser: one Undo for the whole rub. */
  erase(point: Point, rub: { recorded: boolean }): void;
}

export function createSketchTools({
  design,
  scene,
  record,
  onTurnOn,
}: {
  design: Design;
  scene: Scene;
  /** Keeps the board as it is, for Undo. */
  record: () => void;
  /** Sketching just started: other board modes stop. */
  onTurnOn: () => void;
}): SketchTools {
  let on = false;
  let erasing = false;
  let color = COLORS[0];

  function set(next: boolean): void {
    on = next;
    sketchButton.ariaPressed = String(on);
    sketchBar.hidden = !on;
    if (on) onTurnOn();
    showTools();
  }

  function showTools(): void {
    for (const button of sketchBar.querySelectorAll<HTMLElement>(
      '[data-color]',
    )) {
      button.ariaPressed = String(!erasing && button.dataset.color === color);
    }
    sketchBar
      .querySelector<HTMLElement>('[data-action="erase"]')!
      .setAttribute('aria-pressed', String(erasing));
  }

  function erase(point: Point, rub: { recorded: boolean }): void {
    const near = design.strokesNear(point, 10 / scene.camera.scale);
    if (near.length === 0) return;
    if (!rub.recorded) record();
    rub.recorded = true;
    design.removeStrokes(near);
  }

  /** Adds a point to the line being drawn, skipping ones too close to tell. */
  function addPoint(point: Point, pressure: number): void {
    const stroke = design.sketches.at(-1);
    if (!stroke) return;
    const { points } = stroke;
    const [x, y] = [points.at(-3)!, points.at(-2)!];
    if (Math.hypot(point.x - x, point.y - y) < 1.5 / scene.camera.scale) {
      return;
    }
    points.push(...rounded(point), pressure);
  }

  sketchButton.addEventListener('click', () => set(!on));
  sketchBar.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('button');
    if (!button) return;
    if (button.dataset.color) {
      color = button.dataset.color;
      erasing = false;
    }
    if (button.dataset.action === 'erase') erasing = !erasing;
    if (button.dataset.action === 'clear' && design.sketches.length > 0) {
      record();
      design.sketches = [];
      showToast('Sketch cleared', { undo: true });
    }
    if (button.dataset.action === 'done') set(false);
    showTools();
  });
  for (const swatchColor of COLORS) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'sketch-swatch';
    swatch.dataset.color = swatchColor;
    swatch.style.setProperty('--swatch', swatchColor);
    swatch.ariaLabel = `Draw in ${swatchColor}`;
    sketchBar.insertBefore(
      swatch,
      sketchBar.querySelector('[data-action="erase"]'),
    );
  }

  return {
    get on() {
      return on;
    },
    get erasing() {
      return erasing;
    },
    set,
    beginStroke(point, event) {
      record();
      design.sketches.push({
        points: [...rounded(point), pressureOf(event)],
        color,
        width: WIDTH,
      });
    },
    extendStroke(point, event) {
      addPoint(point, pressureOf(event));
    },
    erase,
  };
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
