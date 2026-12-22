/** An element of a parsed page; text stays as plain, decoded strings. */
export interface HtmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

export type HtmlNode = HtmlElement | string;

// Elements that never have children or a closing tag.
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);
// Their contents are code, not markup, so a "<" inside must not open a tag.
const RAW_TEXT = new Set(['script', 'style']);

const TOKEN =
  /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;
const ATTRIBUTE =
  /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
// The only names pages rendered by React use; everything else is UTF-8.
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name.startsWith('#')) {
      const hex = name[1] === 'x' || name[1] === 'X';
      const code = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
      // Beyond Unicode: left as written rather than failing the whole page.
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return NAMED_ENTITIES[name] ?? entity;
  });
}

function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [, name, double, single, bare] of source.matchAll(ATTRIBUTE)) {
    attrs[name.toLowerCase()] = decodeEntities(double ?? single ?? bare ?? '');
  }
  return attrs;
}

/**
 * Parses well-formed HTML, as server-rendered pages have, into a tree. A
 * stray closing tag is ignored; an unclosed element ends with its parent.
 */
export function parseHtml(html: string): HtmlNode[] {
  const root: HtmlElement = { tag: '', attrs: {}, children: [] };
  const open = [root];
  const tokens = new RegExp(TOKEN);
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(html))) {
    const [token, closing, opening, attributes] = match;
    const parent = open[open.length - 1];
    if (closing) {
      const at = open.findLastIndex((el) => el.tag === closing.toLowerCase());
      if (at > 0) open.length = at;
    } else if (opening) {
      const element: HtmlElement = {
        tag: opening.toLowerCase(),
        attrs: parseAttributes(attributes),
        children: [],
      };
      parent.children.push(element);
      if (RAW_TEXT.has(element.tag)) {
        const end = html.indexOf(`</${element.tag}`, tokens.lastIndex);
        const stop = end === -1 ? html.length : end;
        element.children.push(html.slice(tokens.lastIndex, stop));
        tokens.lastIndex = html.indexOf('>', stop) + 1 || html.length;
      } else if (
        !VOID.has(element.tag) &&
        !attributes.trimEnd().endsWith('/')
      ) {
        open.push(element);
      }
    } else if (!token.startsWith('<!--')) {
      parent.children.push(decodeEntities(token));
    }
  }
  return root.children;
}

export function isElement(node: HtmlNode): node is HtmlElement {
  return typeof node !== 'string';
}

/** All the text inside a node, as a reader would see it unformatted. */
export function textOf(node: HtmlNode): string {
  if (!isElement(node)) return node;
  if (RAW_TEXT.has(node.tag)) return '';
  return node.children.map(textOf).join('');
}

/** The first element, depth first, that matches. */
export function findElement(
  nodes: HtmlNode[],
  matches: (element: HtmlElement) => boolean,
): HtmlElement | undefined {
  for (const node of nodes) {
    if (!isElement(node)) continue;
    if (matches(node)) return node;
    const found = findElement(node.children, matches);
    if (found) return found;
  }
  return undefined;
}
