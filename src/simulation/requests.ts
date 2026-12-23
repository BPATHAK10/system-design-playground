import { findKind } from '../content/components.ts';
import { serviceOf, type Design } from '../model/design.ts';
import { averageTime, NETWORK_MS } from './latency.ts';
import {
  CACHE_HIT_RATE,
  CDN_HIT_RATE,
  DATABASES,
  DATA_PATH,
  MESSAGING,
  offTheRequestPath,
  primariesAndReplicas,
  READ_SHARE,
  SPLITTERS,
  type LoadReport,
  type RequestRoutes,
} from './load.ts';

/**
 * One step of a request's trip across the board: crossing a cable (out
 * towards what answers it, or back with the answer), waiting in line at a
 * busy part, being dropped, or handing work to a queue and moving on.
 */
export type Leg =
  | { type: 'travel'; from: string; to: string; back: boolean }
  | { type: 'wait'; at: string; seconds: number }
  | { type: 'drop'; at: string; why: 'down' | 'too-busy' }
  | { type: 'hand-off'; trip: Trip };

export interface Trip {
  /** Where it starts: a client, or the part that handed the work off. */
  from: string;
  legs: Leg[];
  /** False when it was dropped on the way. */
  answered: boolean;
  /** Reads can be answered by a cache; writes change data. */
  read: boolean;
  /** Work handed to a queue, stream or pub/sub: nobody waits for it. */
  background: boolean;
  /** The cache or CDN that answered it early, if one did. */
  answeredAt: string | null;
}

export interface TripWorld {
  design: Design;
  /** The board's routes with nothing down: where each part sends requests. */
  routes: RequestRoutes;
  /** The routes with the parts taken down: where they really go now. */
  live: RequestRoutes;
  load: LoadReport;
}

/** Seconds a request waits in line, on screen, at a part this busy. */
export function waitSeconds(ratio: number): number {
  if (ratio >= 1) return MAX_WAIT_SECONDS;
  // A single queue (M/M/1) waits ρ ÷ (1 − ρ) service times on average.
  return Math.min(MAX_WAIT_SECONDS, WAIT_UNIT_SECONDS * (ratio / (1 - ratio)));
}
const WAIT_UNIT_SECONDS = 0.12;
const MAX_WAIT_SECONDS = 2.5;

/**
 * How many dots a client sends a second, for this many requests a second:
 * one or two for a side project (more often than its requests really come,
 * so there's something to watch), up to ten for millions of users, when each
 * dot stands for many requests.
 */
export function dotsPerSecond(requestsPerSecond: number): number {
  if (!(requestsPerSecond > 0)) return 0;
  return Math.min(10, 1.2 + 1.6 * Math.log10(1 + requestsPerSecond));
}

/**
 * Plans one request from a client: where it goes, where it waits, and
 * whether it comes back with an answer. Choices are made with `random`, at
 * the rates the load model uses.
 */
export function planTrip(
  world: TripWorld,
  from: string,
  random: () => number = Math.random,
  background = false,
): Trip {
  const { design, routes, live, load } = world;
  // Taken down with no copy left; or failing because of what is.
  const { down } = live;
  const isOut = (id: string) => down.has(id) || live.failed.has(id);
  const kindOf = (id: string) => design.getNode(id).kind;
  const read = random() < READ_SHARE;
  const legs: Leg[] = [];
  const onTheWay = new Set([from]);
  const pick = (ids: string[]) =>
    ids[Math.min(ids.length - 1, Math.floor(random() * ids.length))];
  const isDown = (id: string) => down.has(id);
  let answeredAt: string | null = null;

  /** Arrives at a part: dropped if it's down or too busy, or waits a while. */
  function arrive(id: string): boolean {
    if (isDown(id)) {
      legs.push({ type: 'drop', at: id, why: 'down' });
      return false;
    }
    const ratio = load.nodes.get(id)?.ratio ?? 0;
    if (ratio > 1 && random() < 1 - 1 / ratio) {
      legs.push({ type: 'drop', at: id, why: 'too-busy' });
      return false;
    }
    const seconds = waitSeconds(ratio);
    if (seconds >= 0.05) legs.push({ type: 'wait', at: id, seconds });
    return true;
  }

  /** A copy that's out is skipped when another copy of its service works. */
  function working(caller: string, choice: string): string {
    if (!isOut(choice)) return choice;
    const service = serviceOf(design.getNode(choice));
    const instead = live
      .forward(caller)
      .find((id) => serviceOf(design.getNode(id)) === service && !isOut(id));
    return instead ?? choice;
  }

  /** Goes to `to` and back; 'hit' when a cache or CDN answered it there. */
  function goAndBack(caller: string, to: string): 'hit' | 'ok' | 'failed' {
    legs.push({ type: 'travel', from: caller, to, back: false });
    if (!arrive(to)) return 'failed';
    const kind = kindOf(to);
    const hit =
      (kind === 'cache' && read && random() < CACHE_HIT_RATE) ||
      (kind === 'cdn' && read && random() < CDN_HIT_RATE);
    if (hit) answeredAt ??= to;
    onTheWay.add(to);
    const ok = hit || callOn(to);
    onTheWay.delete(to);
    if (!ok) return 'failed';
    legs.push({ type: 'travel', from: to, to: caller, back: true });
    return hit ? 'hit' : 'ok';
  }

  /** What a part does with a request: calls on what it sends requests to. */
  function callOn(id: string): boolean {
    const kind = kindOf(id);
    // Databases and queues answer (or accept) by themselves.
    if (id !== from && (DATABASES.has(kind) || MESSAGING.has(kind))) {
      return true;
    }
    const targets = routes
      .forward(id)
      .filter((to) => !offTheRequestPath(kindOf(to)) && !onTheWay.has(to));
    if (targets.length === 0) return true;
    if (SPLITTERS.has(kind)) {
      // A request is for one of its services; another copy of that service
      // can take it, another service can't.
      return goAndBack(id, working(id, pick(targets))) !== 'failed';
    }
    // Each kind it calls, in turn; a cache first, so a hit spares the data.
    const kinds = [...new Set(targets.map(kindOf))].sort(
      (a, b) => Number(b === 'cache') - Number(a === 'cache'),
    );
    let cached = false;
    // As in the load model: writes go to a primary, reads to its replicas.
    const { primaries, replicas } = primariesAndReplicas(design, targets);
    const forThisRequest = read ? replicas : primaries;
    for (const calledKind of kinds) {
      const ofKind = targets.filter((other) => kindOf(other) === calledKind);
      const split = ofKind.filter((other) => forThisRequest.includes(other));
      const to = working(id, pick(split.length > 0 ? split : ofKind));
      if (MESSAGING.has(calledKind)) {
        // Only actions hand work on; the request doesn't wait for it, but
        // it does wait for the queue to take it.
        if (!read && isDown(to)) {
          legs.push({ type: 'travel', from: id, to, back: false });
          legs.push({ type: 'drop', at: to, why: 'down' });
          return false;
        }
        if (!read) {
          legs.push({
            type: 'hand-off',
            trip: planHandOff(world, id, to, random),
          });
        }
        continue;
      }
      // Writes skip a cache beside the data, but go through one in front of
      // it: that's the only way there.
      const dataBeside = kinds.some((k) => DATA_PATH.has(k));
      if (calledKind === 'cache' && !read && dataBeside) continue;
      if (cached && DATA_PATH.has(calledKind)) continue;
      const result = goAndBack(id, to);
      if (result === 'failed') return false;
      if (calledKind === 'cache' && result === 'hit') cached = true;
    }
    return true;
  }

  const answered = callOn(from);
  return { from, legs, answered, read, background, answeredAt };
}

/** Work handed from `caller` to a queue: it goes there and on to a worker. */
function planHandOff(
  world: TripWorld,
  caller: string,
  queue: string,
  random: () => number,
): Trip {
  const trip = planTrip(world, queue, random, true);
  const handed: Leg = { type: 'travel', from: caller, to: queue, back: false };
  const inQueue = world.live.down.has(queue)
    ? [{ type: 'drop', at: queue, why: 'down' } as Leg]
    : trip.legs;
  return {
    ...trip,
    from: caller,
    legs: [handed, ...inQueue],
    answered: trip.answered && !world.live.down.has(queue),
  };
}

export interface TripStep {
  nodeId: string;
  /** Crossing the cable to it; the first hop, from the user, isn't counted. */
  networkMs: number;
  /** Its average time per request at its load (M/M/1). */
  serviceMs: number;
}

export interface TripReport {
  steps: TripStep[];
  /** The time the trip took on average; Infinity when part was full. */
  totalMs: number;
  /** Where it was dropped, and why, if it was. */
  dropped: { at: string; why: 'down' | 'too-busy'; ratio: number } | null;
}

/**
 * The time each part of a trip adds, from the latency model: a network hop
 * to reach it and its average time per request at its load.
 */
export function tripReport(world: TripWorld, trip: Trip): TripReport {
  const { design, load } = world;
  const steps: TripStep[] = [];
  let dropped: TripReport['dropped'] = null;
  trip.legs.forEach((leg, i) => {
    if (leg.type === 'drop') {
      const ratio = load.nodes.get(leg.at)?.ratio ?? 0;
      dropped = { at: leg.at, why: leg.why, ratio };
    }
    if (leg.type !== 'travel' || leg.back) return;
    const node = design.getNode(leg.to);
    const capacity = findKind(node.kind).capacity ?? Infinity;
    const ratio = load.nodes.get(leg.to)?.ratio ?? 0;
    steps.push({
      nodeId: leg.to,
      networkMs: leg.from === trip.from && i === 0 ? 0 : NETWORK_MS,
      serviceMs: averageTime(1000 / capacity, ratio),
    });
  });
  const totalMs = steps.reduce(
    (sum, step) => sum + step.networkMs + step.serviceMs,
    0,
  );
  return { steps, totalMs, dropped };
}
