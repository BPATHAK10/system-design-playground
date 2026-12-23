import { findKind } from '../content/components.ts';
import { copiesOf, type Design } from '../model/design.ts';
import { COSTS, HOURS_PER_MONTH } from './cost.ts';
import {
  formatDollars,
  formatMs,
  formatNumber,
  formatPercent,
} from './format.ts';
import {
  NETWORK_MS,
  P50_FACTOR,
  P99_FACTOR,
  type PathLatency,
} from './latency.ts';
import {
  AVERAGE_DAY,
  CACHE_HIT_RATE,
  READ_SHARE,
  REQUESTS_PER_USER_PER_DAY,
  SECONDS_PER_DAY,
  WORST_DAY,
  requestsFrom,
  usersOf,
} from './load.ts';
import type { ScoreReport } from './score.ts';

/** Right within 10%, close within 25%: the defaults agreed for the game. */
export const RIGHT_WITHIN = 0.1;
export const CLOSE_WITHIN = 0.25;

export type Verdict = 'right' | 'close' | 'wrong';

interface Asked {
  id: string;
  prompt: string;
  /** How to get there, one step a line, shown after checking. */
  working: string[];
}

export type Question =
  | (Asked & { kind: 'number'; unit: string; answer: number })
  | (Asked & {
      kind: 'choice';
      options: { value: string; label: string }[];
      answer: string;
    });

const NOTHING = 'nothing';

/** Reads a typed number: "1,000", "$15.18", "83%", "8.3 ms", "1.2k", "1m". */
export function parseGuess(text: string): number | null {
  const cleaned = text
    .toLowerCase()
    .replace(/thousand/g, 'k')
    .replace(/million/g, 'm')
    .replace(/billion/g, 'b')
    .replace(/[\s$%]|ms/g, '');
  // Commas group thousands ("1,000"); one before a single digit or two is
  // a decimal point written the European way ("0,5").
  const decimal = /^-?\d+,\d{1,2}[kmb]?$/.test(cleaned);
  const number = decimal
    ? cleaned.replace(',', '.')
    : cleaned.replace(/,/g, '');
  const match = /^(-?(?:\d+\.?\d*|\.\d+))([kmb]?)$/.exec(number);
  if (!match) return null;
  const scale = { '': 1, k: 1_000, m: 1_000_000, b: 1_000_000_000 }[match[2]]!;
  return Number(match[1]) * scale;
}

/** How near a guess is: within 10% is right, within 25% close. */
export function judge(guess: number, answer: number): Verdict {
  if (answer === 0) return guess === 0 ? 'right' : 'wrong';
  const off = Math.abs(guess - answer) / Math.abs(answer);
  if (off <= RIGHT_WITHIN) return 'right';
  return off <= CLOSE_WITHIN ? 'close' : 'wrong';
}

/**
 * Questions about the design on the board, answered by the simulation, so
 * someone can work each number out first and then see how it's done. They
 * follow the day being shown, except what breaks first, which is always
 * about the worst day.
 */
export function estimateQuestions(
  design: Design,
  report: ScoreReport,
  worstDay: boolean,
): Question[] {
  const scenario = worstDay ? WORST_DAY : AVERAGE_DAY;
  const day = worstDay ? report.worst : report.average;
  const dayName = worstDay ? 'worst day' : 'average day';
  const nameOf = (id: string) => design.nameOf(id);
  // The biggest client is the one the questions are about.
  const client = [...day.latency.keys()]
    .map((id) => design.getNode(id))
    .reduce((a, b) => (usersOf(b) > usersOf(a) ? b : a));
  const clientName = nameOf(client.id);
  const path = day.latency.get(client.id)!;
  const questions: Question[] = [];

  const requests = requestsFrom(client, scenario);
  const perDay = usersOf(client) * REQUESTS_PER_USER_PER_DAY;
  questions.push({
    id: `requests:${client.id}`,
    kind: 'number',
    prompt: `Requests a second from ${clientName} (${dayName})`,
    unit: 'a second',
    answer: requests,
    working: [
      `${formatNumber(usersOf(client))} users × ${REQUESTS_PER_USER_PER_DAY} requests a day = ${formatNumber(perDay)} a day.`,
      `÷ ${formatNumber(SECONDS_PER_DAY)} seconds in a day = ${formatNumber(perDay / SECONDS_PER_DAY)} a second.`,
      ...(worstDay
        ? [
            `× ${WORST_DAY.peak} for the worst day's rush = ${formatNumber(requests)} a second.`,
          ]
        : []),
    ],
  });

  const busiest = day.load.weakestLink.get(client.id);
  if (busiest) {
    const copies = copiesOf(design.getNode(busiest));
    const capacity = findKind(design.getNode(busiest).kind).capacity! * copies;
    const { requests: arriving, ratio } = day.load.nodes.get(busiest)!;
    const each =
      copies > 1
        ? ` (${copies} copies × ${formatNumber(capacity / copies)})`
        : '';
    questions.push({
      id: `load:${busiest}`,
      kind: 'number',
      prompt: `How busy is ${nameOf(busiest)}? (% of its capacity, ${dayName})`,
      unit: '%',
      answer: ratio * 100,
      working: [
        `${nameOf(busiest)} gets ${formatNumber(arriving)} requests a second.`,
        `÷ its capacity of ${formatNumber(capacity)} a second${each} = ${formatNumber(ratio * 100)}%.`,
        `Copies behind a load balancer share traffic evenly; a cache in front answers ${formatPercent(READ_SHARE * CACHE_HIT_RATE)} of requests (${formatPercent(READ_SHARE)} are reads, ${formatPercent(CACHE_HIT_RATE)} of those hit); only actions (${formatPercent(1 - READ_SHARE)}) reach a queue; on the worst day each request makes ${WORST_DAY.queriesPerRequest} database queries.`,
      ],
    });
  }

  questions.push(
    ...latencyQuestions(design, path, clientName, dayName, nameOf),
  );
  questions.push(costQuestion(design, report, nameOf));
  questions.push(breaksQuestion(design, report, nameOf));
  return questions;
}

function latencyQuestions(
  design: Design,
  path: PathLatency,
  clientName: string,
  dayName: string,
  nameOf: (id: string) => string,
): Question[] {
  const full = path.steps.find((step) => step.averageMs === Infinity);
  if (full) {
    return [
      {
        id: `arrives:${full.nodeId}`,
        kind: 'choice',
        prompt: `Do ${clientName}'s answers arrive (${dayName})?`,
        options: [
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No: something is too busy' },
        ],
        answer: 'no',
        working: [
          `${nameOf(full.nodeId)} gets more than its capacity, so requests pile up faster than it answers them: 1 ÷ (capacity − requests) has no answer once requests reach capacity.`,
        ],
      },
    ];
  }
  const steps = path.steps.map((step) => {
    const capacity = findKind(design.getNode(step.nodeId).kind).capacity!;
    const copies = copiesOf(design.getNode(step.nodeId));
    const calls = step.calls > 1 ? `, × ${step.calls} calls` : '';
    // Each copy takes its share of the requests.
    const share = copies > 1 ? ` (each of ${copies} copies)` : '';
    return `${nameOf(step.nodeId)}${share}: 1 ÷ (${formatNumber(capacity)} − ${formatNumber(step.ratio * capacity)}) s = ${formatMs(step.averageMs)}${calls}.`;
  });
  const waiting = path.steps.reduce((sum, s) => sum + s.calls * s.averageMs, 0);
  const hops = path.steps.reduce(
    (sum, s) => sum + (s.calls * s.networkMs) / NETWORK_MS,
    0,
  );
  // The first trip, from the user's device, is never counted.
  const hopLines =
    hops > 0
      ? [
          `+ ${hops} ${hops === 1 ? 'hop' : 'hops'} × ${NETWORK_MS} ms = ${formatMs(hops * NETWORK_MS)} on the network (the first trip, from the user, isn't counted).`,
        ]
      : [];
  const percentile = (
    name: string,
    factor: number,
    answer: number,
    why: string,
  ): Question => ({
    id: `${name}:${path.steps[0].nodeId}`,
    kind: 'number',
    prompt: `${name} of ${clientName}'s slowest request, in ms (${dayName})`,
    unit: 'ms',
    answer,
    working: [
      'Each part averages 1 ÷ (capacity − requests a second):',
      ...steps,
      `Waiting adds up to ${formatMs(waiting)}; × ${factor.toFixed(2)} (${why}) = ${formatMs(waiting * factor)}.`,
      ...hopLines,
      `= ${formatMs(answer)}.`,
    ],
  });
  return [
    percentile(
      'p50',
      P50_FACTOR,
      path.p50Ms!,
      'ln 2: half of requests wait less',
    ),
    percentile('p99', P99_FACTOR, path.p99Ms!, 'ln 100: 1 in 100 waits more'),
  ];
}

function costQuestion(
  design: Design,
  report: ScoreReport,
  nameOf: (id: string) => string,
): Question {
  const working: string[] = [];
  for (const line of report.cost.lines) {
    const price = COSTS.kinds[design.getNode(line.nodeId).kind];
    const parts: string[] = [];
    if (price.hourly) {
      parts.push(`${formatDollars(price.hourly)} × ${HOURS_PER_MONTH} hours`);
    }
    if (price.monthly) parts.push(`${formatDollars(price.monthly)} a month`);
    if (price.perMillionRequests) {
      parts.push(
        `${formatNumber(line.millionRequests)} million requests × ${formatDollars(price.perMillionRequests)}`,
      );
    }
    if (parts.length === 0) continue;
    working.push(
      `${nameOf(line.nodeId)}: ${parts.join(' + ')} = ${formatDollars(line.fixed + line.usage)}.`,
    );
  }
  working.push(`Total: ${formatDollars(report.cost.total)} a month.`);
  if (report.cost.unpriced.length > 0) {
    working.push(`Not priced: ${report.cost.unpriced.map(nameOf).join(', ')}.`);
  }
  return {
    id: 'cost',
    kind: 'number',
    prompt: 'What does it cost a month on AWS, in dollars?',
    unit: '$',
    answer: report.cost.total,
    working,
  };
}

function breaksQuestion(
  design: Design,
  report: ScoreReport,
  nameOf: (id: string) => string,
): Question {
  const loaded = [...report.worst.load.nodes].sort(
    ([, a], [, b]) => b.ratio - a.ratio,
  );
  const [busiestId, busiest] = loaded[0] ?? [];
  const breaks = busiest && busiest.ratio > 1;
  const options = design.nodes
    .filter((node) => report.worst.load.nodes.has(node.id))
    .map((node) => ({ value: node.id, label: nameOf(node.id) }));
  options.push({ value: NOTHING, label: 'Nothing: it holds' });
  return {
    id: 'breaks',
    kind: 'choice',
    prompt: 'What breaks first on the worst day?',
    options,
    answer: breaks ? busiestId! : NOTHING,
    working: [
      `The worst day brings ${WORST_DAY.peak}× the traffic, and each request makes ${WORST_DAY.queriesPerRequest} database queries.`,
      busiest
        ? `The busiest part is ${nameOf(busiestId!)} at ${formatNumber(busiest.ratio * 100)}% (${formatNumber(busiest.requests)} a second).`
        : 'Nothing gets any traffic.',
      breaks
        ? 'Over 100% it gets more than it can handle, so it breaks first.'
        : 'Nothing goes over 100%, so it holds.',
    ],
  };
}
