import {
  entryShown,
  libraryEntries,
  LINK_SOURCES,
  lookAlikes,
  NO_FILTERS,
  type EntryKind,
  type LibraryEntry,
  type LibraryFilters,
  type LinkCard,
  type LinkSource,
  type Shelf,
  type ShelvedItem,
} from '../content/library.ts';
import { WORLDS } from '../model/progress.ts';
import { element } from './dom.ts';

// Long shelves (hundreds of short guides) start folded.
const FOLD_OVER = 40;

export interface LibraryActions {
  openReading: (item: ShelvedItem, shelf: Shelf) => void;
  openCard: (card: LinkCard, source: LinkSource) => void;
  isDone: (id: string) => boolean;
  setDone: (id: string, done: boolean) => void;
  isHidden: (id: string) => boolean;
  setHidden: (id: string, hidden: boolean) => void;
}

// Kept while the page is open and closed again, like a bookmark.
let filters: LibraryFilters = { ...NO_FILTERS };
const shelfOpen = new Map<string, boolean>();

const KIND_TAGS: Record<EntryKind, string> = {
  question: 'Question',
  reading: '',
  link: 'Link',
};

function select<T extends string | number>(
  label: string,
  options: [T, string][],
  value: T,
  onChange: (value: T) => void,
): HTMLElement {
  const field = element('label', 'library-select');
  const box = document.createElement('select');
  for (const [optionValue, text] of options) {
    box.append(new Option(text, String(optionValue)));
  }
  box.value = String(value);
  box.addEventListener('change', () => {
    const picked = options.find(([v]) => String(v) === box.value);
    if (picked) onChange(picked[0]);
  });
  field.append(element('span', '', label), box);
  return field;
}

function iconButton(
  text: string,
  title: string,
  onClick: () => void,
  pressed?: boolean,
): HTMLButtonElement {
  const button = element('button', 'library-mark', text) as HTMLButtonElement;
  button.type = 'button';
  button.title = title;
  button.ariaLabel = title;
  if (pressed !== undefined) button.ariaPressed = String(pressed);
  button.addEventListener('click', onClick);
  return button;
}

/**
 * The library page: every question and reading, by source, with filters.
 * Each row can be marked done (the same mark the Map uses) or hidden, and
 * look-alike titles can be listed together to tidy up.
 */
export function renderLibrary(
  container: HTMLElement,
  shelves: Shelf[],
  actions: LibraryActions,
): void {
  const entries = libraryEntries(shelves, LINK_SOURCES, WORLDS);
  const alike = lookAlikes(entries);
  const items = new Map(
    shelves.flatMap((shelf) =>
      shelf.items.map((item) => [item.id, { item, shelf }] as const),
    ),
  );
  const cards = new Map(
    LINK_SOURCES.flatMap((source) =>
      source.cards.map((card) => [card.id, { card, source }] as const),
    ),
  );
  const metaOf = new Map<string, string>([
    ...shelves.map(
      (shelf) =>
        [
          shelf.name,
          `${shelf.author} · ${shelf.license}${shelf.personal ? ' · personal copy: never publish' : ''}`,
        ] as [string, string],
    ),
    ...LINK_SOURCES.map(
      (source) => [source.name, source.why] as [string, string],
    ),
  ]);
  // The row just hidden, offered back until the next change.
  let justHidden: LibraryEntry | null = null;

  const open = (entry: LibraryEntry) => {
    const reading = items.get(entry.id);
    if (reading) return actions.openReading(reading.item, reading.shelf);
    const linked = cards.get(entry.id);
    if (linked) actions.openCard(linked.card, linked.source);
  };

  function row(entry: LibraryEntry): HTMLElement {
    const item = element('li', 'library-row');
    if (justHidden?.id === entry.id) {
      const undo = element('button', 'library-undo', 'Undo');
      undo.setAttribute('type', 'button');
      undo.addEventListener('click', () => {
        actions.setHidden(entry.id, false);
        justHidden = null;
        showList();
      });
      item.append(
        element('span', 'library-hidden-note', `Hidden: “${entry.title}”`),
        undo,
      );
      return item;
    }
    const done = actions.isDone(entry.id);
    const hidden = actions.isHidden(entry.id);
    const button = element('button', 'library-entry');
    button.setAttribute('type', 'button');
    button.append(element('span', 'library-entry-title', entry.title));
    const tags = [
      KIND_TAGS[entry.kind],
      entry.world ? `World ${entry.world}` : '',
      done ? '✓ Done' : '',
    ].filter(Boolean);
    for (const tag of tags) {
      button.append(
        element(
          'span',
          `library-tag${tag.startsWith('✓') ? ' done' : ''}`,
          tag,
        ),
      );
    }
    const like = alike.get(entry.id);
    if (filters.status === 'look-alikes' && like) {
      button.append(
        element('span', 'library-like', `Like: ${like.join(' · ')}`),
      );
    }
    button.addEventListener('click', () => open(entry));
    item.append(
      button,
      iconButton(
        '✓',
        done ? 'Done: mark as not done' : 'Mark as done',
        () => {
          actions.setDone(entry.id, !done);
          showList();
        },
        done,
      ),
      hidden
        ? iconButton('Show', 'Show it in the Library again', () => {
            actions.setHidden(entry.id, false);
            showList();
          })
        : iconButton('Hide', 'Hide it from the Library', () => {
            actions.setHidden(entry.id, true);
            justHidden = entry;
            showList();
          }),
    );
    return item;
  }

  const list = element('div', 'library-shelves');
  const summary = element('p', 'library-meta library-count');

  function showList(): void {
    const marks = {
      isDone: actions.isDone,
      isHidden: (id: string) => id !== justHidden?.id && actions.isHidden(id),
      lookAlikes: alike,
    };
    const shown = entries.filter((entry) => entryShown(entry, filters, marks));
    const filtering = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);
    const bySource = new Map<string, LibraryEntry[]>();
    for (const entry of shown) {
      bySource.set(entry.source, [
        ...(bySource.get(entry.source) ?? []),
        entry,
      ]);
    }
    const blocks = [...bySource].map(([source, rows]) => {
      const total = entries.filter((entry) => entry.source === source);
      const done = total.filter((entry) => actions.isDone(entry.id)).length;
      const block = document.createElement('details');
      block.className = 'library-shelf';
      block.open =
        filtering || (shelfOpen.get(source) ?? rows.length <= FOLD_OVER);
      block.addEventListener('toggle', () => {
        if (!filtering) shelfOpen.set(source, block.open);
      });
      const count =
        rows.length === total.length
          ? `${rows.length}`
          : `${rows.length} of ${total.length}`;
      block.append(
        element(
          'summary',
          '',
          `${source} (${count}${done ? ` · ${done} done` : ''})`,
        ),
        element('p', 'library-meta', metaOf.get(source) ?? ''),
      );
      const byTopic = new Map<string, LibraryEntry[]>();
      for (const entry of rows) {
        byTopic.set(entry.topic, [...(byTopic.get(entry.topic) ?? []), entry]);
      }
      for (const [topic, topicRows] of byTopic) {
        if (topic) block.append(element('h3', 'library-group', topic));
        const ul = element('ul', 'library-list');
        ul.append(...topicRows.map(row));
        block.append(ul);
      }
      return block;
    });
    summary.textContent = filtering
      ? `${shown.length} of ${entries.length} shown.`
      : `${entries.length} questions, readings and links.`;
    list.replaceChildren(
      ...(blocks.length
        ? blocks
        : [element('p', 'library-meta', 'Nothing matches these filters.')]),
    );
  }

  const update = (change: Partial<LibraryFilters>) => {
    filters = { ...filters, ...change };
    justHidden = null;
    showList();
  };

  const text = document.createElement('input');
  text.type = 'search';
  text.className = 'library-filter';
  text.placeholder = 'Search: url shortener, cache, chat…';
  text.setAttribute('aria-label', 'Search the library');
  text.value = filters.text;
  // Typing must not reach the board's shortcuts.
  text.addEventListener('keydown', (event) => event.stopPropagation());
  text.addEventListener('input', () => update({ text: text.value.trim() }));

  const distinct = (values: string[]) => [...new Set(values)].filter(Boolean);
  const any = (label: string): ['', string] => ['', label];
  const bar = element('div', 'library-filters');
  bar.append(
    select<LibraryFilters['kind']>(
      'Kind',
      [
        any('All kinds'),
        ['question', 'Questions'],
        ['reading', 'Readings'],
        ['link', 'Links'],
      ],
      filters.kind,
      (kind) => update({ kind }),
    ),
    select<LibraryFilters['status']>(
      'Status',
      [
        any('Not hidden'),
        ['todo', 'Not done'],
        ['done', 'Done'],
        ['hidden', 'Hidden'],
        ['look-alikes', 'Look-alike titles'],
      ],
      filters.status,
      (status) => update({ status }),
    ),
    select<string>(
      'Source',
      [
        any('All sources'),
        ...distinct(entries.map((e) => e.source)).map((s): [string, string] => [
          s,
          s,
        ]),
      ],
      filters.source,
      (source) => update({ source }),
    ),
    select<string>(
      'Topic',
      [
        any('All topics'),
        ...distinct(entries.map((e) => e.topic))
          .sort()
          .map((t): [string, string] => [t, t]),
      ],
      filters.topic,
      (topic) => update({ topic }),
    ),
    select<number>(
      'Level',
      [
        [0, 'Any level'],
        ...WORLDS.map((world, i): [number, string] => [
          i + 1,
          `World ${i + 1}: ${world.title}`,
        ]),
      ],
      filters.world,
      (world) => update({ world }),
    ),
  );
  const clear = element('button', 'secondary-button library-clear', 'Clear');
  clear.setAttribute('type', 'button');
  clear.addEventListener('click', () => {
    filters = { ...NO_FILTERS };
    renderLibrary(container, shelves, actions);
  });
  bar.append(clear);

  const personal = shelves.some((shelf) => shelf.personal);
  container.replaceChildren(
    element('h1', 'nutshell-title', 'Library'),
    element(
      'p',
      'drawer-lede',
      'Questions and readings from the sources you chose. A reading opens full page; a question opens beside an empty board and keeps its answer hidden until you reveal it, one step at a time.',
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
    text,
    bar,
    summary,
    list,
  );
  showList();
}
