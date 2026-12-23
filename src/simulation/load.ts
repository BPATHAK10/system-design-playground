import { findKind } from '../content/components.ts';
import {
  capacityOf,
  copiesOf,
  serviceOf,
  type Design,
  type DesignNode,
} from '../model/design.ts';

/**
 * The daily users a client can be set to (people who use it on a given day,
 * the number interviews start from), with what each feels like.
 */
export const USER_LEVELS = [
  { users: 10, story: 'a side project' },
  { users: 1_000, story: 'a local business' },
  { users: 100_000, story: 'a popular app' },
  // Where one server stops being enough, and the worst day hurts the database.
  { users: 1_000_000, story: 'a big app' },
  { users: 10_000_000, story: 'a giant' },
] as const;

/**
 * How many copies a component can stand for, with what each feels like: one
 * is just itself, two lets one fail, more take more traffic.
 */
export const COPY_LEVELS = [
  { copies: 1, story: 'just this one' },
  { copies: 2, story: 'a pair: one can fail' },
  { copies: 3, story: 'room to spare' },
  { copies: 5, story: 'a small fleet' },
  { copies: 10, story: 'a big fleet' },
  { copies: 20, story: 'very busy' },
  { copies: 50, story: 'huge' },
  { copies: 100, story: 'giant' },
] as const;

/** Clients that were never set behave like a local business. */
const DEFAULT_USERS = 1_000;

// A few visits a day, a few pages each, each page a few requests.
export const REQUESTS_PER_USER_PER_DAY = 50;
export const SECONDS_PER_DAY = 86_400;

/** The day being simulated: how hard traffic hits, and the database. */
export interface Scenario {
  /** Traffic compared with an average moment. */
  peak: number;
  /** Database queries each request makes. */
  queriesPerRequest: number;
  /** Components taken down to see what happens: they answer nothing. */
  down?: ReadonlySet<string>;
  /**
   * Daily users across all clients, shared in proportion to theirs: to see
   * whether a design holds the traffic a question states.
   */
  totalUsers?: number;
}

/** A spike: 10× the traffic for a moment (a viral post, a TV ad). */
export const SPIKE_TIMES = 10;

export const AVERAGE_DAY: Scenario = { peak: 1, queriesPerRequest: 1 };
/**
 * The worst day: a rush (a TV ad, Black Friday) brings 3× the traffic, and
 * real pages make several queries each (or one per item in a list), so the
 * database takes 12× its average load while app servers take 3×.
 */
export const WORST_DAY: Scenario = { peak: 3, queriesPerRequest: 4 };
// Most traffic in most apps is reading, not writing.
export const READ_SHARE = 0.8;
// Share of reads a cache, or requests a CDN, answers by itself.
export const CACHE_HIT_RATE = 0.9;
export const CDN_HIT_RATE = 0.95;
// Load at which a component counts as busy (slower) rather than fine.
export const BUSY_AT = 0.75;

// These send each request to one of the things behind them.
export const SPLITTERS = new Set([
  'load-balancer',
  'api-gateway',
  'shard-router',
  'dns',
  'queue',
]);
export const DATABASES = new Set([
  'sql-database',
  'nosql-database',
  'search-index',
  'graph-database',
  'geospatial-index',
  'data-warehouse',
]);
// Where queries go: the databases, and the router in front of their shards.
export const DATA_PATH = new Set([...DATABASES, 'shard-router']);
// Work is handed off when users do something, not when they only look.
export const MESSAGING = new Set([
  'queue',
  'pub-sub',
  'stream',
  'notification-service',
]);

// Batch jobs run on a schedule over data already stored: no live request
// reaches them, and none waits for them.
export const SCHEDULED = new Set(['batch-processing']);

/**
 * Monitoring collects on the side and batch jobs run on a schedule, so
 * requests never wait for either.
 */
export function offTheRequestPath(kind: string): boolean {
  return findKind(kind).category === 'observability' || SCHEDULED.has(kind);
}

/**
 * How a client's users are doing: answered fast, slowly, or with errors; or
 * answered fine while the work handed to the background falls behind.
 */
export type Health = 'fast' | 'slow' | 'failing' | 'delayed';

export interface NodeLoad {
  /** Requests a second arriving. */
  requests: number;
  /** Share of its capacity in use: 1 means exactly full. */
  ratio: number;
}

export interface LoadReport {
  /** Every component that receives traffic, by node id. */
  nodes: Map<string, NodeLoad>;
  /** How each client's users are doing, by node id. */
  health: Map<string, Health>;
  /** The component holding each client's users back: its weakest link. */
  weakestLink: Map<string, string>;
}

export function usersOf(node: DesignNode): number {
  return node.users ?? DEFAULT_USERS;
}

/**
 * Parts that answer a request themselves: servers, functions, data and
 * outside services. Load balancers, gateways, DNS, CDNs, queues and
 * monitoring only pass requests on, hold them, or watch.
 */
export function answersRequests(kind: string): boolean {
  if (kind === 'external-service') return true;
  const { category } = findKind(kind);
  return (
    (category === 'compute' && !SCHEDULED.has(kind)) || category === 'data'
  );
}

/** Whether a client's requests reach anything that answers them. */
export function isAnswered(design: Design, clientId: string): boolean {
  const { forward } = requestRoutes(design);
  return [...reachable(clientId, forward)].some((id) =>
    answersRequests(design.getNode(id).kind),
  );
}

/**
 * Whether a database's reads go to its replicas: something that calls it
 * also calls a copy it sends its changes to. Then it only takes writes.
 */
export function readsGoElsewhere(design: Design, id: string): boolean {
  const kind = design.getNode(id).kind;
  const cable = (from: string, to: string) =>
    design.cables.some((c) => c.from.nodeId === from && c.to.nodeId === to);
  const replicas = design.nodes.filter(
    (node) => node.kind === kind && node.id !== id && cable(id, node.id),
  );
  const callers = design.cables
    .filter((c) => c.to.nodeId === id)
    .map((c) => c.from.nodeId);
  return callers.some((caller) =>
    replicas.some((replica) => cable(caller, replica.id)),
  );
}

/** Daily users of all a design's clients together. */
export function dailyUsers(design: Design): number {
  return design.nodes
    .filter((node) => node.kind === 'client')
    .reduce((sum, node) => sum + usersOf(node), 0);
}

/**
 * Below this many daily users, one of each part is a fine way to start
 * (as the first lesson says): a missing copy is about outages, not traffic.
 */
export const SMALL_SCALE = 100_000;

/** Requests a second a client sends: what its users add up to. */
export function requestsFrom(
  client: DesignNode,
  scenario: Scenario = AVERAGE_DAY,
): number {
  const perDay = usersOf(client) * REQUESTS_PER_USER_PER_DAY;
  return (perDay / SECONDS_PER_DAY) * scenario.peak;
}

/** "1,000", "650", "less than 1": round, readable request counts. */
export function formatRequests(requests: number): string {
  if (requests < 1) return 'less than 1';
  return Number(requests.toPrecision(2)).toLocaleString('en-US');
}

/** "1,000 users", "10 million users": how a client's size reads. */
export function describeUsers(users: number): string {
  if (users >= 1_000_000) return `${users / 1_000_000} million users`;
  return `${users.toLocaleString('en-US')} ${users === 1 ? 'user' : 'users'}`;
}

/**
 * Follows every client's traffic along the cables (from → to) and works out
 * how busy each component gets. Deliberately simple, so it can be explained:
 * splitters share requests out, everything else passes each request on to
 * each thing it uses, caches and CDNs answer most of it themselves, and
 * loops are ignored so nothing is counted twice.
 */
export function computeLoad(
  design: Design,
  scenario: Scenario = AVERAGE_DAY,
): LoadReport {
  const { clients, order, forward, failed, stalled } = requestRoutes(
    design,
    scenario.down,
  );
  // A question's stated users are shared among the clients that send:
  // one that only receives (an on-call engineer) adds none.
  const senders = clients.filter((client) => forward(client.id).length > 0);
  const allUsers = senders.reduce((sum, client) => sum + usersOf(client), 0);
  const scale =
    scenario.totalUsers && allUsers > 0 ? scenario.totalUsers / allUsers : 1;
  const arriving = new Map<string, number>();
  // Requests that are all writes: what a primary gets when reads go elsewhere.
  const arrivingWrites = new Map<string, number>();
  // Requests that are already all actions (handed to a queue, or a
  // database's changes): nothing more of them is "only looking".
  const arrivingActions = new Map<string, number>();
  for (const id of order) {
    const node = design.getNode(id);
    const arrived = arriving.get(id) ?? 0;
    const actionsOnly =
      MESSAGING.has(node.kind) ||
      DATABASES.has(node.kind) ||
      (arrived > 0 && (arrivingActions.get(id) ?? 0) >= arrived * (1 - 1e-9));
    const sent =
      node.kind === 'client'
        ? requestsFrom(node, scenario) * scale
        : passedOn(
            node.kind,
            arriving.get(id) ?? 0,
            arrivingWrites.get(id) ?? 0,
          );
    const targets = forward(id);
    const shares = share(design, node, sent, targets, scenario, actionsOnly);
    for (const [to, { requests, writesOnly }] of shares) {
      arriving.set(to, (arriving.get(to) ?? 0) + requests);
      if (actionsOnly) {
        arrivingActions.set(to, (arrivingActions.get(to) ?? 0) + requests);
      }
      if (writesOnly) {
        arrivingWrites.set(to, (arrivingWrites.get(to) ?? 0) + requests);
      }
    }
  }

  const nodes = new Map<string, NodeLoad>();
  for (const [id, requests] of arriving) {
    const node = design.getNode(id);
    // Copies share the requests: each takes its part of the total. One
    // taken down leaves the rest.
    const working = copiesOf(node) - (scenario.down?.has(id) ? 1 : 0);
    const capacity = capacityOf(node, working);
    nodes.set(id, { requests, ratio: requests / capacity });
  }

  const health = new Map<string, Health>();
  const weakestLink = new Map<string, string>();
  const ratioOf = (id: string) => nodes.get(id)?.ratio ?? 0;
  const busiest = (ids: string[]) =>
    ids.reduce((a, b) => (ratioOf(b) > ratioOf(a) ? b : a));
  for (const client of clients) {
    const cause = failed.get(client.id);
    if (cause) {
      health.set(client.id, 'failing');
      weakestLink.set(client.id, cause);
      continue;
    }
    const reached = reachable(client.id, forward);
    if (reached.size === 0) continue;
    // Users wait for everything up to a queue, stream or pub/sub, and a
    // database's answer, not what it copies its changes to; monitoring is
    // sent in the background. What's behind those happens later: when it
    // falls behind, results are late but users still get their answers.
    const waitedOn = reachable(client.id, (id) => {
      const { kind } = design.getNode(id);
      if (MESSAGING.has(kind) || DATABASES.has(kind)) return [];
      return forward(id).filter(
        (to) => !offTheRequestPath(design.getNode(to).kind),
      );
    });
    // Only monitoring or the like: nothing users wait on, so no answer
    // to be fast or slow about.
    if (waitedOn.size === 0) continue;
    const background = [...reached].filter((id) => !waitedOn.has(id));
    const weakest = busiest([...waitedOn]);
    const worst = ratioOf(weakest);
    const stall = [...waitedOn].map((id) => stalled.get(id)).find(Boolean);
    if (worst < BUSY_AT && stall) {
      health.set(client.id, 'delayed');
      weakestLink.set(client.id, stall);
      continue;
    }
    const lagging = background.length > 0 ? busiest(background) : weakest;
    if (worst < BUSY_AT && ratioOf(lagging) > 1) {
      health.set(client.id, 'delayed');
      weakestLink.set(client.id, lagging);
      continue;
    }
    health.set(
      client.id,
      worst > 1 ? 'failing' : worst >= BUSY_AT ? 'slow' : 'fast',
    );
    weakestLink.set(client.id, weakest);
  }
  return { nodes, health, weakestLink };
}

export interface RequestRoutes {
  clients: DesignNode[];
  /** Every component clients reach, each after everything that sends to it. */
  order: string[];
  /** What a component sends its requests on to. */
  forward(from: string): string[];
  /**
   * Components (clients included) that stop working because something they
   * need is down, each with the component down at the root of it.
   */
  failed: Map<string, string>;
  /** Queues, streams and pub/subs whose workers are all down, and why. */
  stalled: Map<string, string>;
  /** Components that answer nothing: taken down with no copy left. */
  down: ReadonlySet<string>;
}

const NOTHING_DOWN: ReadonlySet<string> = new Set();

/**
 * Where requests go: along the cables, from → to. Cables that lead back into
 * a component already on the way are loops and left out, so nothing is
 * counted twice. Components that are down, or fail because of them, get no
 * requests: splitters send traffic to the copies still working.
 */
export function requestRoutes(
  design: Design,
  taken: ReadonlySet<string> = NOTHING_DOWN,
): RequestRoutes {
  const kindOf = (id: string) => design.getNode(id).kind;
  const down = outOfAction(design, taken);
  const callees = new Map<string, string[]>();
  for (const { from, to } of design.cables) {
    // Clients only send; traffic arriving at one (a reply, an alert) ends.
    if (kindOf(to.nodeId) === 'client') continue;
    const list = callees.get(from.nodeId) ?? [];
    list.push(to.nodeId);
    callees.set(from.nodeId, list);
  }
  failOver(design, callees, down);
  const failed = failures(design, callees, down);
  const causeOf = (id: string) => (down.has(id) ? id : failed.get(id));
  const working = (id: string) => causeOf(id) === undefined;

  const stalled = new Map<string, string>();
  for (const [from, list] of callees) {
    if (!MESSAGING.has(kindOf(from)) || !working(from)) continue;
    const causes = list.map(causeOf);
    if (causes.length > 0 && causes.every(Boolean)) {
      stalled.set(from, causes[0]!);
    }
  }

  const live = new Map<string, string[]>();
  for (const [from, list] of callees) {
    // A failed client's users still send what reaches working parts.
    if (kindOf(from) === 'client' || working(from)) {
      live.set(from, list.filter(working));
    }
  }
  const clients = design.nodes.filter((node) => node.kind === 'client');
  const { order, loops } = forwardOrder(clients, live);
  const forward = (from: string) =>
    (live.get(from) ?? []).filter((to) => !loops.has(`${from}>${to}`));
  return { clients, order, forward, failed, stalled, down };
}

/**
 * Of the components taken down, those with nothing left working: taking
 * down one standing for several copies takes down one copy, and the rest
 * carry on (with less capacity).
 */
export function outOfAction(
  design: Design,
  taken: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set(
    [...taken].filter(
      (id) => design.hasNode(id) && copiesOf(design.getNode(id)) <= 1,
    ),
  );
}

/**
 * A database that's down hands over to a standby it copies its changes to:
 * whatever called it calls the standby instead.
 */
function failOver(
  design: Design,
  callees: Map<string, string[]>,
  down: ReadonlySet<string>,
): void {
  const kindOf = (id: string) => design.getNode(id).kind;
  for (const id of down) {
    if (!DATABASES.has(kindOf(id))) continue;
    const standby = (callees.get(id) ?? []).find(
      (to) => kindOf(to) === kindOf(id) && !down.has(to),
    );
    if (!standby) continue;
    for (const [from, list] of callees) {
      const at = list.indexOf(id);
      if (at === -1 || from === standby) continue;
      list.splice(at, 1, ...(list.includes(standby) ? [] : [standby]));
    }
  }
}

/**
 * What stops working when components are down. Something that needs a kind
 * of component with no working copy left fails too, and so on up to the
 * users; a splitter only needs one working target. Nothing needs what's
 * behind a queue, a database's copies or monitoring: those aren't waited on.
 */
function failures(
  design: Design,
  callees: Map<string, string[]>,
  down: ReadonlySet<string>,
): Map<string, string> {
  const failed = new Map<string, string>();
  if (down.size === 0) return failed;
  const kindOf = (id: string) => design.getNode(id).kind;
  const serviceAt = (id: string) => serviceOf(design.getNode(id));
  const causeOf = (id: string) => (down.has(id) ? id : failed.get(id));
  const needs = (id: string): string[][] => {
    const kind = kindOf(id);
    if (DATABASES.has(kind) || MESSAGING.has(kind)) return [];
    const targets = (callees.get(id) ?? []).filter(
      (to) => !offTheRequestPath(kindOf(to)),
    );
    if (targets.length === 0) return [];
    // Each service it calls needs one working copy; a splitter too: it can
    // send a service's requests to another copy, not to another service.
    const services = [...new Set(targets.map(serviceAt))];
    return services.map((s) => targets.filter((to) => serviceAt(to) === s));
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const { id } of design.nodes) {
      if (causeOf(id)) continue;
      const lost = needs(id).find((copies) => copies.every(causeOf));
      if (lost) {
        failed.set(id, causeOf(lost[0])!);
        changed = true;
      }
    }
  }
  return failed;
}

/** What a component sends on, given what arrives (and how much is writes). */
function passedOn(kind: string, arriving: number, writes: number): number {
  if (kind === 'cache') return arriving * (1 - READ_SHARE * CACHE_HIT_RATE);
  if (kind === 'cdn') return arriving * (1 - READ_SHARE * CDN_HIT_RATE);
  // A database passes on only its changes (to a replica, a relay…).
  if (DATABASES.has(kind))
    return (arriving - writes) * (1 - READ_SHARE) + writes;
  return arriving;
}

interface Share {
  requests: number;
  /** True when every request is a write, so all of it is a change. */
  writesOnly?: boolean;
}

/** How a component's outgoing requests are shared among what it calls. */
function share(
  design: Design,
  node: DesignNode,
  sent: number,
  targets: string[],
  scenario: Scenario,
  actionsOnly = false,
): Map<string, Share> {
  const result = new Map<string, Share>();
  const kindOf = (id: string) => design.getNode(id).kind;
  for (const to of targets.filter((id) => SCHEDULED.has(kindOf(id)))) {
    result.set(to, { requests: 0 });
  }
  targets = targets.filter((id) => !SCHEDULED.has(kindOf(id)));
  if (targets.length === 0) return result;
  if (SPLITTERS.has(node.kind)) {
    for (const to of targets) {
      result.set(to, { requests: sent / targets.length });
    }
    return result;
  }
  if (DATABASES.has(node.kind)) {
    // Every copy (or relay) needs every change, so none of it is shared.
    for (const to of targets) result.set(to, { requests: sent });
    return result;
  }

  const usesCache = targets.some((to) => kindOf(to) === 'cache');
  const cacheMisses = usesCache ? 1 - CACHE_HIT_RATE : 1;
  const { primaries, replicas } = primariesAndReplicas(design, targets);
  // Copies of one service share the work; each other service it calls
  // gets every request.
  const copiesAmong = (id: string) =>
    targets.filter(
      (to) => serviceOf(design.getNode(to)) === serviceOf(design.getNode(id)),
    ).length;
  for (const to of targets) {
    const kind = kindOf(to);
    const queries = sent * scenario.queriesPerRequest;
    if (primaries.includes(to)) {
      // Writes go to the primary; its replicas answer the reads.
      const writes = (queries * (1 - READ_SHARE)) / primaries.length;
      result.set(to, { requests: writes, writesOnly: true });
      continue;
    }
    if (replicas.includes(to)) {
      const reads = queries * READ_SHARE * cacheMisses;
      result.set(to, { requests: reads / replicas.length });
      continue;
    }
    let requests = sent / copiesAmong(to);
    if (MESSAGING.has(kind) && !actionsOnly) {
      requests *= 1 - READ_SHARE;
    } else if (DATA_PATH.has(kind) && !DATA_PATH.has(node.kind)) {
      // Entering the database path: each request makes its queries here,
      // once, and a cache in front answers most reads before they arrive.
      requests *= scenario.queriesPerRequest;
      if (usesCache) requests *= 1 - READ_SHARE * CACHE_HIT_RATE;
    }
    result.set(to, { requests });
  }
  return result;
}

/**
 * Among the databases a component uses, the replicas (copied to by another
 * of them) and the primaries that copy to them.
 */
export function primariesAndReplicas(
  design: Design,
  targets: string[],
): { primaries: string[]; replicas: string[] } {
  const isDatabase = (id: string) => DATABASES.has(design.getNode(id).kind);
  const copiesTo = (from: string, to: string) =>
    design.cables.some(
      (cable) => cable.from.nodeId === from && cable.to.nodeId === to,
    );
  const databases = targets.filter(isDatabase);
  const replicas = databases.filter((replica) =>
    databases.some((primary) => copiesTo(primary, replica)),
  );
  const primaries = databases.filter((primary) =>
    replicas.some((replica) => copiesTo(primary, replica)),
  );
  return { primaries, replicas };
}

/**
 * Every component reachable from a client, ordered so that each comes after
 * everything that sends to it. Cables that lead back into a component
 * already on the current path are loops; they are returned separately.
 */
function forwardOrder(
  clients: DesignNode[],
  callees: Map<string, string[]>,
): { order: string[]; loops: Set<string> } {
  const finished: string[] = [];
  const loops = new Set<string>();
  const visited = new Set<string>();
  const onPath = new Set<string>();

  function visit(id: string): void {
    visited.add(id);
    onPath.add(id);
    for (const to of callees.get(id) ?? []) {
      if (onPath.has(to)) loops.add(`${id}>${to}`);
      else if (!visited.has(to)) visit(to);
    }
    onPath.delete(id);
    finished.push(id);
  }

  for (const client of clients) if (!visited.has(client.id)) visit(client.id);
  return { order: finished.reverse(), loops };
}

const reachable = (start: string, next: (from: string) => string[]) =>
  reachableFrom([start], next);

/** Everything `next` leads to from the starts, one step or more. */
export function reachableFrom(
  starts: Iterable<string>,
  next: (from: string) => string[],
): Set<string> {
  const seen = new Set<string>();
  const stack = [...starts].flatMap(next);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...next(id));
  }
  return seen;
}

/** Every component a client's cables lead to, whatever is down or busy. */
export function reachedAlongCables(design: Design): Set<string> {
  const clients = design.nodes.filter((node) => node.kind === 'client');
  return reachableFrom(
    clients.map((client) => client.id),
    (id) => design.callees(id),
  );
}
