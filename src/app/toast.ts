/**
 * A short message at the bottom of the board. Changes offer Undo instead of
 * an "Are you sure?"; errors are red and stay longer, with a Dismiss button.
 */
const TOAST_MS = 6000;
const ERROR_TOAST_MS = 10000;

const toast = document.querySelector<HTMLElement>('#toast')!;
const toastMessage = document.querySelector<HTMLElement>('#toast-message')!;
const toastAction = document.querySelector<HTMLElement>('#toast-action')!;

let timer = 0;
// Whether the message's button undoes (or just dismisses the message).
let undoes = false;
// What Undo does, when it isn't undoing the board's last change.
let undoAction: (() => void) | null = null;
let undoLastChange = () => {};

/** What Undo on a message does by default: take back the board's change. */
export function onToastUndo(handler: () => void): void {
  undoLastChange = handler;
}

export function showToast(
  message: string,
  {
    undo = false,
    error = false,
    onUndo,
  }: { undo?: boolean; error?: boolean; onUndo?: () => void } = {},
): void {
  undoAction = onUndo ?? null;
  undoes = undo || !!onUndo;
  toastMessage.textContent = message;
  toast.classList.toggle('toast-error', error);
  toast.role = error ? 'alert' : 'status';
  toastAction.hidden = !undoes && !error;
  toastAction.textContent = undoes ? 'Undo' : 'Dismiss';
  toast.hidden = false;
  window.clearTimeout(timer);
  timer = window.setTimeout(hideToast, error ? ERROR_TOAST_MS : TOAST_MS);
}

export function hideToast(): void {
  toast.hidden = true;
}

export const toastShowing = () => !toast.hidden;

toastAction.addEventListener('click', () => {
  if (undoAction) undoAction();
  else if (undoes) undoLastChange();
  hideToast();
});
