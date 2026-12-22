import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodeEntities,
  findElement,
  parseHtml,
  textOf,
  type HtmlElement,
} from '../src/sources/html.ts';

test('elements nest and keep their attributes', () => {
  const [div] = parseHtml('<div class="box" id=main><p>Hi</p></div>');
  assert.deepEqual(div, {
    tag: 'div',
    attrs: { class: 'box', id: 'main' },
    children: [{ tag: 'p', attrs: {}, children: ['Hi'] }],
  });
});

test('void and self-closing elements take no children', () => {
  const [p] = parseHtml('<p>a<br>b<img src="x.png"/>c</p>') as HtmlElement[];
  assert.deepEqual(
    p.children.map((child) => (typeof child === 'string' ? child : child.tag)),
    ['a', 'br', 'b', 'img', 'c'],
  );
});

test('entities are decoded in text and attributes', () => {
  const [a] = parseHtml(
    '<a title="Tom&#x27;s &quot;page&quot;">1 &lt; 2 &amp;&amp; 3&#62;2</a>',
  ) as HtmlElement[];
  assert.equal(a.attrs.title, 'Tom\'s "page"');
  assert.equal(textOf(a), '1 < 2 && 3>2');
});

test('unknown entities are left as they are', () => {
  assert.equal(decodeEntities('&madeup; &amp;'), '&madeup; &');
});

test('a number beyond Unicode is left as written instead of failing', () => {
  assert.equal(decodeEntities('&#99999999; &#x41;'), '&#99999999; A');
});

test('a ">" inside a quoted attribute does not end the tag', () => {
  const [img] = parseHtml('<img alt="a > b" src="x">') as HtmlElement[];
  assert.equal(img.attrs.alt, 'a > b');
  assert.equal(img.attrs.src, 'x');
});

test('script contents stay raw text, even when they look like tags', () => {
  const nodes = parseHtml('<script id="data">{"a":"<b>"}</script><p>after</p>');
  const script = findElement(nodes, (el) => el.tag === 'script');
  assert.equal(script?.children[0], '{"a":"<b>"}');
  assert.equal(
    findElement(nodes, (el) => el.tag === 'p')?.children[0],
    'after',
  );
});

test('comments are dropped and stray closing tags are ignored', () => {
  const [p] = parseHtml('<p>a<!-- note -->b</span>c</p>') as HtmlElement[];
  assert.equal(textOf(p), 'abc');
});

test('findElement searches depth first', () => {
  const nodes = parseHtml('<div><span><b>first</b></span></div><b>second</b>');
  assert.equal(textOf(findElement(nodes, (el) => el.tag === 'b')!), 'first');
});
