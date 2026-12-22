import { isElement, textOf, type HtmlElement, type HtmlNode } from './html.ts';

/** A run of text in a paragraph, with at most one kind of formatting. */
export interface Inline {
  text: string;
  href?: string;
  style?: 'strong' | 'em' | 'code';
}

export interface ListItem {
  /** 0 for a top-level item, 1 for an item in a list inside it, and so on. */
  depth: number;
  content: Inline[];
}

/**
 * A piece of an article in a form the app can render with textContent alone,
 * so nothing from the copied page ever runs as markup.
 */
export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; items: ListItem[] }
  | { type: 'image'; src: string; alt: string; caption: string }
  | { type: 'code'; text: string }
  | { type: 'table'; rows: string[][] };

export interface Section {
  heading: string;
  blocks: Block[];
}

/** Turns an image's address on the page into the one to save it under. */
export type ImageResolver = (src: string) => string;

// Chrome around the content: buttons, icons and the raw half of formulas.
const SKIPPED = new Set(['button', 'svg', 'script', 'style', 'annotation']);
const STYLES: Record<string, Inline['style']> = {
  strong: 'strong',
  b: 'strong',
  em: 'em',
  i: 'em',
  code: 'code',
};

function inlinesOf(nodes: HtmlNode[], inherited: Omit<Inline, 'text'> = {}) {
  const runs: Inline[] = [];
  for (const node of nodes) {
    if (!isElement(node)) {
      runs.push({ ...inherited, text: node });
    } else if (node.tag === 'br') {
      runs.push({ text: '\n' });
    } else if (node.tag === 'p' && runs.length > 0) {
      runs.push({ text: '\n' }, ...inlinesOf(node.children, inherited));
    } else if (node.tag === 'a' && node.attrs.href) {
      runs.push(
        ...inlinesOf(node.children, { ...inherited, href: node.attrs.href }),
      );
    } else if (node.tag in STYLES) {
      const style = inherited.style ?? STYLES[node.tag];
      runs.push(...inlinesOf(node.children, { ...inherited, style }));
    } else if (
      !SKIPPED.has(node.tag) &&
      node.tag !== 'ul' &&
      node.tag !== 'ol'
    ) {
      runs.push(...inlinesOf(node.children, inherited));
    }
  }
  return runs;
}

const sameFormat = (a: Inline, b: Inline) =>
  a.href === b.href && a.style === b.style;

/** Collapses whitespace the way a browser does and merges matching runs. */
export function tidyInlines(runs: Inline[]): Inline[] {
  const tidy: Inline[] = [];
  for (const run of runs) {
    const last = tidy.at(-1);
    let text = run.text === '\n' ? '\n' : run.text.replace(/\s+/g, ' ');
    if (!last) text = text.trimStart();
    else if (/[ \n]$/.test(last.text)) text = text.replace(/^ /, '');
    if (text === '\n' && last) last.text = last.text.replace(/ $/, '');
    if (text === '') continue;
    if (last && sameFormat(last, run)) last.text += text;
    else tidy.push({ ...run, text });
  }
  const last = tidy.at(-1);
  if (last) last.text = last.text.trimEnd();
  return tidy.filter((run) => run.text !== '');
}

function listItems(list: HtmlElement, depth: number): ListItem[] {
  const items: ListItem[] = [];
  for (const li of list.children.filter(isElement)) {
    if (li.tag !== 'li') continue;
    const content = tidyInlines(inlinesOf(li.children));
    if (content.length > 0) items.push({ depth, content });
    for (const nested of li.children.filter(isElement)) {
      if (nested.tag === 'ul' || nested.tag === 'ol') {
        items.push(...listItems(nested, depth + 1));
      }
    }
  }
  return items;
}

const plainText = (cell: HtmlElement) =>
  textOf(cell).replace(/\s+/g, ' ').trim();

function tableRows(table: HtmlElement): string[][] {
  const rows: string[][] = [];
  const visit = (element: HtmlElement) => {
    for (const child of element.children.filter(isElement)) {
      if (child.tag === 'tr') {
        const cells = child.children.filter(isElement);
        rows.push(
          cells.filter((c) => c.tag === 'td' || c.tag === 'th').map(plainText),
        );
      } else {
        visit(child);
      }
    }
  };
  visit(table);
  return rows;
}

function imageBlock(element: HtmlElement, resolve: ImageResolver): Block[] {
  const img = element.tag === 'img' ? element : findImg(element.children);
  if (!img?.attrs.src) return [];
  const caption = element.children.filter(isElement).map(findCaption).join('');
  return [
    {
      type: 'image',
      src: resolve(img.attrs.src),
      alt: img.attrs.alt ?? '',
      caption: caption.replace(/\s+/g, ' ').trim(),
    },
  ];
}

function findImg(nodes: HtmlNode[]): HtmlElement | undefined {
  for (const node of nodes.filter(isElement)) {
    if (node.tag === 'img') return node;
    const found = findImg(node.children);
    if (found) return found;
  }
  return undefined;
}

function imagesIn(nodes: HtmlNode[]): HtmlElement[] {
  return nodes
    .filter(isElement)
    .flatMap((node) => (node.tag === 'img' ? [node] : imagesIn(node.children)));
}

function findCaption(element: HtmlElement): string {
  if (element.tag === 'figcaption') return textOf(element);
  return element.children.filter(isElement).map(findCaption).join('');
}

/** Turns the content of an article into blocks, in reading order. */
export function toBlocks(nodes: HtmlNode[], resolve: ImageResolver): Block[] {
  const blocks: Block[] = [];
  for (const node of nodes) {
    if (!isElement(node)) {
      const text = node.replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'paragraph', content: [{ text }] });
      continue;
    }
    const heading = /^h([1-6])$/.exec(node.tag);
    if (heading) {
      const text = plainText(node);
      if (text) blocks.push({ type: 'heading', level: +heading[1], text });
    } else if (node.tag === 'p') {
      const content = tidyInlines(inlinesOf(node.children));
      if (content.length > 0) blocks.push({ type: 'paragraph', content });
      // Markdown puts images inside paragraphs (and links around them).
      for (const img of imagesIn(node.children)) {
        blocks.push(...imageBlock(img, resolve));
      }
    } else if (node.tag === 'ul' || node.tag === 'ol') {
      const items = listItems(node, 0);
      if (items.length > 0) {
        blocks.push({ type: 'list', ordered: node.tag === 'ol', items });
      }
    } else if (node.tag === 'figure' || node.tag === 'img') {
      blocks.push(...imageBlock(node, resolve));
    } else if (node.tag === 'pre') {
      blocks.push({ type: 'code', text: textOf(node).replace(/\n+$/, '') });
    } else if (node.tag === 'table') {
      blocks.push({ type: 'table', rows: tableRows(node) });
    } else if (!SKIPPED.has(node.tag)) {
      blocks.push(...toBlocks(node.children, resolve));
    }
  }
  return blocks;
}

/**
 * Splits blocks at each top-level heading (h2), so an answer can be revealed
 * one part at a time. What comes before the first one is the introduction.
 */
export function toSections(blocks: Block[]): {
  intro: Block[];
  sections: Section[];
} {
  const intro: Block[] = [];
  const sections: Section[] = [];
  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      sections.push({ heading: block.text, blocks: [] });
    } else {
      (sections[sections.length - 1]?.blocks ?? intro).push(block);
    }
  }
  return { intro, sections };
}

/** Rewrites every link: relative ones made absolute, say. */
export function mapLinks(
  blocks: Block[],
  resolve: (href: string) => string,
): Block[] {
  const runs = (content: Inline[]) =>
    content.map((run) =>
      run.href ? { ...run, href: resolve(run.href) } : run,
    );
  return blocks.map((block) => {
    if (block.type === 'paragraph') {
      return { ...block, content: runs(block.content) };
    }
    if (block.type === 'list') {
      return {
        ...block,
        items: block.items.map((item) => ({
          ...item,
          content: runs(item.content),
        })),
      };
    }
    return block;
  });
}

/** One reading, from any source, in the form the app shows. */
export interface Reading {
  id: string;
  title: string;
  /**
   * A question hides its answer and reveals it a section at a time; a
   * reading shows everything.
   */
  kind: 'question' | 'reading';
  source: string;
  author: string;
  license: string;
  /** Where the original is. */
  url: string;
  fetchedAt: string;
  /** For personal copies: a reminder never to publish them. */
  notice?: string;
  intro: Block[];
  sections: Section[];
  /** A heading to list it under, within its source. */
  group?: string;
}

export interface LibraryItem {
  id: string;
  title: string;
  kind: Reading['kind'];
  /** Relative to the index file. */
  file: string;
  /** A heading to list it under, within its source. */
  group?: string;
}

export interface LibrarySource {
  name: string;
  author: string;
  license: string;
  url: string;
  /** A copy for personal study: never to be published. */
  personal: boolean;
  items: LibraryItem[];
}

export interface LibraryIndex {
  sources: LibrarySource[];
}
