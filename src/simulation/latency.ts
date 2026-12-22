import { findKind } from '../content/components.ts';
import type { Design } from '../model/design.ts';
import {
  AVERAGE_DAY,
  DATABASES,
  DATA_PATH,
  MESSAGING,
  SPLITTERS,
  requestRoutes,
  type LoadReport,
  type Scenario,
} from './load.ts';

/**
 * Crossing a cable costs one "round trip within same datacenter": 0.5 ms in
 * the primer's latency numbers table. The first trip, from the user's own
 * device, isn't counted: it depends on where they are, not on the design.
 */
export const NETWORK_MS = 0.5;
/**
 * A busy component's time per request varies; for a single queue (M/M/1) it
 * spreads out exponentially, so half of requests take less than ln 2 ≈ 0.69
 * of the average, and 1 in 100 takes more than ln 100 ≈ 4.6 times it.
 */
export const P50_FACTOR = Math.LN2;
export const P99_FACTOR = Math.log(100);

export interface LatencyStep {
  nodeId: string;
  /** Times one user request reaches it: a page making 4 queries, 4 times. */
  calls: number;
  /** Network time to reach it, each time. */
  networkMs: number;
  /** Its time per request when idle: 1 ÷ capacity. */
  serviceMs: number;
  /** Share of its capacity in use, from the load report. */
  ratio: number;
  /**
   * Its average time per request at that load, 1 ÷ (capacity − requests a
   * second), or Infinity when full: requests then pile up without end.
   */
  averageMs: number;
}

export interface PathLatency {
  /** Every component on the slowest request's way, in the order it's met. */
  steps: LatencyStep[];
  /** Null when part of the way is too busy to give an answer in time. */
  p50Ms: number | null;
  p99Ms: number | null;
}

/**
 * Monitoring (metrics, logs, tracing, alerting) collects on the side: agents
 * send it in the background, so requests never wait for it.
 */
export function watchesOnly(kind: string): boolean {
  return findKind(kind).category === 'observability';
}

/** A busy component's average time per request (M/M/1): S ÷ (1 − load). */
export function averageTime(serviceMs: number, ratio: number): number {
  return ratio >= 1 ? Infinity : serviceMs / (1 - ratio);
}

/** The total a path's steps add up to, at a given spread of waiting. */
function total(steps: LatencyStep[], factor: number): number {
  return steps.reduce(
    (sum, step) =>
      sum + step.calls * (step.networkMs + factor * step.averageMs),
    0,
  );
}

const withCalls = (steps: LatencyStep[], times: number) =>
  steps.map((step) => ({ ...step, calls: step.calls * times }));

/**
 * How long each client's slowest request takes, worked out from the load:
 * every component it passes through adds a network hop and its own time,
 * which grows as the component gets busier.
 *
 * The slowest request is the one that needs the most: among copies (servers
 * behind a load balancer, a primary and its replica) it meets the slowest;
 * of different kinds (a cache, then a database) it uses each in turn.
 * Databases don't wait for the copies they send changes to, nothing waits
 * for work handed to a queue, stream or pub/sub, and monitoring is sent in
 * the background.
 */
export function computeLatency(
  design: Design,
  load: LoadReport,
  scenario: Scenario = AVERAGE_DAY,
): Map<string, PathLatency> {
  const { clients, forward } = requestRoutes(design);
  const routes = new Map<string, LatencyStep[]>();

  function slowest(candidates: LatencyStep[][]): LatencyStep[] {
    return candidates.reduce((a, b) => (total(b, 1) > total(a, 1) ? b : a));
  }

  function routeFrom(id: string): LatencyStep[] {
    const known = routes.get(id);
    if (known) return known;
    const node = design.getNode(id);
    const serviceMs = 1000 / (findKind(node.kind).capacity ?? Infinity);
    const ratio = load.nodes.get(id)?.ratio ?? 0;
    const route: LatencyStep[] = [
      {
        nodeId: id,
        calls: 1,
        networkMs: NETWORK_MS,
        serviceMs,
        ratio,
        averageMs: averageTime(serviceMs, ratio),
      },
    ];
    const targets =
      DATABASES.has(node.kind) || MESSAGING.has(node.kind)
        ? []
        : forward(id).filter((to) => !watchesOnly(design.getNode(to).kind));
    if (SPLITTERS.has(node.kind) && targets.length > 0) {
      route.push(...slowest(targets.map(routeFrom)));
    } else {
      const kinds = [...new Set(targets.map((to) => design.getNode(to).kind))];
      for (const kind of kinds) {
        const copies = targets.filter((to) => design.getNode(to).kind === kind);
        // Entering the database path, each request makes all its queries.
        const calls =
          DATA_PATH.has(kind) && !DATA_PATH.has(node.kind)
            ? scenario.queriesPerRequest
            : 1;
        route.push(...withCalls(slowest(copies.map(routeFrom)), calls));
      }
    }
    routes.set(id, route);
    return route;
  }

  const result = new Map<string, PathLatency>();
  for (const client of clients) {
    const targets = forward(client.id);
    if (targets.length === 0) continue;
    const [first, ...rest] = slowest(targets.map(routeFrom));
    const steps = [{ ...first, networkMs: 0 }, ...rest];
    const tooBusy = steps.some((step) => step.averageMs === Infinity);
    result.set(client.id, {
      steps,
      p50Ms: tooBusy ? null : total(steps, P50_FACTOR),
      p99Ms: tooBusy ? null : total(steps, P99_FACTOR),
    });
  }
  return result;
}
