/**
 * Keyboard shortcuts, and the edits they share with buttons: delete, copy
 * and paste, undo.
 */
import { saveShortcut } from './designs.ts';
import {
  accountPage,
  closeReader,
  help,
  library,
  map,
  nutshell,
  reader,
  setAccountOpen,
  setHelpOpen,
  setLibraryOpen,
  setMapOpen,
  setNutshellOpen,
} from './pages.ts';
import { setMenuOpen } from './layout.ts';
import { setGroupMode, setSelectMode, sketch } from './pointer.ts';
import { design, picked, scene, session, undoHistory } from './state.ts';
import { fitToDesign } from './view.ts';
import { hideToast, showToast } from './toast.ts';

const shortcuts = document.querySelector<HTMLDetailsElement>('#shortcuts')!;
// Each paste lands this far down and right of the last copy.
const PASTE_OFFSET = 40;
let copied: {
  kind: string;
  label?: string;
  users?: number;
  copies?: number;
  x: number;
  y: number;
} | null = null;

document
  .querySelector('#shortcuts-close')!
  .addEventListener('click', () => (shortcuts.open = false));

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
    sketch.set(false);
    picked.clear();
    scene.marquee = null;
    scene.draft = null;
    scene.selection = null;
    session.gesture = { type: 'idle' };
  } else if (key === 'delete' || key === 'backspace') {
    deleteSelection();
  } else if (key === 'f' && !shortcut && !event.altKey) {
    fitToDesign();
  } else if (event.key === '?') {
    setHelpOpen(true);
  }
});

export function deleteSelection(): void {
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
  else design.removeGroup(design.groupIndexOf(selection.id));
  scene.selection = null;
}

export function copySelectedComponent(): boolean {
  if (scene.selection?.type !== 'node') return false;
  const { kind, label, users, copies, x, y } = design.getNode(
    scene.selection.id,
  );
  copied = { kind, label, users, copies, x, y };
  return true;
}

export function pasteComponent(): void {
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

export function undo(): void {
  if (!undoHistory.undo(design)) return;
  hideToast();
  scene.draft = null;
  session.gesture = { type: 'idle' };
  forgetMissingSelection();
}

/** Lets go of a selection whose part has gone (undone, synced, replaced). */
export function forgetMissingSelection(): void {
  const selection = scene.selection;
  if (!selection) return;
  const stillThere =
    selection.type === 'node'
      ? design.hasNode(selection.id)
      : selection.type === 'group'
        ? design.groupIndexOf(selection.id) >= 0
        : design.cables.some((cable) => cable.id === selection.id);
  if (!stillThere) scene.selection = null;
}
