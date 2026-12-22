import { marked } from 'marked';
import {
  mapLinks,
  toBlocks,
  toSections,
  type Block,
  type ImageResolver,
  type Section,
} from './article.ts';
import { isElement, parseHtml, textOf } from './html.ts';

export interface Converted {
  title: string;
  intro: Block[];
  sections: Section[];
}

function absolute(href: string, base: string): string {
  try {
    return new URL(href, base).href;
  } catch {
    return href;
  }
}

/**
 * Turns Markdown into a reading: its first # heading is the title and each
 * ## heading starts a section. Relative links point back to `linkBase`, the
 * original page; images are made absolute against `imageBase`, then passed
 * to `resolveImage` to say where the copy lives.
 */
export function markdownToReading(
  markdown: string,
  {
    linkBase,
    imageBase,
    resolveImage,
  }: {
    linkBase: string;
    imageBase: string;
    resolveImage: ImageResolver;
  },
): Converted {
  const html = marked.parse(markdown, { async: false });
  const nodes = parseHtml(html);
  const heading = nodes.find((node) => isElement(node) && node.tag === 'h1');
  const body = nodes.filter((node) => node !== heading);
  const blocks = toBlocks(body, (src) =>
    resolveImage(absolute(src, imageBase)),
  );
  return {
    title: heading ? textOf(heading).trim() : '',
    ...toSections(mapLinks(blocks, (href) => absolute(href, linkBase))),
  };
}

/**
 * Splits one long Markdown file into its chapters, at each # heading. A "#"
 * starting a line inside a fenced code block (a shell comment) doesn't count.
 */
export function splitChapters(
  markdown: string,
): { title: string; markdown: string }[] {
  const chapters: { title: string; lines: string[] }[] = [];
  let inCode = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    const heading = !inCode && /^# (.+)$/.exec(line);
    if (heading) chapters.push({ title: heading[1].trim(), lines: [] });
    chapters.at(-1)?.lines.push(line);
  }
  return chapters.map(({ title, lines }) => ({
    title,
    markdown: lines.join('\n'),
  }));
}

/**
 * Reads the simple YAML front matter guides start with: `key: value` lines
 * and lists of `- item` lines under a key.
 */
export function parseFrontMatter(markdown: string): {
  data: Record<string, string | string[]>;
  body: string;
} {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(markdown);
  if (!match) return { data: {}, body: markdown };
  const data: Record<string, string | string[]> = {};
  let listKey = '';
  for (const line of match[1].split('\n')) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    const pair = /^([\w-]+):\s*(.*)$/.exec(line);
    if (item && listKey) {
      (data[listKey] as string[]).push(unquote(item[1]));
    } else if (pair && pair[2] === '') {
      listKey = pair[1];
      data[listKey] = [];
    } else if (pair) {
      listKey = '';
      data[pair[1]] = unquote(pair[2]);
    }
  }
  return { data, body: markdown.slice(match[0].length) };
}

const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2');
