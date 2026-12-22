import type { Design } from '../model/design.ts';
import { formatDollars, formatMs, formatNumber } from './format.ts';
import { usersOf } from './load.ts';
import type { DimensionId, Grade, ScoreReport } from './score.ts';

/** What a design scored and cost at one moment, to compare with another. */
export interface Snapshot {
  /** When it was taken, as a clock time. */
  takenAt: string;
  grade: Grade;
  overall: number;
  scores: { id: DimensionId; label: string; score: number }[];
  /** The biggest client's slowest request; null when it's too busy. */
  p50Ms: number | null;
  p99Ms: number | null;
  worstP99Ms: number | null;
  /** Dollars a month. */
  cost: number;
  components: number;
  /** Daily users of all its clients: two designs may be tried at different traffic. */
  users: number;
}

export function takeSnapshot(
  design: Design,
  report: ScoreReport,
  takenAt: string,
): Snapshot {
  const clientId = [...report.average.latency.keys()].reduce((a, b) =>
    usersOf(design.getNode(b)) > usersOf(design.getNode(a)) ? b : a,
  );
  const average = report.average.latency.get(clientId)!;
  const worst = report.worst.latency.get(clientId);
  return {
    takenAt,
    grade: report.grade,
    overall: report.overall,
    scores: report.dimensions.map(({ id, label, score }) => ({
      id,
      label,
      score,
    })),
    p50Ms: average.p50Ms,
    p99Ms: average.p99Ms,
    worstP99Ms: worst?.p99Ms ?? null,
    cost: report.cost.total,
    components: design.nodes.filter((node) => node.kind !== 'client').length,
    users: design.nodes
      .filter((node) => node.kind === 'client')
      .reduce((sum, node) => sum + usersOf(node), 0),
  };
}

export interface CompareRow {
  label: string;
  a: string;
  b: string;
  /** Which one is better on this row, or null for a tie or no better. */
  better: 'a' | 'b' | null;
}

const TOO_BUSY = 'Too busy';

/** Lower is better; a time that never comes (null) is worst of all. */
function lowerWins(a: number | null, b: number | null): 'a' | 'b' | null {
  const x = a ?? Infinity;
  const y = b ?? Infinity;
  return x === y ? null : x < y ? 'a' : 'b';
}

function higherWins(a: number, b: number): 'a' | 'b' | null {
  return a === b ? null : a > b ? 'a' : 'b';
}

const time = (ms: number | null) => (ms === null ? TOO_BUSY : formatMs(ms));

/** Side by side, row by row, with the better of the two marked. */
export function compareSnapshots(a: Snapshot, b: Snapshot): CompareRow[] {
  const rows: CompareRow[] = [
    {
      label: 'Daily users',
      a: formatNumber(a.users),
      b: formatNumber(b.users),
      better: null,
    },
    {
      label: 'Score',
      a: `${a.grade} (${a.overall})`,
      b: `${b.grade} (${b.overall})`,
      better: higherWins(a.overall, b.overall),
    },
    ...a.scores.map((score, i) => ({
      label: score.label,
      a: `${score.score}/10`,
      b: `${b.scores[i].score}/10`,
      better: higherWins(score.score, b.scores[i].score),
    })),
    {
      label: 'p50, average day',
      a: time(a.p50Ms),
      b: time(b.p50Ms),
      better: lowerWins(a.p50Ms, b.p50Ms),
    },
    {
      label: 'p99, average day',
      a: time(a.p99Ms),
      b: time(b.p99Ms),
      better: lowerWins(a.p99Ms, b.p99Ms),
    },
    {
      label: 'p99, worst day',
      a: time(a.worstP99Ms),
      b: time(b.worstP99Ms),
      better: lowerWins(a.worstP99Ms, b.worstP99Ms),
    },
    {
      label: 'Cost a month',
      a: formatDollars(a.cost),
      b: formatDollars(b.cost),
      better: lowerWins(a.cost, b.cost),
    },
    {
      label: 'Components',
      a: formatNumber(a.components),
      b: formatNumber(b.components),
      better: null,
    },
  ];
  return rows;
}
