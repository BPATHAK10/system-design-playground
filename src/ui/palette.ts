import {
  CATEGORIES,
  COMPONENT_KINDS,
  componentMatches,
} from '../content/components.ts';

export const DRAG_FORMAT = 'application/x-system-component';

/**
 * The components, by category, with a search box on top: typing narrows
 * the list, and Enter adds the first match to the board.
 */
export function renderPalette(
  container: HTMLElement,
  onPick: (kindId: string) => void,
): void {
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'palette-search';
  search.placeholder = 'Search: redis, kafka, push…';
  search.setAttribute('aria-label', 'Search components');
  const empty = document.createElement('p');
  empty.className = 'palette-empty';
  empty.textContent = 'No component matches.';
  empty.hidden = true;
  container.append(search, empty);

  const items: { kindId: string; item: HTMLElement }[] = [];
  const groups: HTMLElement[] = [];
  for (const category of CATEGORIES) {
    const group = document.createElement('section');
    group.className = 'palette-group';
    group.style.setProperty('--color', category.color);
    group.append(heading(category.label));

    const kinds = COMPONENT_KINDS.filter(
      (kind) => kind.category === category.id,
    );
    for (const kind of kinds) {
      const item = document.createElement('button');
      item.className = 'palette-item';
      item.draggable = true;
      item.title = `Drag onto the board, or click to add ${kind.label}`;
      item.innerHTML = `<span class="badge"></span><span></span>`;
      item.children[0].textContent = kind.badge;
      item.children[1].textContent = kind.label;
      item.addEventListener('dragstart', (event) => {
        event.dataTransfer?.setData(DRAG_FORMAT, kind.id);
      });
      item.addEventListener('click', () => onPick(kind.id));
      group.append(item);
      items.push({ kindId: kind.id, item });
    }
    groups.push(group);
    container.append(group);
  }

  const shown = () => items.filter(({ item }) => !item.hidden);
  search.addEventListener('input', () => {
    for (const { kindId, item } of items) {
      const kind = COMPONENT_KINDS.find((k) => k.id === kindId)!;
      item.hidden = !componentMatches(kind, search.value);
    }
    for (const group of groups) {
      group.hidden = !group.querySelector('.palette-item:not([hidden])');
    }
    empty.hidden = shown().length > 0;
  });
  search.addEventListener('keydown', (event) => {
    // Typing must not reach the board's shortcuts.
    event.stopPropagation();
    if (event.key === 'Enter' && shown().length > 0) {
      onPick(shown()[0].kindId);
    } else if (event.key === 'Escape' && search.value) {
      search.value = '';
      search.dispatchEvent(new Event('input'));
    }
  });
}

function heading(text: string): HTMLElement {
  const element = document.createElement('h2');
  element.textContent = text;
  return element;
}
