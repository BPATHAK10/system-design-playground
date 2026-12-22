import { requestsFrom, type Scenario } from '../simulation/load.ts';
import {
  dotsPerSecond,
  planTrip,
  type Leg,
  type Trip,
  type TripWorld,
} from '../simulation/requests.ts';

export const SPEEDS = [0.25, 0.5, 1, 2, 4];
/** How far Step moves the traffic on, in seconds. */
export const STEP_SECONDS = 0.25;
/** How long a dropped request's ✕ stays, fading. */
const DROP_SECONDS = 1.2;
// Enough to show a pile-up; more only slows the board down.
const MAX_DOTS = 400;

export interface TrafficWorld extends TripWorld {
  scenario: Scenario;
  /** How long a dot takes along the cable between two parts. */
  travelSeconds: (from: string, to: string) => number;
}

export type Tone = 'request' | 'answer' | 'background';

/** Where a dot is now, for the board to draw. */
export type Dot =
  | {
      type: 'moving';
      from: string;
      to: string;
      /** How far along, 0 at `from` to 1 at `to`. */
      t: number;
      tone: Tone;
      followed: boolean;
    }
  | { type: 'waiting'; at: string; tone: Tone; followed: boolean }
  | { type: 'dropped'; at: string; fade: number; followed: boolean };

interface Token {
  trip: Trip;
  leg: number;
  /** Seconds into the current leg. */
  elapsed: number;
  followed: boolean;
}

/**
 * Requests as dots: each client sends some every second, as many as its
 * traffic suggests, and each follows a trip planned by the load model's
 * rules. Plays, pauses, changes speed and steps.
 */
export class TrafficRun {
  playing = true;
  speed = 1;
  private tokens: Token[] = [];
  private owed = new Map<string, number>();
  private followNext = false;
  /** The trip being followed, and whether it has ended. */
  followed: { trip: Trip; ended: boolean } | null = null;

  private random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Moves the traffic on by real time, if it's playing. */
  tick(seconds: number, world: TrafficWorld): void {
    if (this.playing) this.advance(seconds * this.speed, world);
  }

  /** One small step, playing or not. */
  step(world: TrafficWorld): void {
    this.advance(STEP_SECONDS, world);
  }

  /** The next request from the busiest client is followed. */
  follow(): void {
    this.followNext = true;
    this.followed = null;
  }

  stopFollowing(): void {
    this.followNext = false;
    this.followed = null;
    for (const token of this.tokens) token.followed = false;
  }

  clear(): void {
    this.tokens = [];
    this.owed.clear();
    this.stopFollowing();
  }

  get count(): number {
    return this.tokens.length;
  }

  advance(seconds: number, world: TrafficWorld): void {
    const { design } = world;
    const exists = (id: string) => design.nodes.some((node) => node.id === id);
    // A part was removed: the requests that needed it are gone too.
    this.tokens = this.tokens.filter((token) =>
      token.trip.legs.every((leg) => legNodes(leg).every(exists)),
    );
    const still: Token[] = [];
    const handedOff: Token[] = [];
    for (const token of this.tokens) {
      token.elapsed += seconds;
      let done = false;
      for (;;) {
        const leg = token.trip.legs[token.leg];
        if (!leg) {
          done = true;
          break;
        }
        if (leg.type === 'hand-off') {
          handedOff.push({
            trip: leg.trip,
            leg: 0,
            elapsed: 0,
            followed: false,
          });
          token.leg += 1;
          continue;
        }
        const length = legSeconds(leg, world);
        if (token.elapsed < length) break;
        token.elapsed -= length;
        token.leg += 1;
      }
      if (done) {
        if (token.followed && this.followed) this.followed.ended = true;
      } else {
        still.push(token);
      }
    }
    this.tokens = [...still, ...handedOff];
    // New requests start after the move, so a long step can't skip them.
    this.spawn(seconds, world);
  }

  private spawn(seconds: number, world: TrafficWorld): void {
    const clients = world.design.nodes.filter((node) => node.kind === 'client');
    const busiest = clients.reduce<(typeof clients)[number] | null>(
      (a, b) =>
        !a || requestsFrom(b, world.scenario) > requestsFrom(a, world.scenario)
          ? b
          : a,
      null,
    );
    for (const client of clients) {
      const rate = dotsPerSecond(requestsFrom(client, world.scenario));
      let owed = (this.owed.get(client.id) ?? 0) + rate * seconds;
      while (owed >= 1 && this.tokens.length < MAX_DOTS) {
        owed -= 1;
        const followed = this.followNext && client === busiest;
        const trip = planTrip(world, client.id, this.random);
        if (followed) {
          this.followNext = false;
          this.followed = { trip, ended: false };
        }
        this.tokens.push({ trip, leg: 0, elapsed: 0, followed });
      }
      // Paused or full: what's owed doesn't pile up into a burst later.
      this.owed.set(client.id, Math.min(owed, 1));
    }
  }

  /** Where every dot is now. */
  dots(world: TrafficWorld): Dot[] {
    return this.tokens.flatMap((token): Dot[] => {
      const leg = token.trip.legs[token.leg];
      if (!leg || leg.type === 'hand-off') return [];
      const { followed } = token;
      const tone: Tone = token.trip.background
        ? 'background'
        : leg.type === 'travel' && leg.back
          ? 'answer'
          : 'request';
      if (leg.type === 'travel') {
        const t = Math.min(1, token.elapsed / legSeconds(leg, world));
        return [
          { type: 'moving', from: leg.from, to: leg.to, t, tone, followed },
        ];
      }
      if (leg.type === 'wait') {
        return [{ type: 'waiting', at: leg.at, tone, followed }];
      }
      const fade = Math.min(1, token.elapsed / DROP_SECONDS);
      return [{ type: 'dropped', at: leg.at, fade, followed }];
    });
  }
}

function legSeconds(leg: Leg, world: TrafficWorld): number {
  if (leg.type === 'travel') return world.travelSeconds(leg.from, leg.to);
  if (leg.type === 'wait') return leg.seconds;
  if (leg.type === 'drop') return DROP_SECONDS;
  return 0;
}

function legNodes(leg: Leg): string[] {
  if (leg.type === 'travel') return [leg.from, leg.to];
  if (leg.type === 'hand-off') return [];
  return [leg.at];
}

/** Seconds along a cable of this length: longer cables take longer. */
export function travelSecondsFor(length: number): number {
  return Math.max(0.35, length / 320);
}
