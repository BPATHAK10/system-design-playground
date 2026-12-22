import type { SavedDesign } from '../model/myDesigns.ts';
import { formatAge } from '../simulation/format.ts';
import { element } from './dom.ts';

/** Your saved designs, newest first: open one, or delete it. */
export function renderDesigns(
  list: HTMLElement,
  designs: (SavedDesign & { id: string })[],
  {
    openId,
    now,
    onOpen,
    onDelete,
  }: {
    /** The design on the board, if one is. */
    openId: string | null;
    now: number;
    onOpen: (id: string) => void;
    onDelete: (id: string) => void;
  },
): void {
  if (designs.length === 0) {
    list.replaceChildren(
      element('li', 'file-hint', 'No designs yet: name this board to keep it.'),
    );
    return;
  }
  list.replaceChildren(
    ...designs.map((design) => {
      const item = element('li', 'design-row');
      const open = element('button', 'design-open');
      open.setAttribute('type', 'button');
      if (design.id === openId) open.setAttribute('aria-current', 'true');
      open.append(
        element('span', 'design-name', design.name),
        element(
          'span',
          'design-age',
          design.id === openId ? 'open' : formatAge(now - design.savedAt),
        ),
      );
      open.addEventListener('click', () => onOpen(design.id));
      const remove = element('button', 'design-delete', '✕');
      remove.setAttribute('type', 'button');
      remove.setAttribute('aria-label', `Delete ${design.name}`);
      remove.title = `Delete ${design.name}`;
      remove.addEventListener('click', () => onDelete(design.id));
      item.append(open, remove);
      return item;
    }),
  );
}
