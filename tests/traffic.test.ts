import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TrafficRun, type TrafficWorld } from '../src/board/traffic.ts';
import type { Design } from '../src/model/design.ts';
import {
  AVERAGE_DAY,
  computeLoad,
  requestRoutes,
} from '../src/simulation/load.ts';
import { board } from './board.ts';

function worldOf(design: Design, travel = 0.5): TrafficWorld {
  const down = new Set<string>();
  return {
    design,
    routes: requestRoutes(design),
    live: requestRoutes(design, down),
    load: computeLoad(design, AVERAGE_DAY),
    down,
    scenario: AVERAGE_DAY,
    travelSeconds: () => travel,
  };
}

const simple = (requestsPerSecond = 580) =>
  board(
    { users: 'client', app: 'app-server', db: 'sql-database' },
    ['users>app', 'app>db'],
    requestsPerSecond,
  );

test('clients send more dots the more traffic they have', () => {
  const count = (requestsPerSecond: number) => {
    const { design } = simple(requestsPerSecond);
    const run = new TrafficRun(() => 0.5);
    // Slow cables, so the dots are all still on their way.
    run.advance(10, worldOf(design, 100));
    return run.count;
  };
  assert.ok(count(580) > count(1));
  assert.ok(count(1) >= 1);
});

test('dots finish their trips and leave the board', () => {
  const { design, id } = simple();
  const run = new TrafficRun(() => 0.5);
  run.advance(1, worldOf(design, 0.1));
  assert.ok(run.count > 0);
  // Nobody sends anything more: what's on its way arrives and is gone.
  design.setUsers(id('users'), 0);
  run.advance(10, worldOf(design, 0.1));
  assert.equal(run.count, 0);
});

test('paused traffic stands still until a step moves it on', () => {
  const { design } = simple();
  const run = new TrafficRun(() => 0.5);
  const world = worldOf(design, 100);
  run.playing = false;
  run.tick(5, world);
  assert.equal(run.count, 0);
  for (let i = 0; i < 8; i++) run.step(world);
  assert.ok(run.count > 0);
});

test('faster speeds move the same traffic sooner', () => {
  const { design } = simple();
  const at = (speed: number) => {
    const run = new TrafficRun(() => 0.5);
    run.speed = speed;
    run.tick(1, worldOf(design, 100));
    return run.count;
  };
  assert.ok(at(4) > at(1));
});

test('a followed request is marked while it travels, and noted when it ends', () => {
  const { design } = simple();
  const run = new TrafficRun(() => 0.5);
  const world = worldOf(design, 0.2);
  run.follow();
  run.advance(0.5, world);
  assert.ok(run.followed);
  assert.ok(run.dots(world).some((dot) => dot.followed));
  run.advance(10, world);
  assert.equal(run.followed?.ended, true);
});

test('removing a part removes the requests on their way to it', () => {
  const { design, id } = simple();
  const run = new TrafficRun(() => 0.5);
  run.advance(3, worldOf(design, 100));
  assert.ok(run.count > 0);
  design.removeNode(id('app'));
  run.advance(0.1, worldOf(design, 100));
  assert.equal(
    run
      .dots(worldOf(design, 100))
      .filter((dot) => dot.type === 'moving' && dot.to === id('app')).length,
    0,
  );
});
