import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMPONENT_KINDS } from '../src/content/components.ts';
import aws from '../src/content/terraform/aws.json' with { type: 'json' };
import { COSTS, computeCost, HOURS_PER_MONTH } from '../src/simulation/cost.ts';
import { computeLoad } from '../src/simulation/load.ts';
import { board } from './board.ts';

const costOf = (design: ReturnType<typeof board>['design']) =>
  computeCost(design, computeLoad(design));

const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('a server costs its hourly price for the 730 hours of a month', () => {
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  const report = costOf(design);
  const line = report.lines.find(
    (candidate) => candidate.nodeId === id('app'),
  )!;
  close(line.fixed, 0.0208 * HOURS_PER_MONTH);
  assert.equal(line.usage, 0);
  close(report.total, line.fixed);
});

test('pay-per-request services cost what a month of traffic adds up to', () => {
  // 10 a second for 730 hours is 26.28 million requests, at $1 a million.
  const { design, id } = board({ users: 'client', gw: 'api-gateway' }, [
    'users>gw',
  ]);
  const line = costOf(design).lines.find((l) => l.nodeId === id('gw'))!;
  close(line.millionRequests, 26.28);
  close(line.usage, 26.28);
  assert.equal(line.fixed, 0);
});

test('components with no AWS price are listed as unpriced', () => {
  const { design, id } = board(
    { users: 'client', app: 'app-server', pay: 'external-service' },
    ['users>app', 'app>pay'],
  );
  assert.deepEqual(costOf(design).unpriced, [id('pay')]);
});

test('every price is for a component kind that exists', () => {
  const kinds = COMPONENT_KINDS.map((kind) => kind.id);
  for (const kind of Object.keys(COSTS.kinds)) {
    assert.ok(kinds.includes(kind), kind);
  }
});

test('everything the Terraform export creates has a price', () => {
  const creates = Object.entries(aws.kinds)
    .filter(([, spec]) =>
      ('block' in spec ? spec.block : []).some((line) =>
        line.startsWith('resource '),
      ),
    )
    .map(([kind]) => kind);
  assert.ok(creates.length > 10);
  for (const kind of creates) assert.ok(COSTS.kinds[kind], kind);
});

test('every copy of a server is billed', () => {
  const { design, id } = board({ users: 'client', app: 'app-server' }, [
    'users>app',
  ]);
  design.setCopies(id('app'), 3);
  const line = costOf(design).lines.find((l) => l.nodeId === id('app'))!;
  close(line.fixed, 3 * 0.0208 * HOURS_PER_MONTH);
});
