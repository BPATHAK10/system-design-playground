import {
  LINK_SOURCES,
  matchesFilter,
  type LinkCard,
  type LinkSource,
  type Shelf,
  type ShelvedItem,
} from '../content/library.ts';
import { element } from './dom.ts';

// Long shelves (hundreds of short guides) start folded.
const FOLD_OVER = 40;

function entry(title: string, tag: string, open: () => void): HTMLElement {
  const item = element('li');
  const button = element('button', 'library-entry');
  button.setAttribute('type', 'button');
  button.append(element('span', '', title));
  if (tag) button.append(element('span', 'library-tag', tag));
  button.addEventListener('click', open);
  item.dataset.title = title;
  item.append(button);
  return item;
}

function shelfBlock(
  name: string,
  meta: string,
  groups: Map<string, HTMLElement[]>,
  count: number,
): HTMLDetailsElement {
  const block = document.createElement('details');
  block.className = 'library-shelf';
  block.open = count <= FOLD_OVER;
  block.append(
    element('summary', '', `${name} (${count})`),
    element('p', 'library-meta', meta),
  );
  for (const [group, items] of groups) {
    if (group) block.append(element('h3', 'library-group', group));
    const list = element('ul', 'library-list');
    list.append(...items);
    block.append(list);
  }
  return block;
}

/**
 * The library page: every question and reading, by source, with a filter.
 * Questions are marked, personal copies say so, and sites that can only be
 * linked to say why.
 */
export function renderLibrary(
  container: HTMLElement,
  shelves: Shelf[],
  openReading: (item: ShelvedItem, shelf: Shelf) => void,
  openCard: (card: LinkCard, source: LinkSource) => void,
): void {
  const filter = document.createElement('input');
  filter.type = 'search';
  filter.className = 'library-filter';
  filter.placeholder = 'Filter: url shortener, cache, chat…';
  filter.setAttribute('aria-label', 'Filter the library');
  // Typing must not reach the board's shortcuts.
  filter.addEventListener('keydown', (event) => event.stopPropagation());

  const blocks: HTMLDetailsElement[] = [];
  for (const shelf of shelves) {
    const groups = new Map<string, HTMLElement[]>();
    for (const item of shelf.items) {
      const list = groups.get(item.group ?? '') ?? [];
      list.push(
        entry(item.title, item.kind === 'question' ? 'Question' : '', () =>
          openReading(item, shelf),
        ),
      );
      groups.set(item.group ?? '', list);
    }
    const meta = `${shelf.author} · ${shelf.license}${shelf.personal ? ' · personal copy: never publish' : ''}`;
    blocks.push(shelfBlock(shelf.name, meta, groups, shelf.items.length));
  }
  for (const source of LINK_SOURCES) {
    const items = source.cards.map((card) =>
      entry(card.title, 'Link', () => openCard(card, source)),
    );
    blocks.push(
      shelfBlock(source.name, source.why, new Map([['', items]]), items.length),
    );
  }

  const folded = blocks.map((block) => block.open);
  filter.addEventListener('input', () => {
    const typed = filter.value.trim();
    blocks.forEach((block, i) => {
      let shown = 0;
      for (const item of block.querySelectorAll<HTMLElement>('li')) {
        const match = matchesFilter(item.dataset.title ?? '', typed);
        item.hidden = !match;
        if (match) shown += 1;
      }
      block.hidden = shown === 0;
      block.open = typed ? shown > 0 : folded[i];
    });
  });

  const personal = shelves.some((shelf) => shelf.personal);
  container.replaceChildren(
    element('h1', 'nutshell-title', 'Library'),
    element(
      'p',
      'drawer-lede',
      'Questions and readings from the sources you chose. A question keeps its answer hidden until you reveal it, one step at a time, next to your board.',
    ),
    ...(personal
      ? []
      : [
          element(
            'p',
            'library-meta',
            'Personal copies (ByteByteGo, Karan Pratap Singh, System Design 101) appear here after npm run fetch-sources.',
          ),
        ]),
    filter,
    ...blocks,
  );
}
