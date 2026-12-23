/**
 * How the page is laid out around the board: the sidebar's and the drawer's
 * widths (dragged, or with the arrow keys), the menu that slides the sidebar
 * in on phones and tablets, and the phone's … menu of board buttons.
 */
const menuToggle = document.querySelector<HTMLElement>('#menu-toggle')!;
const menuBackdrop = document.querySelector<HTMLElement>('#menu-backdrop')!;

/**
 * A handle that sets a panel's width, kept on this device. A double-click
 * goes back to the stylesheet's width; a smaller window narrows it to fit.
 */
function resizable(
  handle: HTMLElement,
  options: {
    property: string;
    key: string;
    min: number;
    max: () => number;
    widthAt: (event: PointerEvent) => number;
    widerKey: 'ArrowLeft' | 'ArrowRight';
  },
): void {
  const { property, key, min, max, widthAt, widerKey } = options;
  const root = document.documentElement;
  const current = () =>
    parseFloat(getComputedStyle(root).getPropertyValue(property));
  const set = (width: number, remember = true) => {
    const clamped = Math.round(Math.min(max(), Math.max(min, width)));
    root.style.setProperty(property, `${clamped}px`);
    handle.ariaValueNow = String(clamped);
    if (remember) localStorage.setItem(key, String(clamped));
  };
  const restore = () => {
    handle.ariaValueMax = String(max());
    const saved = Number(localStorage.getItem(key));
    if (saved) set(saved, false);
    else handle.ariaValueNow = String(current());
  };
  handle.addEventListener('pointerdown', (event) => {
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('resizing');
  });
  handle.addEventListener('pointermove', (event) => {
    if (handle.hasPointerCapture(event.pointerId)) set(widthAt(event));
  });
  handle.addEventListener('pointerup', () =>
    handle.classList.remove('resizing'),
  );
  handle.addEventListener('dblclick', () => {
    root.style.removeProperty(property);
    localStorage.removeItem(key);
    restore();
  });
  handle.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    set(current() + (event.key === widerKey ? 16 : -16));
  });
  window.addEventListener('resize', restore);
  restore();
}

resizable(document.querySelector<HTMLElement>('#sidebar-resizer')!, {
  property: '--sidebar-width',
  key: 'sdp:sidebar-width',
  min: 220,
  max: () => 480,
  widthAt: (event) => event.clientX,
  widerKey: 'ArrowRight',
});

// The drawer grows leftwards from its right edge. Enough board stays beside
// it for the toolbar, the round buttons and the traffic panel not to collide.
const board = document.querySelector<HTMLElement>('.board')!;
const drawer = document.querySelector<HTMLElement>('#drawer')!;
const DRAWER_MIN = 320;
const BOARD_LEFT_IN_VIEW = 480;
resizable(document.querySelector<HTMLElement>('#drawer-resizer')!, {
  property: '--drawer-width',
  key: 'sdp:drawer-width',
  min: DRAWER_MIN,
  max: () => Math.max(DRAWER_MIN, board.clientWidth - BOARD_LEFT_IN_VIEW),
  widthAt: (event) => drawer.getBoundingClientRect().right - event.clientX,
  widerKey: 'ArrowLeft',
});

/** On phones the sidebar slides in over the board. */
export function setMenuOpen(open: boolean): void {
  document.body.classList.toggle('menu-open', open);
  menuToggle.ariaExpanded = String(open);
}
menuToggle.addEventListener('click', () =>
  setMenuOpen(!document.body.classList.contains('menu-open')),
);
menuBackdrop.addEventListener('click', () => setMenuOpen(false));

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

// Phones get the bottom sheet and tap-for-info. Tablets share the menu
// button, and the bottom sheet when held upright.
const phoneScreen = matchMedia('(max-width: 720px)');
export const bottomSheet = matchMedia(
  '(max-width: 720px), (max-width: 1180px) and (orientation: portrait)',
);

export function isPhoneLayout(): boolean {
  return phoneScreen.matches;
}
