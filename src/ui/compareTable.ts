import { compareSnapshots, type Snapshot } from '../simulation/compare.ts';
import { element } from './dom.ts';

/**
 * Two snapshots side by side, the better one ticked on each row. On a phone
 * each row stacks: its name, then A and B (see .compare-row in the CSS).
 */
export function compareTable(
  a: Snapshot,
  b: Snapshot,
  names: [string, string] = [`A (${a.takenAt})`, `B (${b.takenAt})`],
): HTMLElement {
  const table = element('div', 'compare-table');
  const head = element('div', 'compare-row compare-head');
  head.append(
    element('span', 'compare-label'),
    element('span', '', names[0]),
    element('span', '', names[1]),
  );
  table.append(head);
  for (const row of compareSnapshots(a, b)) {
    const line = element('div', 'compare-row');
    const value = (text: string, better: boolean) =>
      element(
        'span',
        better ? 'compare-better' : '',
        better ? `${text} ✓` : text,
      );
    line.append(
      element('span', 'compare-label', row.label),
      value(`A: ${row.a}`, row.better === 'a'),
      value(`B: ${row.b}`, row.better === 'b'),
    );
    table.append(line);
  }
  return table;
}
