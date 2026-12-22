import {
  assetUrl,
  safeHref,
  type LinkCard,
  type LinkSource,
  type Reading,
} from '../content/library.ts';
import type { Block, Inline, ListItem } from '../sources/article.ts';
import { formatNumber } from '../simulation/format.ts';
import { element, section } from './dom.ts';
import { readItem, writeItem } from './userStore.ts';

/** Notes are saved in this browser at once, and synced. */
const readNote = (id: string) => readItem<string>(`notes:${id}`) ?? '';
const writeNote = (id: string, text: string) =>
  writeItem(`notes:${id}`, text.trim() ? text : null);

function notesField(id: string): HTMLElement {
  const box = document.createElement('textarea');
  box.className = 'reading-notes';
  box.rows = 5;
  box.placeholder = 'Your own notes, in your own words. Saved as you type.';
  box.value = readNote(id);
  box.addEventListener('input', () => writeNote(id, box.value));
  // Typing must not reach the board's shortcuts (Delete, Ctrl+Z…).
  box.addEventListener('keydown', (event) => event.stopPropagation());
  return section('My notes', [box]);
}

function link(text: string, href: string, className = ''): HTMLElement {
  const anchor = element('a', className, text) as HTMLAnchorElement;
  anchor.href = href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  return anchor;
}

function inlines(runs: Inline[]): Node[] {
  return runs.flatMap((run) => {
    const parts = run.text
      .split('\n')
      .flatMap((part, i) => (i === 0 ? [part] : ['\n', part]));
    const pieces = parts.map((part) =>
      part === '\n'
        ? document.createElement('br')
        : document.createTextNode(part),
    );
    let node: Node[] = pieces;
    if (run.style) {
      const tag = { strong: 'strong', em: 'em', code: 'code' }[run.style];
      const wrapper = element(tag);
      wrapper.append(...pieces);
      node = [wrapper];
    }
    const href = run.href && safeHref(run.href);
    if (href) {
      const anchor = link('', href);
      anchor.append(...node);
      node = [anchor];
    }
    return node;
  });
}

function list(items: ListItem[], ordered: boolean): HTMLElement {
  const root = element(ordered ? 'ol' : 'ul');
  // Each depth's list, so nested items go inside the item above them.
  const open: HTMLElement[] = [root];
  for (const item of items) {
    while (open.length > item.depth + 1) open.pop();
    while (open.length < item.depth + 1) {
      const nested = element('ul');
      (open.at(-1)!.lastElementChild ?? open.at(-1)!).append(nested);
      open.push(nested);
    }
    const li = element('li');
    li.append(...inlines(item.content));
    open.at(-1)!.append(li);
  }
  return root;
}

/** Copied content, shown with textContent only: nothing in it runs. */
export function renderBlocks(
  blocks: Block[],
  readingUrl: string,
): HTMLElement[] {
  return blocks.map((block) => {
    switch (block.type) {
      case 'heading':
        return element(
          `h${Math.min(block.level + 1, 6)}`,
          'reading-heading',
          block.text,
        );
      case 'paragraph': {
        const p = element('p');
        p.append(...inlines(block.content));
        return p;
      }
      case 'list':
        return list(block.items, block.ordered);
      case 'image': {
        const src = assetUrl(readingUrl, block.src, location.href);
        const figure = element('figure', 'reading-figure');
        const img = document.createElement('img');
        img.src = src;
        img.alt = block.alt;
        img.loading = 'lazy';
        // Full size on a tap: diagrams are hard to read on a phone.
        const full = link('', src);
        full.append(img);
        figure.append(full);
        if (block.caption)
          figure.append(element('figcaption', '', block.caption));
        return figure;
      }
      case 'code': {
        const pre = element('pre', 'reading-code');
        pre.append(element('code', '', block.text));
        return pre;
      }
      case 'table': {
        const wrapper = element('div', 'reading-table');
        const table = element('table');
        block.rows.forEach((row, i) => {
          const tr = element('tr');
          for (const cell of row)
            tr.append(element(i === 0 ? 'th' : 'td', '', cell));
          table.append(tr);
        });
        wrapper.append(table);
        return wrapper;
      }
    }
  });
}

export interface ReadingOptions {
  /** Shown first, under the title: a result to see straight away. */
  lead?: HTMLElement;
  /** Shown after the reading, before the notes. */
  extras?: HTMLElement[];
  /** An exam: the question only, no answer steps. */
  exam?: boolean;
  /** Full page: a button back to where it was opened, instead of Board. */
  backLabel?: string;
  /** Buttons beside Board, such as the layout switch. */
  actions?: HTMLElement[];
  /** Shown once every step is revealed: the answer, put on the board. */
  answerBoard?: HTMLElement;
  /** Called when the last step is revealed. */
  onAllRevealed?: () => void;
}

// How many steps of each question have been revealed, kept with your data.
const revealedKey = (id: string) => `revealed:${id}`;

/**
 * A reading in the drawer. A question shows its introduction, then reveals
 * its answer one section at a time, only when asked; a plain reading shows
 * everything. Notes and a link to the original sit at the end.
 */
export function renderReading(
  container: HTMLElement,
  reading: Reading,
  readingUrl: string,
  onBoard: () => void,
  options: ReadingOptions = {},
): void {
  // In an exam only the question shows: no answer steps, nothing to reveal.
  const {
    lead,
    extras = [],
    exam = false,
    backLabel,
    actions = [],
    answerBoard,
    onAllRevealed,
  } = options;
  const question = reading.kind === 'question';
  const shown = exam
    ? 0
    : question
      ? (readItem<number>(revealedKey(reading.id)) ?? 0)
      : reading.sections.length;
  const credit = element('p', 'reading-credit');
  credit.append(
    `${reading.source} · ${reading.author} · ${reading.license}${reading.license === 'CC BY 4.0' ? ' · adapted: split into steps' : ''} · `,
    link('Read the original ↗', reading.url),
  );
  const children: HTMLElement[] = [
    ...(backLabel ? [backButton(backLabel, onBoard)] : []),
    element('p', 'eyebrow', question ? 'Question' : 'Reading'),
    element(backLabel ? 'h1' : 'h2', 'drawer-title', reading.title),
    credit,
    readingActions(backLabel ? [] : [boardButton(onBoard)], actions),
  ];
  if (reading.notice)
    children.push(element('p', 'reading-notice', reading.notice));
  if (lead) children.push(lead);
  children.push(...renderBlocks(reading.intro, readingUrl));
  reading.sections.slice(0, shown).forEach((part) => {
    children.push(section(part.heading, renderBlocks(part.blocks, readingUrl)));
  });

  const next = reading.sections[shown];
  if (exam) {
    // Nothing more: the answer waits for the result.
  } else if (question && next) {
    const reveal = element(
      'button',
      'fix-action reading-reveal',
      `Show step ${shown + 1} of ${reading.sections.length}: ${next.heading}`,
    );
    reveal.setAttribute('type', 'button');
    reveal.addEventListener('click', () => {
      writeItem(revealedKey(reading.id), shown + 1);
      renderReading(container, reading, readingUrl, onBoard, options);
      // Keep the new step in view, not the top of the reading.
      container.querySelectorAll('.drawer-section')[shown]?.scrollIntoView({
        block: 'start',
      });
      if (shown + 1 === reading.sections.length) onAllRevealed?.();
    });
    children.push(
      element(
        'p',
        'score-note',
        'Work it out on the board first; reveal the answer one step at a time.',
      ),
      reveal,
    );
  } else if (question && shown > 0) {
    const again = element(
      'button',
      'secondary-button',
      'Hide the answer again',
    );
    again.setAttribute('type', 'button');
    again.addEventListener('click', () => {
      writeItem(revealedKey(reading.id), null);
      renderReading(container, reading, readingUrl, onBoard, options);
    });
    if (answerBoard) children.push(answerBoard);
    children.push(again);
  }
  children.push(...extras, notesField(reading.id));
  container.replaceChildren(...children);
}

/**
 * Puts an answer key's design on the board, saying what comes from the key
 * and what the playground filled in.
 */
export function answerBoardSection({
  source,
  wired,
  sizedFor,
  put,
}: {
  /** Whose answer key it is. */
  source: string;
  /** Parts the key doesn't connect, by name. */
  wired: string[];
  /** The daily users the key states, if any. */
  sizedFor: number | null;
  put: () => void;
}): HTMLElement {
  const button = element(
    'button',
    'fix-action reading-answer-board',
    'Put the answer on the board',
  );
  button.setAttribute('type', 'button');
  button.addEventListener('click', put);
  const notes = [
    `The parts and paths ${source}'s answer key quotes${sizedFor ? `, at the ${formatNumber(sizedFor)} daily users it states, with copies added until they hold, even on the worst day` : ''}.`,
    ...(wired.length
      ? [
          `The source doesn't say how ${listOf(wired)} connect${wired.length === 1 ? 's' : ''}, so ${wired.length === 1 ? "it's" : "they're"} wired the way the lesson boards wire ${wired.length === 1 ? 'it' : 'them'}.`,
        ]
      : []),
    'Your board is one Undo away, and kept as A in Score → Compare.',
  ];
  return section('The answer on the board', [
    ...notes.map((note) => element('p', 'score-note', note)),
    button,
  ]);
}

function listOf(names: string[]): string {
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** Board only shows on a phone, where a reading covers the board. */
function boardButton(onBoard: () => void): HTMLElement {
  const board = element('button', 'secondary-button reading-board', 'Board');
  board.setAttribute('type', 'button');
  board.addEventListener('click', onBoard);
  return board;
}

function backButton(label: string, onBack: () => void): HTMLElement {
  const back = element('button', 'secondary-button reading-back', label);
  back.setAttribute('type', 'button');
  back.addEventListener('click', onBack);
  return back;
}

function readingActions(...groups: HTMLElement[][]): HTMLElement {
  const row = element('div', 'reading-actions');
  row.append(...groups.flat());
  return row;
}

/**
 * A question kept on someone else's site: opens there (or in a frame on a
 * wide screen), with their answer behind its own link, and notes.
 */
export function renderLinkCard(
  container: HTMLElement,
  card: LinkCard,
  source: LinkSource,
  onBoard: () => void,
  extras: HTMLElement[] = [],
  actions: HTMLElement[] = [],
): void {
  const open = link(
    `Open on ${source.name} ↗`,
    card.url,
    'fix-action reading-open',
  );
  const children: HTMLElement[] = [
    element('p', 'eyebrow', `Question · ${source.name}`),
    element('h2', 'drawer-title', card.title),
    element('p', 'reading-credit', source.why),
    readingActions([boardButton(onBoard)], actions),
    open,
  ];
  const frame = document.createElement('iframe');
  frame.className = 'reading-frame';
  frame.title = `${card.title} on ${source.name}`;
  frame.loading = 'lazy';
  frame.referrerPolicy = 'no-referrer';
  const show = element(
    'button',
    'secondary-button reading-frame-toggle',
    'Show it here',
  );
  show.setAttribute('type', 'button');
  show.addEventListener('click', () => {
    if (!frame.src) frame.src = card.url;
    frame.hidden = !frame.hidden;
    show.textContent = frame.hidden ? 'Show it here' : 'Hide it';
  });
  frame.hidden = true;
  children.push(show, frame);
  if (card.answerUrl) {
    const answer = document.createElement('details');
    answer.className = 'reading-answer';
    answer.append(
      element('summary', '', 'Their answer'),
      link(`Open their answer on ${source.name} ↗`, card.answerUrl),
    );
    children.push(answer);
  }
  children.push(...extras, notesField(card.id));
  container.replaceChildren(...children);
}
