import content from '../content/help.json' with { type: 'json' };
import { matchesFilter } from '../content/library.ts';
import { element } from './dom.ts';

/** What a guide's Try it button opens: a board, or a page of the app. */
export interface HelpTry {
  label: string;
  /** A lesson board's id; '' for a blank board. */
  board?: string;
  page?: 'map' | 'library' | 'nutshell';
}

export interface HelpGuide {
  id: string;
  title: string;
  steps: string[];
  try?: HelpTry;
}

export interface HelpQuestion {
  q: string;
  a: string;
}

export const HELP: {
  title: string;
  lede: string;
  guides: HelpGuide[];
  faq: HelpQuestion[];
} = content as typeof HELP;

/** Whether a guide or question has every word typed in the search. */
export function helpMatches(text: string, search: string): boolean {
  return matchesFilter(text, search);
}

/**
 * The help page: a search, the guides in order (each with a Try it that
 * opens what it describes) and the frequently asked questions.
 */
export function renderHelp(
  container: HTMLElement,
  tryIt: (target: HelpTry) => void,
): void {
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'library-filter';
  search.placeholder = 'Search help: exam, sync, copies, Pencil…';
  search.setAttribute('aria-label', 'Search help');
  search.addEventListener('keydown', (event) => event.stopPropagation());

  const contents = element('ol', 'help-contents');
  const guides = HELP.guides.map((guide) => {
    const section = element('section', 'help-guide');
    section.id = `help-${guide.id}`;
    const list = element('ol', 'help-steps');
    list.append(...guide.steps.map((step) => element('li', '', step)));
    section.append(element('h3', '', guide.title), list);
    if (guide.try) {
      const target = guide.try;
      const button = element(
        'button',
        'secondary-button help-try',
        target.label,
      );
      button.setAttribute('type', 'button');
      button.addEventListener('click', () => tryIt(target));
      section.append(button);
    }
    const link = element('button', 'help-contents-link', guide.title);
    link.setAttribute('type', 'button');
    link.addEventListener('click', () =>
      section.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
    const item = element('li');
    item.append(link);
    contents.append(item);
    return { section, item, text: `${guide.title} ${guide.steps.join(' ')}` };
  });

  const questions = HELP.faq.map(({ q, a }) => {
    const details = document.createElement('details');
    details.className = 'help-question';
    details.append(element('summary', '', q), element('p', '', a));
    return { details, text: `${q} ${a}` };
  });
  const faq = element('section', 'help-faq');
  faq.id = 'help-faq';
  faq.append(
    element('h3', '', 'Frequently asked questions'),
    ...questions.map(({ details }) => details),
  );
  const nothing = element('p', 'library-meta', 'Nothing in the help matches.');
  nothing.hidden = true;

  search.addEventListener('input', () => {
    const typed = search.value.trim();
    let shown = 0;
    for (const { section, item, text } of guides) {
      const match = helpMatches(text, typed);
      section.hidden = !match;
      item.hidden = !match;
      if (match) shown += 1;
    }
    for (const { details, text } of questions) {
      const match = helpMatches(text, typed);
      details.hidden = !match;
      // A search opens the questions it finds.
      details.open = match && typed !== '';
      if (match) shown += 1;
    }
    faq.hidden = questions.every(({ details }) => details.hidden);
    contents.hidden = typed !== '';
    nothing.hidden = shown > 0;
  });

  container.replaceChildren(
    element('h1', 'nutshell-title', HELP.title),
    element('p', 'drawer-lede', HELP.lede),
    search,
    contents,
    ...guides.map(({ section }) => section),
    faq,
    nothing,
  );
}
