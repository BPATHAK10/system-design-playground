import { findKind } from '../content/components.ts';
import type { Design } from '../model/design.ts';
import { COSTS } from '../simulation/cost.ts';
import {
  NETWORK_MS,
  P50_FACTOR,
  P99_FACTOR,
  type PathLatency,
} from '../simulation/latency.ts';
import { formatDollars, formatMs } from '../simulation/format.ts';
import {
  compareSnapshots,
  takeSnapshot,
  type Snapshot,
} from '../simulation/compare.ts';
import type { Grade, ScoreReport } from '../simulation/score.ts';
import { element, foldOnPressOutside, section } from './dom.ts';

const GRADE_TONE: Record<Grade, string> = {
  A: 'fine',
  B: 'fine',
  C: 'busy',
  D: 'over',
};

function scoreBar(score: number): HTMLElement {
  const tone = score >= 7 ? 'fine' : score >= 4 ? 'busy' : 'over';
  const bar = element('span', 'score-bar');
  bar.style.setProperty('--fill', `${score * 10}%`);
  bar.style.setProperty('--color', `var(--status-${tone})`);
  return bar;
}

/**
 * Always shows the design's grade as one letter; unfolded, it shows the five
 * scores with every lost point, how long the slowest request takes and why,
 * what it would cost on AWS, and two saved versions side by side.
 */
export function createScorePanel(
  panel: HTMLDetailsElement,
  showMe: (nodeId: string) => void,
): {
  update(design: Design, report: ScoreReport | null, worstDay: boolean): void;
} {
  const body = panel.querySelector<HTMLElement>('.flow-body')!;
  const letter = panel.querySelector<HTMLElement>('.score-letter')!;
  foldOnPressOutside(panel);

  const showMeButton = (nodeId: string) => {
    const button = element('button', 'fix-action', 'Show me');
    button.setAttribute('type', 'button');
    button.addEventListener('click', () => showMe(nodeId));
    return button;
  };

  type Slot = 'a' | 'b';
  const snapshots: Partial<Record<Slot, Snapshot>> = {};
  let shown: {
    design: Design;
    report: ScoreReport | null;
    worstDay: boolean;
  } | null = null;

  const save = (slot: Slot) => {
    if (!shown?.report) return;
    const time = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
    snapshots[slot] = takeSnapshot(shown.design, shown.report, time);
    render();
  };
  const forget = () => {
    delete snapshots.a;
    delete snapshots.b;
    render();
  };

  function render(): void {
    if (!shown) return;
    const { design, report, worstDay } = shown;
    panel.hidden = design.nodes.length === 0;
    if (!report) {
      letter.textContent = '–';
      letter.className = 'score-letter';
      body.replaceChildren(
        element('h2', 'drawer-title', 'Score'),
        element(
          'p',
          'drawer-lede',
          'Connect a client to something to get a score.',
        ),
      );
      return;
    }
    const tone = GRADE_TONE[report.grade];
    letter.textContent = report.grade;
    letter.className = `score-letter status-${tone}`;
    const nameOf = (id: string) => {
      const node = design.getNode(id);
      return node.label ?? findKind(node.kind).label;
    };

    const dimensions = element('ul', 'score-dimensions');
    for (const dimension of report.dimensions) {
      const item = element('li');
      const heading = element('div', 'score-row');
      heading.append(
        element('strong', '', dimension.label),
        scoreBar(dimension.score),
        element('span', 'score-value', `${dimension.score}/10`),
      );
      item.append(heading, element('p', 'score-question', dimension.question));
      for (const deduction of dimension.deductions) {
        const line = element('p', 'score-deduction');
        line.append(
          element('span', 'score-points', `−${deduction.points}`),
          document.createTextNode(` ${deduction.reason}`),
        );
        if (deduction.nodeId) line.append(' ', showMeButton(deduction.nodeId));
        item.append(line);
      }
      dimensions.append(item);
    }

    const day = worstDay ? report.worst : report.average;
    const speed = [...day.latency].map(([clientId, path]) =>
      latencyCard(nameOf(clientId), path, nameOf),
    );
    speed.push(
      element(
        'p',
        'score-note',
        `Each part averages 1 ÷ (capacity − requests a second). Half of requests wait less than ${P50_FACTOR.toFixed(2)}× that (p50) and 1 in 100 waits more than ${P99_FACTOR.toFixed(1)}× it (p99). Each hop adds ${NETWORK_MS} ms, a round trip within a data center in the primer's latency numbers; the trip from the user's device isn't counted.`,
      ),
    );

    body.replaceChildren(
      element('p', `eyebrow status-${tone}`, `Grade ${report.grade}`),
      element('h2', 'drawer-title', `Score: ${report.overall} out of 10`),
      element(
        'p',
        'drawer-lede',
        'Five questions, 10 points each, checked on an average day and the worst day. Every lost point says why.',
      ),
      dimensions,
      section(
        `Slowest request, ${worstDay ? 'worst day' : 'average day'}`,
        speed,
      ),
      costSection(report, nameOf),
      compareSection(snapshots, save, forget),
    );
  }

  return {
    update(design, report, worstDay) {
      shown = { design, report, worstDay };
      render();
    },
  };
}

function compareSection(
  snapshots: Partial<Record<'a' | 'b', Snapshot>>,
  save: (slot: 'a' | 'b') => void,
  forget: () => void,
): HTMLElement {
  const actions = element('div', 'compare-actions');
  for (const slot of ['a', 'b'] as const) {
    const name = slot.toUpperCase();
    const saved = snapshots[slot];
    const button = element(
      'button',
      'secondary-button',
      saved ? `Replace ${name} (${saved.takenAt})` : `Save as ${name}`,
    );
    button.setAttribute('type', 'button');
    button.addEventListener('click', () => save(slot));
    actions.append(button);
  }
  const content: HTMLElement[] = [
    element(
      'p',
      'score-note',
      'Save the board as A, change it, save it as B, and see which does better.',
    ),
    actions,
  ];
  const { a, b } = snapshots;
  if (a && b) {
    const table = element('div', 'compare-table');
    const head = element('div', 'compare-row compare-head');
    head.append(
      element('span', 'compare-label'),
      element('span', '', `A (${a.takenAt})`),
      element('span', '', `B (${b.takenAt})`),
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
    content.push(table);
  } else if (a || b) {
    const saved = a ? 'A' : 'B';
    const missing = a ? 'B' : 'A';
    content.push(
      element(
        'p',
        'score-note',
        `${saved} is saved. Change the board, then save it as ${missing}.`,
      ),
    );
  }
  if (a || b) {
    const clear = element('button', 'secondary-button', 'Forget both');
    clear.setAttribute('type', 'button');
    clear.addEventListener('click', forget);
    content.push(clear);
  }
  return section('Compare', content);
}

function latencyCard(
  clientName: string,
  path: PathLatency,
  nameOf: (id: string) => string,
): HTMLElement {
  const card = element('div', 'score-card');
  const summary =
    path.p50Ms === null || path.p99Ms === null
      ? 'Too busy: requests pile up and answers never arrive.'
      : `p50 ${formatMs(path.p50Ms)} · p99 ${formatMs(path.p99Ms)}`;
  card.append(element('strong', '', clientName), element('p', '', summary));
  const steps = element('ol', 'score-steps');
  for (const step of path.steps) {
    const calls = step.calls > 1 ? ` × ${step.calls}` : '';
    const average =
      step.averageMs === Infinity
        ? 'full'
        : `${formatMs(step.averageMs)} average`;
    const hop = step.networkMs > 0 ? ` + ${formatMs(step.networkMs)} hop` : '';
    steps.append(
      element(
        'li',
        '',
        `${nameOf(step.nodeId)}: ${average}${hop}${calls} (${Math.round(step.ratio * 100)}% busy)`,
      ),
    );
  }
  card.append(steps);
  return card;
}

function costSection(
  report: ScoreReport,
  nameOf: (id: string) => string,
): HTMLElement {
  const { cost } = report;
  const rows = element('ul', 'score-costs');
  const lines = [...cost.lines].sort(
    (a, b) => b.fixed + b.usage - (a.fixed + a.usage),
  );
  for (const line of lines) {
    const usage =
      line.usage > 0
        ? ` (${line.millionRequests.toFixed(1)} million requests)`
        : '';
    const item = element('li');
    item.append(
      element('span', '', `${nameOf(line.nodeId)}: ${line.resource}${usage}`),
      element('span', 'score-value', formatDollars(line.fixed + line.usage)),
    );
    rows.append(item);
  }
  const content: HTMLElement[] = [rows];
  if (cost.unpriced.length > 0) {
    content.push(
      element(
        'p',
        'score-note',
        `Not priced: ${cost.unpriced.map(nameOf).join(', ')}. Run by someone else, or no AWS equivalent in the Terraform export.`,
      ),
    );
  }
  content.push(
    element(
      'p',
      'score-note',
      `Usage is billed on an average day. ${COSTS.note} Source: ${COSTS.source}, read ${COSTS.read}.`,
    ),
  );
  return section(`Cost: ${formatDollars(cost.total)} a month`, content);
}
