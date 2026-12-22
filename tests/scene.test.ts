import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fitCamera,
  project,
  STAGE_SECONDS,
  STAGES,
  stageAt,
  type Camera,
} from '../src/landing/scene.ts';

const camera: Camera = { yaw: 0, pitch: 0.6, scale: 100, cx: 400, cy: 300 };

test('the middle of the ground lands in the middle of the picture', () => {
  const { x, y } = project({ x: 0, y: 0, z: 0 }, camera);
  assert.deepEqual([x, y], [400, 300]);
});

test('higher things are drawn higher up, and nearer things in front', () => {
  const ground = project({ x: 0, y: 0, z: 0 }, camera);
  const top = project({ x: 0, y: 1, z: 0 }, camera);
  const near = project({ x: 0, y: 0, z: 1 }, camera);
  assert.ok(top.y < ground.y);
  assert.ok(near.depth > ground.depth);
  assert.ok(near.y > ground.y);
});

test('turning the camera moves things around the middle, keeping their distance', () => {
  const point = { x: 1, y: 0, z: 0 };
  const straight = project(point, { ...camera, pitch: 0 });
  const turned = project(point, { ...camera, pitch: 0, yaw: Math.PI / 2 });
  assert.equal(straight.x, 500);
  assert.ok(Math.abs(turned.x - 400) < 1e-9);
});

test('the story plays its beats in order, then starts again', () => {
  assert.deepEqual(stageAt(0), { index: 0, progress: 0 });
  assert.equal(stageAt(STAGE_SECONDS * 1.5).index, 1);
  assert.equal(stageAt(STAGE_SECONDS * 3.99).index, 3);
  assert.equal(stageAt(STAGE_SECONDS * STAGES.length).index, 0);
});

test('the camera fits the whole system in the picture, at any angle', () => {
  for (const yaw of [-0.8, -0.62, -0.4]) {
    const fitted = fitCamera(yaw, 0.6, 400, 300);
    for (const point of [
      { x: -3.85, y: 0, z: 0 },
      { x: 3.55, y: 0, z: 1.45 },
      { x: 0.9, y: 1.3, z: -2.1 },
    ]) {
      const { x, y } = project(point, fitted);
      assert.ok(x >= 0 && x <= 400 && y >= 0 && y <= 300);
    }
  }
});
