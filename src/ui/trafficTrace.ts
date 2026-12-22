import { formatMs } from '../simulation/format.ts';
import type { Trip, TripReport } from '../simulation/requests.ts';
import { element } from './dom.ts';

function button(text: string, onClick: () => void): HTMLElement {
  const b = element('button', 'secondary-button', text);
  b.setAttribute('type', 'button');
  b.addEventListener('click', onClick);
  return b;
}

/** While the followed request is still on its way. */
export function renderWaiting(
  container: HTMLElement,
  from: string,
  onStop: () => void,
): void {
  const actions = element('div', 'trace-actions');
  actions.append(button('Stop', onStop));
  container.replaceChildren(
    element('h3', '', `Following a request from ${from}…`),
    element(
      'p',
      '',
      'It moves larger than the others. Slow it down to watch each hop.',
    ),
    actions,
  );
}

/**
 * One request's trip, hop by hop: the network time to reach each part and
 * the time the part takes at its load, what happened to it, and how that
 * compares with the score.
 */
export function renderTrace(
  container: HTMLElement,
  {
    trip,
    report,
    nameOf,
    p50Ms,
    p99Ms,
    onAnother,
    onStop,
  }: {
    trip: Trip;
    report: TripReport;
    nameOf: (id: string) => string;
    p50Ms: number | null;
    p99Ms: number | null;
    onAnother: () => void;
    onStop: () => void;
  },
): void {
  const table = element('table');
  for (const step of report.steps) {
    const row = element('tr');
    const time =
      step.serviceMs === Infinity
        ? 'full'
        : `${step.networkMs ? `${formatMs(step.networkMs)} + ` : ''}${formatMs(step.serviceMs)}`;
    row.append(element('td', '', nameOf(step.nodeId)), element('td', '', time));
    table.append(row);
  }
  const notes: string[] = [];
  const { dropped } = report;
  if (dropped) {
    const share = Math.round((1 - 1 / dropped.ratio) * 10);
    notes.push(
      dropped.why === 'down'
        ? `Dropped at ${nameOf(dropped.at)}: it's down, so nothing there answers.`
        : `Dropped at ${nameOf(dropped.at)}: it gets ${Math.round(dropped.ratio * 100)}% of what it can handle, so about ${share} in 10 requests fail.`,
    );
  } else {
    const total = element('tr', 'trace-total');
    total.append(
      element('td', '', 'This request'),
      element(
        'td',
        '',
        report.totalMs === Infinity
          ? 'never'
          : `about ${formatMs(report.totalMs)}`,
      ),
    );
    table.append(total);
    if (trip.answeredAt) {
      notes.push(
        `Answered by ${nameOf(trip.answeredAt)}, so it went no further.`,
      );
    }
  }
  const handedTo = trip.legs.flatMap((leg) =>
    leg.type === 'hand-off' && leg.trip.legs[0]?.type === 'travel'
      ? [leg.trip.legs[0].to]
      : [],
  );
  if (handedTo.length > 0) {
    notes.push(
      `It handed work to ${handedTo.map(nameOf).join(' and ')}; nobody waited for that.`,
    );
  }
  notes.push(
    `Each line: the network hop to reach it (${formatMs(0.5)}, none from the user's device) plus its average time at its load.`,
  );
  if (p50Ms !== null && p99Ms !== null) {
    notes.push(
      `Score, for the slowest kind of request: half take under ${formatMs(p50Ms)}, 1 in 100 over ${formatMs(p99Ms)}.`,
    );
  }
  const actions = element('div', 'trace-actions');
  actions.append(button('Follow another', onAnother), button('Stop', onStop));
  container.replaceChildren(
    element(
      'h3',
      '',
      `One ${trip.read ? 'read' : 'write'} from ${nameOf(trip.from)}`,
    ),
    table,
    ...notes.map((note) => element('p', '', note)),
    actions,
  );
}
