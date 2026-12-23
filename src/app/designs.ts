/**
 * The My designs panel: saving the board under a name, renaming, deleting,
 * opening, and the list (also in Start from).
 */
import {
  boardText,
  designKey,
  freeName,
  newDesignId,
  type SavedDesign,
  savedDesigns,
} from '../model/myDesigns.ts';
import { itemsWithPrefix, readItem, writeItem } from '../ui/userStore.ts';
import { toTemplate } from '../model/templates.ts';
import { design, session } from './state.ts';
import { autosave, openDesign, openScratch, templateSelect } from './boards.ts';
import { showToast } from './toast.ts';
import { setMenuOpen } from './layout.ts';
import { renderDesigns } from '../ui/myDesigns.ts';
import { closePages } from './pages.ts';
import { setText } from '../ui/dom.ts';
import { formatAge } from '../simulation/format.ts';

const myDesigns = document.querySelector<HTMLDetailsElement>('#my-designs')!;
const saveDesignForm = document.querySelector<HTMLFormElement>('#save-design')!;
const designNameInput =
  document.querySelector<HTMLInputElement>('#design-name')!;
const saveDesignButton = document.querySelector<HTMLElement>(
  '#save-design-button',
)!;
const designStatus = document.querySelector<HTMLElement>('#design-status')!;
const designList = document.querySelector<HTMLElement>('#design-list')!;

const designsNow = () => savedDesigns(itemsWithPrefix<SavedDesign>('design:'));
export const designNames = () => designsNow().map((d) => d.name);

/** Saves a board (this one unless told) as a new design; says its name. */
export function keepAsDesign(name: string, board = toTemplate(design)): string {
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
  if (session.owner.type === 'design') {
    renameDesign(session.owner.id, name);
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
  const copy =
    session.owner.type === 'question' || session.owner.type === 'exam';
  if (!copy) {
    autosave();
    session.owner = { type: 'design', id };
    session.savedText = boardText(toTemplate(design));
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

function deleteDesign(id: string): void {
  const key = designKey(id);
  const kept = readItem<SavedDesign>(key);
  if (!kept) return;
  const wasOpen = session.owner.type === 'design' && session.owner.id === id;
  // Not saved back into the design about to go.
  if (wasOpen) session.savedText = boardText(toTemplate(design));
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
export function saveShortcut(): void {
  if (session.owner.type === 'design') {
    autosave();
    showToast('Saved');
    return;
  }
  setMenuOpen(true);
  myDesigns.open = true;
  designNameInput.focus();
}

/** The My designs panel and the designs in Start from, as they are now. */
export function showDesigns(): void {
  const designs = designsNow();
  const openId = session.owner.type === 'design' ? session.owner.id : null;
  renderDesigns(designList, designs, {
    openId,
    now: Date.now(),
    onOpen: (id) => {
      closePages();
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
      : session.owner.type === 'question'
        ? "This question's board saves itself. Save a copy to keep this version."
        : session.owner.type === 'exam'
          ? 'Your exam board saves itself as you go.'
          : session.owner.type === 'lesson'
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
