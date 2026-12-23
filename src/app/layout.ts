/**
 * How the page is laid out around the board: the sidebar's width (dragged,
 * or with the arrow keys), the menu that slides it in on phones and
 * tablets, and the phone's … menu of board buttons.
 */
const sidebarResizer = document.querySelector<HTMLElement>('#sidebar-resizer')!;
const menuToggle = document.querySelector<HTMLElement>('#menu-toggle')!;
const menuBackdrop = document.querySelector<HTMLElement>('#menu-backdrop')!;

const SIDEBAR_WIDTH_KEY = 'sdp:sidebar-width';
const SIDEBAR_WIDTHS = { min: 220, max: 480, normal: 280 };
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
