import costs from '../content/costs.json' with { type: 'json' };
import { copiesOf, type Design } from '../model/design.ts';
import type { LoadReport } from './load.ts';

export interface KindCost {
  resource: string;
  hourly?: number;
  hourlyNote?: string;
  monthly?: number;
  monthlyNote?: string;
  perMillionRequests?: number;
  perMillionNote?: string;
}

export const COSTS = costs as {
  source: string;
  read: string;
  note: string;
  kinds: Record<string, KindCost>;
};

// AWS bills a month as 730 hours.
export const HOURS_PER_MONTH = 730;
const SECONDS_PER_MONTH = HOURS_PER_MONTH * 3600;

export interface CostLine {
  nodeId: string;
  resource: string;
  /** What it costs to keep running, busy or not. */
  fixed: number;
  /** What its requests cost on an average day, for a month. */
  usage: number;
  /** Millions of requests it gets in a month. */
  millionRequests: number;
}

export interface CostReport {
  /** Dollars a month for everything priced. */
  total: number;
  lines: CostLine[];
  /** Components with no price: run by someone else, or no AWS equivalent. */
  unpriced: string[];
}

/**
 * What the design costs a month on AWS. Usage is billed on an average day's
 * traffic, since a month is mostly average days; pass that day's load.
 */
export function computeCost(design: Design, load: LoadReport): CostReport {
  const lines: CostLine[] = [];
  const unpriced: string[] = [];
  for (const node of design.nodes) {
    if (node.kind === 'client') continue;
    const price = COSTS.kinds[node.kind];
    if (!price) {
      unpriced.push(node.id);
      continue;
    }
    const requests = load.nodes.get(node.id)?.requests ?? 0;
    const millionRequests = (requests * SECONDS_PER_MONTH) / 1_000_000;
    lines.push({
      nodeId: node.id,
      resource: price.resource,
      // Each copy runs (and is billed) all month; requests cost the same.
      fixed:
        ((price.hourly ?? 0) * HOURS_PER_MONTH + (price.monthly ?? 0)) *
        copiesOf(node),
      usage: millionRequests * (price.perMillionRequests ?? 0),
      millionRequests,
    });
  }
  const total = lines.reduce((sum, line) => sum + line.fixed + line.usage, 0);
  return { total, lines, unpriced };
}
