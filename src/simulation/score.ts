import { findKind } from '../content/components.ts';
import { copiesOf, serviceOf, type Design } from '../model/design.ts';
import { formatPercent } from './format.ts';
import { adviseConnection } from './connections.ts';
import { COSTS, computeCost, type CostReport } from './cost.ts';
import { computeLatency, type PathLatency } from './latency.ts';
import {
  AVERAGE_DAY,
  BUSY_AT,
  computeLoad,
  dailyUsers,
  DATABASES,
  type Health,
  isAnswered,
  type LoadReport,
  MESSAGING,
  offTheRequestPath,
  reachableFrom,
  requestRoutes,
  SCHEDULED,
  SMALL_SCALE,
  WORST_DAY,
} from './load.ts';

export interface Deduction {
  points: number;
  reason: string;
  /** The component to point at, when there is one. */
  nodeId?: string;
}

export type DimensionId =
  'performance' | 'scalability' | 'reliability' | 'cost' | 'operability';

export interface Dimension {
  id: DimensionId;
  label: string;
  question: string;
  /** 0 to 10: 10 minus the deductions. */
  score: number;
  deductions: Deduction[];
  /** Context for the points lost, when the number alone would mislead. */
  note?: string;
}

export type Grade = 'A' | 'B' | 'C' | 'D';

export interface Day {
  load: LoadReport;
  latency: Map<string, PathLatency>;
}

export interface ScoreReport {
  grade: Grade;
  /** The average of the five scores, to one decimal. */
  overall: number;
  dimensions: Dimension[];
  average: Day;
  worst: Day;
  /** Billed on the average day. */
  cost: CostReport;
}

// Things that aren't yours to keep running.
const NOT_YOURS = new Set(['client', 'external-service']);
const MEASURES = new Set(['metrics', 'logs']);

export function gradeFor(overall: number): Grade {
  if (overall >= 8) return 'A';
  if (overall >= 6) return 'B';
  if (overall >= 4) return 'C';
  return 'D';
}

/**
 * Scores a design out of 10 on five questions, from its simulated average
 * and worst days. Each lost point comes with the reason, so the score can
 * be argued with. Null until a client's requests reach something that
 * answers them.
 */
export function computeScore(design: Design): ScoreReport | null {
  const day = (scenario: typeof AVERAGE_DAY): Day => {
    const load = computeLoad(design, scenario);
    return { load, latency: computeLatency(design, load, scenario) };
  };
  const average = day(AVERAGE_DAY);
  if (average.latency.size === 0) return null;
  // Requests that only pass through a load balancer, or reach monitoring,
  // get no answers: there's nothing yet to score.
  const clients = design.nodes.filter((node) => node.kind === 'client');
  if (!clients.some((client) => isAnswered(design, client.id))) return null;
  const worst = day(WORST_DAY);
  const cost = computeCost(design, average.load);
  const nameOf = (id: string) => design.nameOf(id);

  const dimensions: Dimension[] = [
    {
      id: 'performance',
      label: 'Performance',
      question: 'How fast do users get answers?',
      ...scored(performance(average.load, worst.load, nameOf)),
    },
    {
      id: 'scalability',
      label: 'Scalability',
      question: 'How much more traffic can it take?',
      ...scored(scalability(average.load, nameOf)),
    },
    {
      id: 'reliability',
      label: 'Reliability',
      question: 'Does it survive one machine failing?',
      ...scored(reliability(design, nameOf)),
      ...smallScaleNote(design),
    },
    {
      id: 'cost',
      label: 'Cost',
      question: 'Does it pay only for what it needs?',
      ...scored(spare(design, worst.load)),
    },
    {
      id: 'operability',
      label: 'Operability',
      question: 'Would you know when it breaks?',
      ...scored(operability(design, nameOf)),
    },
  ];
  const sum = dimensions.reduce((total, { score }) => total + score, 0);
  const overall = Math.round((sum / dimensions.length) * 10) / 10;
  return {
    grade: gradeFor(overall),
    overall,
    dimensions,
    average,
    worst,
    cost,
  };
}

/** Lost reliability points are still lost, but early on they can wait. */
function smallScaleNote(design: Design): { note?: string } {
  if (singlePointsOfFailure(design).length === 0) return {};
  if (dailyUsers(design) >= SMALL_SCALE) return {};
  return {
    note: 'Under 100,000 daily users, one of each is a fine way to start. These points are about what happens when a machine fails: add copies when an outage would hurt.',
  };
}

function scored(deductions: Deduction[]) {
  const lost = deductions.reduce((total, { points }) => total + points, 0);
  return { score: Math.max(0, 10 - lost), deductions };
}

const PERFORMANCE: Record<
  'average' | 'worst',
  Partial<Record<Health, { points: number; outcome: string }>>
> = {
  average: {
    failing: { points: 8, outcome: 'some requests fail on an average day' },
    slow: { points: 4, outcome: 'answers are slow on an average day' },
    delayed: { points: 2, outcome: 'background work falls behind every day' },
  },
  worst: {
    failing: { points: 4, outcome: 'some requests fail on the worst day' },
    slow: { points: 2, outcome: 'answers are slow on the worst day' },
    delayed: {
      points: 1,
      outcome: 'background work falls behind on the worst day',
    },
  },
};

/** Users' experience on both days, judged by the worst-off client. */
function performance(
  average: LoadReport,
  worst: LoadReport,
  nameOf: (id: string) => string,
): Deduction[] {
  const deductions: Deduction[] = [];
  for (const [day, load] of [
    ['average', average],
    ['worst', worst],
  ] as const) {
    let found: Deduction | undefined;
    for (const [clientId, health] of load.health) {
      const rule = PERFORMANCE[day][health];
      if (!rule || (found && found.points >= rule.points)) continue;
      const weakest = load.weakestLink.get(clientId)!;
      const ratio = load.nodes.get(weakest)?.ratio ?? 0;
      found = {
        points: rule.points,
        reason: `${nameOf(clientId)}: ${rule.outcome}. ${nameOf(weakest)} is at ${formatPercent(ratio)} of what it can handle.`,
        nodeId: weakest,
      };
    }
    if (found) deductions.push(found);
  }
  return deductions;
}

// Room to grow, as a multiple of today's traffic, and what's lost below it.
// 4× takes the worst day (3×) while staying under busy (75%).
const HEADROOM = [
  { atLeast: 4, points: 0 },
  { atLeast: 3, points: 2 },
  { atLeast: 2, points: 4 },
  { atLeast: 1 / BUSY_AT, points: 6 },
  { atLeast: 1, points: 8 },
  { atLeast: 0, points: 10 },
];

/** How many times today's traffic fits before the busiest part is full. */
function scalability(
  load: LoadReport,
  nameOf: (id: string) => string,
): Deduction[] {
  let busiest: string | undefined;
  for (const [id, { ratio }] of load.nodes) {
    if (!busiest || ratio > load.nodes.get(busiest)!.ratio) busiest = id;
  }
  if (!busiest) return [];
  const ratio = load.nodes.get(busiest)!.ratio;
  const headroom = ratio > 0 ? 1 / ratio : Infinity;
  const { points } = HEADROOM.find(({ atLeast }) => headroom >= atLeast)!;
  if (points === 0) return [];
  const reason =
    ratio >= 1
      ? `${nameOf(busiest)} already gets more than it can handle (${formatPercent(ratio)}).`
      : `${nameOf(busiest)} is at ${formatPercent(ratio)}: about ${headroom.toFixed(1)}× today's traffic would fill it, and the worst day brings 3×.`;
  return [{ points, reason, nodeId: busiest }];
}

/**
 * Components users wait on, the same way latency counts them: not what
 * databases copy to, what queues hand work to, or monitoring.
 */
function waitedOn(design: Design): Set<string> {
  const { clients, forward } = requestRoutes(design);
  const seen = new Set<string>();
  const stack = clients.flatMap((client) => forward(client.id));
  while (stack.length > 0) {
    const id = stack.pop()!;
    const { kind } = design.getNode(id);
    if (seen.has(id) || offTheRequestPath(kind)) continue;
    seen.add(id);
    if (!MESSAGING.has(kind) && !DATABASES.has(kind)) {
      stack.push(...forward(id));
    }
  }
  return seen;
}

/** Every component a client's requests reach, behind queues too. */
export function reachedByTraffic(design: Design): Set<string> {
  const { clients, forward } = requestRoutes(design);
  return reachableFrom(
    clients.map((client) => client.id),
    forward,
  );
}

/**
 * Single points of failure: components users wait on with no copy to take
 * over.
 */
export function singlePointsOfFailure(design: Design): string[] {
  return withoutCopy(design, waitedOn(design));
}

/**
 * Those of `ids` with no copy to take over if one fails. A copy is another
 * of the same kind that the same caller also uses, or, for a database, one
 * it copies its changes to or from. Managed services keep their own copies.
 */
export function withoutCopy(design: Design, ids: Iterable<string>): string[] {
  const { forward } = requestRoutes(design);
  // A copy is another of the same service; a database's copy is any of its
  // kind it copies changes to or from (a replica or standby).
  const sameService = (a: string, b: string) =>
    a !== b && serviceOf(design.getNode(a)) === serviceOf(design.getNode(b));
  const sameKind = (a: string, b: string) =>
    a !== b && design.getNode(a).kind === design.getNode(b).kind;
  return [...ids].filter((id) => {
    const node = design.getNode(id);
    const { kind } = node;
    if (NOT_YOURS.has(kind) || findKind(kind).redundant) return false;
    // Several copies of it: one failing leaves the others.
    if (copiesOf(node) > 1) return false;
    const callers = design.nodes.filter((node) =>
      forward(node.id).includes(id),
    );
    const sharesCaller = callers.some((caller) =>
      forward(caller.id).some((other) => sameService(other, id)),
    );
    const replicated =
      DATABASES.has(kind) &&
      design.cables.some(
        ({ from, to }) =>
          (from.nodeId === id && sameKind(to.nodeId, id)) ||
          (to.nodeId === id && sameKind(from.nodeId, id)),
      );
    return !sharesCaller && !replicated;
  });
}

function reliability(
  design: Design,
  nameOf: (id: string) => string,
): Deduction[] {
  return singlePointsOfFailure(design).map((id) => ({
    points: 3,
    reason: `If ${nameOf(id)} fails, users wait on it and nothing takes over.`,
    nodeId: id,
  }));
}

/**
 * Copies paid for by the hour beyond what the worst day needs, keeping one
 * spare for failures (none for managed services, which keep their own).
 */
function spare(design: Design, worst: LoadReport): Deduction[] {
  const { forward } = requestRoutes(design);
  const deductions: Deduction[] = [];
  const counted = new Set<string>();
  for (const caller of design.nodes) {
    const targets = forward(caller.id);
    const serviceAt = (id: string) => serviceOf(design.getNode(id));
    for (const service of new Set(targets.map(serviceAt))) {
      const group = targets.filter((id) => serviceAt(id) === service);
      const kind = design.getNode(group[0]).kind;
      if (!COSTS.kinds[kind]?.hourly) continue;
      if (group.some((id) => counted.has(id))) continue;
      group.forEach((id) => counted.add(id));
      // Components on the board, each maybe standing for several copies.
      const copies = group.reduce(
        (sum, id) => sum + copiesOf(design.getNode(id)),
        0,
      );
      const busiest = Math.max(
        ...group.map((id) => worst.nodes.get(id)?.ratio ?? 0),
      );
      const spares = findKind(kind).redundant ? 0 : 1;
      const needed =
        Math.max(1, Math.ceil((copies * busiest) / BUSY_AT)) + spares;
      if (copies <= needed) continue;
      deductions.push({
        points: 2,
        reason: `${copies} × ${findKind(kind).label}, but even the worst day needs ${needed - spares}${spares ? ' plus a spare' : ''}.`,
        nodeId: group[group.length - 1],
      });
    }
  }
  return deductions;
}

/** Whether problems get noticed, and whether the wiring makes sense. */
function operability(
  design: Design,
  nameOf: (id: string) => string,
): Deduction[] {
  const reached = reachedByTraffic(design);
  const kinds = new Set([...reached].map((id) => design.getNode(id).kind));
  const deductions: Deduction[] = [];
  if (![...MEASURES].some((kind) => kinds.has(kind))) {
    deductions.push({
      points: 4,
      reason:
        'Nothing records metrics or logs, so you would hear about problems from users.',
    });
  } else if (!kinds.has('alerting')) {
    deductions.push({
      points: 2,
      reason: 'Problems are recorded, but no alerting tells anyone.',
    });
  }
  const messy: Deduction[] = [];
  for (const { from, to } of design.cables) {
    const advice = adviseConnection(
      design.getNode(from.nodeId).kind,
      design.getNode(to.nodeId).kind,
    );
    if (advice) {
      messy.push({
        points: 1,
        reason: `${nameOf(from.nodeId)} → ${nameOf(to.nodeId)}: ${advice.problem}`,
        nodeId: from.nodeId,
      });
    }
  }
  for (const node of design.nodes) {
    // A scheduled job runs at set times, not on requests: none expected.
    const idle = !reached.has(node.id) && !SCHEDULED.has(node.kind);
    if (node.kind !== 'client' && idle) {
      messy.push({
        points: 1,
        reason: `${nameOf(node.id)} never gets traffic, yet still has to be run.`,
        nodeId: node.id,
      });
    }
  }
  return [...deductions, ...messy.slice(0, 4)];
}
