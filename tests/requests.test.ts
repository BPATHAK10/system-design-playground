import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Design } from '../src/model/design.ts';
import {
  AVERAGE_DAY,
  computeLoad,
  requestRoutes,
} from '../src/simulation/load.ts';
import {
  dotsPerSecond,
  planTrip,
  tripReport,
  waitSeconds,
  type Trip,
  type TripWorld,
} from '../src/simulation/requests.ts';
import { board } from './board.ts';

function worldOf(design: Design, down: string[] = []): TripWorld {
  const gone = new Set(down);
  return {
    design,
    routes: requestRoutes(design),
    live: requestRoutes(design, gone),
    load: computeLoad(design, { ...AVERAGE_DAY, down: gone }),
  };
}

/** Random numbers in a fixed order, so every choice is known. */
const sequence = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

const READ = 0.1;
const WRITE = 0.9;

/** The trip as "from>to" for each cable crossed, by component kind. */
function hops(design: Design, trip: Trip): string[] {
  const kind = (id: string) => design.getNode(id).kind;
  return trip.legs.flatMap((leg) =>
    leg.type === 'travel' ? [`${kind(leg.from)}>${kind(leg.to)}`] : [],
  );
}

test('a request through a load balancer goes to one server and comes back', () => {
  const { design } = board(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
      db: 'sql-database',
    },
    ['users>lb', 'lb>a', 'lb>b', 'a>db', 'b>db'],
  );
  const trip = planTrip(worldOf(design), design.nodes[0].id, sequence(READ));
  assert.equal(trip.answered, true);
  assert.deepEqual(hops(design, trip), [
    'client>load-balancer',
    'load-balancer>app-server',
    'app-server>sql-database',
    'sql-database>app-server',
    'app-server>load-balancer',
    'load-balancer>client',
  ]);
});

const cached = () =>
  board(
    {
      users: 'client',
      app: 'app-server',
      cache: 'cache',
      db: 'sql-database',
      queue: 'queue',
      worker: 'worker',
    },
    ['users>app', 'app>cache', 'app>db', 'app>queue', 'queue>worker'],
  );

test('a cache hit turns back at the cache, sparing the database', () => {
  const { design, id } = cached();
  const trip = planTrip(worldOf(design), id('users'), sequence(READ, 0.1));
  assert.equal(trip.answeredAt, id('cache'));
  assert.ok(!hops(design, trip).includes('app-server>sql-database'));
});

test('a read the cache misses goes on to the database', () => {
  const { design, id } = cached();
  const trip = planTrip(worldOf(design), id('users'), sequence(READ, 0.95));
  assert.equal(trip.answeredAt, null);
  assert.deepEqual(hops(design, trip), [
    'client>app-server',
    'app-server>cache',
    'cache>app-server',
    'app-server>sql-database',
    'sql-database>app-server',
    'app-server>client',
  ]);
});

test('a write skips the cache and hands work to the queue without waiting', () => {
  const { design, id } = cached();
  const trip = planTrip(worldOf(design), id('users'), sequence(WRITE));
  assert.deepEqual(hops(design, trip), [
    'client>app-server',
    'app-server>sql-database',
    'sql-database>app-server',
    'app-server>client',
  ]);
  const handOff = trip.legs.find((leg) => leg.type === 'hand-off');
  assert.ok(handOff && handOff.type === 'hand-off');
  assert.equal(handOff.trip.background, true);
  assert.deepEqual(hops(design, handOff.trip).slice(0, 2), [
    'app-server>queue',
    'queue>worker',
  ]);
});

test('writes go to the primary database and reads to its replica', () => {
  const { design, id } = board(
    {
      users: 'client',
      app: 'app-server',
      primary: 'sql-database',
      replica: 'sql-database',
    },
    ['users>app', 'app>primary', 'app>replica', 'primary>replica'],
  );
  const reached = (random: () => number) =>
    planTrip(worldOf(design), id('users'), random).legs.flatMap((leg) =>
      leg.type === 'travel' && !leg.back && leg.from === id('app')
        ? [leg.to]
        : [],
    );
  for (const pick of [0, 0.99]) {
    assert.deepEqual(reached(sequence(READ, pick)), [id('replica')]);
    assert.deepEqual(reached(sequence(WRITE, pick)), [id('primary')]);
  }
});

test('a queue that is down fails the request that hands it work', () => {
  const { design, id } = board(
    { users: 'client', app: 'app-server', q: 'queue', w: 'worker' },
    ['users>app', 'app>q', 'q>w'],
  );
  const trip = planTrip(
    worldOf(design, [id('q')]),
    id('users'),
    sequence(WRITE),
  );
  assert.equal(trip.answered, false);
  assert.deepEqual(trip.legs.at(-1), {
    type: 'drop',
    at: id('q'),
    why: 'down',
  });
});

test('a write goes through a cache in front of the database to reach it', () => {
  const { design, id } = board(
    { users: 'client', app: 'app-server', cache: 'cache', db: 'sql-database' },
    ['users>app', 'app>cache', 'cache>db'],
  );
  const trip = planTrip(worldOf(design), id('users'), sequence(WRITE));
  assert.ok(hops(design, trip).includes('cache>sql-database'));
});

test('a CDN never answers a write', () => {
  const { design, id } = board(
    { users: 'client', cdn: 'cdn', app: 'app-server' },
    ['users>cdn', 'cdn>app'],
  );
  const trip = planTrip(worldOf(design), id('users'), sequence(WRITE, 0));
  assert.equal(trip.answeredAt, null);
  assert.ok(hops(design, trip).includes('cdn>app-server'));
});

test('a part that is down drops every request that reaches it', () => {
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  const trip = planTrip(
    worldOf(design, [id('app')]),
    id('users'),
    sequence(READ),
  );
  assert.equal(trip.answered, false);
  assert.deepEqual(trip.legs.at(-1), {
    type: 'drop',
    at: id('app'),
    why: 'down',
  });
});

test('a server that is down behind a load balancer is skipped for one that works', () => {
  const { design, id } = board(
    {
      users: 'client',
      lb: 'load-balancer',
      a: 'app-server',
      b: 'app-server',
    },
    ['users>lb', 'lb>a', 'lb>b'],
  );
  for (const pick of [0.1, 0.9]) {
    const trip = planTrip(
      worldOf(design, [id('a')]),
      id('users'),
      sequence(READ, pick),
    );
    assert.equal(trip.answered, true);
    assert.ok(
      trip.legs.every((leg) => leg.type !== 'travel' || leg.to !== id('a')),
    );
  }
});

test('a part that is too busy drops some requests and makes the rest wait', () => {
  // About twice what one server can take.
  const { design, id } = board(
    { users: 'client', app: 'app-server' },
    ['users>app'],
    1400,
  );
  const world = worldOf(design);
  // Read or write, which server (there's one), then whether it's dropped.
  const dropped = planTrip(world, id('users'), sequence(READ, 0.5, 0.2));
  assert.equal(dropped.answered, false);
  assert.equal(dropped.legs.at(-1)?.type, 'drop');
  const waited = planTrip(world, id('users'), sequence(READ, 0.5, 0.8));
  assert.equal(waited.answered, true);
  assert.ok(waited.legs.some((leg) => leg.type === 'wait' && leg.seconds > 2));
});

test('monitoring and batch jobs are never on a request’s way', () => {
  const { design, id } = board(
    {
      users: 'client',
      app: 'app-server',
      metrics: 'metrics',
      batch: 'batch-processing',
    },
    ['users>app', 'app>metrics', 'app>batch'],
  );
  const trip = planTrip(worldOf(design), id('users'), sequence(READ));
  assert.deepEqual(hops(design, trip), [
    'client>app-server',
    'app-server>client',
  ]);
});

test('waits grow sharply as a part fills up, to a limit', () => {
  assert.ok(waitSeconds(0.2) < 0.05);
  assert.ok(waitSeconds(0.9) > waitSeconds(0.75));
  assert.equal(waitSeconds(1.5), waitSeconds(0.999));
});

test('a side project sends a dot now and then; millions of users, a steady stream', () => {
  assert.equal(dotsPerSecond(0), 0);
  assert.ok(dotsPerSecond(0.6) < 2);
  assert.ok(dotsPerSecond(580) > dotsPerSecond(5.8));
  assert.equal(dotsPerSecond(1e9), 10);
});

test('a trip report adds a network hop and the time at each part it reached', () => {
  const { design, id } = cached();
  const world = worldOf(design);
  const trip = planTrip(world, id('users'), sequence(READ, 0.1));
  const report = tripReport(world, trip);
  assert.deepEqual(
    report.steps.map((step) => [step.nodeId, step.networkMs]),
    [
      [id('app'), 0],
      [id('cache'), 0.5],
    ],
  );
  const sum = report.steps.reduce((a, s) => a + s.networkMs + s.serviceMs, 0);
  assert.equal(report.totalMs, sum);
  assert.equal(report.dropped, null);
});
