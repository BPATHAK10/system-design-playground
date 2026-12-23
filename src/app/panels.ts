/**
 * The panels over the board (flow check, score, Work it out, traffic dots)
 * and the day being simulated (worst day, spike, parts taken down).
 */
import { createAdvice } from '../ui/advice.ts';
import { design, down, scene, undoHistory } from './state.ts';
import { adviseConnection } from '../simulation/connections.ts';
import { findKind } from '../content/components.ts';
import { createFlowPanel } from '../ui/flowPanel.ts';
import { createScorePanel } from '../ui/scorePanel.ts';
import { createEstimatePanel } from '../ui/estimatePanel.ts';
import { checkFlow } from '../simulation/flowCheck.ts';
import { computeScore } from '../simulation/score.ts';
import {
  AVERAGE_DAY,
  type Scenario,
  SPIKE_TIMES,
  WORST_DAY,
} from '../simulation/load.ts';
import { createTrafficPanel } from './trafficPanel.ts';

const flowToggle = document.querySelector<HTMLInputElement>('#flow-toggle')!;
export const worstToggle =
  document.querySelector<HTMLInputElement>('#worst-toggle')!;
export const legendWorst =
  document.querySelector<HTMLElement>('#legend-worst')!;
export const spikeToggle =
  document.querySelector<HTMLInputElement>('#spike-toggle')!;
export const legendSpike =
  document.querySelector<HTMLElement>('#legend-spike')!;
const advice = createAdvice(document.querySelector<HTMLElement>('#advice')!);

/** Pops up advice when a new cable joins two things that don't belong. */
export function adviseOnCable(cableId: string): void {
  const cable = design.getCable(cableId);
  const from = design.getNode(cable.from.nodeId);
  const to = design.getNode(cable.to.nodeId);
  const found = adviseConnection(from.kind, to.kind);
  if (!found) return;
  const nameOf = (node: typeof from) => node.label ?? findKind(node.kind).label;
  advice.showConnection(
    found,
    { from: nameOf(from), to: nameOf(to) },
    {
      flipCable: () => {
        undoHistory.record(design);
        design.flipCable(cableId);
      },
      removeCable: () => {
        undoHistory.record(design);
        design.removeCable(cableId);
        scene.selection = null;
      },
    },
  );
}

const flowPanel = createFlowPanel(
  document.querySelector<HTMLDetailsElement>('#flow-panel')!,
  (id) => {
    scene.selection = { type: 'node', id };
    scene.openWheel = `node:${id}`;
  },
);
export const scorePanel = createScorePanel(
  document.querySelector<HTMLDetailsElement>('#score-panel')!,
  (id) => {
    scene.selection = { type: 'node', id };
    scene.openWheel = `node:${id}`;
  },
);
const estimatePanel = createEstimatePanel(
  document.querySelector<HTMLDetailsElement>('#estimate-panel')!,
);
// The check, score and estimates rerun only when what they depend on changes.
let checkedFor = '';

export function syncFlowPanel(): void {
  const key = JSON.stringify([
    design.nodes.map(({ id, kind, users, label, copies }) => [
      id,
      kind,
      users,
      label,
      copies,
    ]),
    design.cables.map(({ from, to }) => [from.nodeId, to.nodeId]),
    worstToggle.checked,
    spikeToggle.checked,
    [...down],
  ]);
  if (key === checkedFor) return;
  checkedFor = key;
  flowPanel.update(checkFlow(design, scenario()));
  const score = computeScore(design);
  scorePanel.update(design, score, worstToggle.checked);
  estimatePanel.update(design, score, worstToggle.checked);
}

/**
 * The day on the board: the worst day pushes designs the way real rushes
 * do, a spike multiplies the traffic, and components can be taken down.
 */
export function scenario(): Scenario {
  const day = worstToggle.checked ? WORST_DAY : AVERAGE_DAY;
  // Forget components that are gone (deleted, or undone away).
  for (const id of down) {
    if (!design.hasNode(id)) down.delete(id);
  }
  const spike = spikeToggle.checked ? SPIKE_TIMES : 1;
  return { ...day, peak: day.peak * spike, down };
}

flowToggle.checked = scene.flow.enabled;
flowToggle.addEventListener('change', () => {
  scene.flow.enabled = flowToggle.checked;
});

export const trafficPanel = createTrafficPanel({
  design,
  scene,
  down,
  scenario,
});
