import { findKind } from '../content/components.ts';
import { copiesOf, type Design } from '../model/design.ts';
import { tidyUp } from '../model/layout.ts';
import type { Template } from '../model/templates.ts';
import type { AnswerKey } from './answerKey.ts';
import { BUSY_AT, computeLoad, WORST_DAY, type Scenario } from './load.ts';

/** For each kind, the kinds wired into it on the lesson boards, most first. */
export type Wiring = Map<string, string[]>;

/** How the lesson boards connect each kind, counted over all their cables. */
export function usualWiring(templates: Template[]): Wiring {
  const counts = new Map<string, Map<string, number>>();
  for (const template of templates) {
    const kindOf = new Map(template.nodes.map((node) => [node.id, node.kind]));
    for (const cable of template.cables) {
      const from = kindOf.get(cable.from.split('.')[0]);
      const to = kindOf.get(cable.to.split('.')[0]);
      if (!from || !to || from === to) continue;
      const into = counts.get(to) ?? new Map<string, number>();
      into.set(from, (into.get(from) ?? 0) + 1);
      counts.set(to, into);
    }
  }
  return new Map(
    [...counts].map(([kind, into]) => [
      kind,
      [...into].sort((a, b) => b[1] - a[1]).map(([from]) => from),
    ]),
  );
}

/** Where a kind no lesson board wires yet hangs from: a server. */
const UNWIRED_FROM = ['app-server', 'worker'];

const SIZING_PASSES = 8;

export interface AnswerBoardNotes {
  /** Kinds the key doesn't connect, wired the way the lesson boards do. */
  wiredAsUsual: string[];
  /** The users the board was sized for, from the key; null if it says none. */
  sizedFor: number | null;
}

/**
 * Puts an answer key's design on the board: every part its rules name, the
 * paths it quotes, a copy to take over where it asks for redundancy, and the
 * traffic it states. A part the key doesn't connect is wired the way the
 * lesson boards wire its kind, and copies are added, by the playground's
 * own model, until the stated traffic holds. Then it's tidied up.
 */
export function buildAnswerBoard(
  design: Design,
  key: AnswerKey,
  wiring: Wiring,
): AnswerBoardNotes {
  design.clear();
  const byKind = new Map<string, string[]>();
  const add = (kind: string, count = 1) => {
    const ids = byKind.get(kind) ?? [];
    while (ids.length < count) {
      ids.push(design.addNode(kind, { x: 0, y: 0 }).id);
    }
    byKind.set(kind, ids);
  };
  add('client');
  for (const rule of key.rules) {
    if (rule.type === 'component') add(rule.kind, rule.min ?? 1);
    if (rule.type === 'redundant') add(rule.kind);
    if (rule.type === 'path') rule.through.forEach((kind) => add(kind));
  }

  const connect = (from: string, to: string) =>
    design.connect(
      { nodeId: from, side: 'right' },
      { nodeId: to, side: 'left' },
    );
  for (const rule of key.rules) {
    if (rule.type !== 'path') continue;
    for (let i = 1; i < rule.through.length; i++) {
      const [from] = byKind.get(rule.through[i - 1])!;
      for (const to of byKind.get(rule.through[i])!) {
        if (to !== from) connect(from, to);
      }
    }
  }

  const wiredAsUsual = attachTheRest(design, byKind, wiring, connect);

  const traffic = key.rules.flatMap((rule) =>
    rule.type === 'traffic' ? [rule] : [],
  );
  const users = Math.max(0, ...traffic.map((rule) => rule.users));
  const [client] = byKind.get('client')!;
  if (users > 0) design.setUsers(client, users);
  for (const rule of key.rules) {
    if (rule.type !== 'redundant') continue;
    for (const id of byKind.get(rule.kind)!) {
      design.setCopies(id, Math.max(2, copiesOf(design.getNode(id))));
    }
  }
  // Sized for the worst day too, as the score judges it, so the stated
  // traffic holds with room for a rush.
  for (const rule of traffic) {
    sizeCopies(design, { ...WORST_DAY, totalUsers: rule.users });
  }
  tidyUp(design);
  return { wiredAsUsual, sizedFor: users > 0 ? users : null };
}

/**
 * Connects every part traffic can't reach yet, from a part of the kind the
 * lesson boards most often wire into it. A part of that kind already on the
 * board is wired first, so a load balancer sits in front of the servers
 * rather than beside them; failing any, from the users.
 */
function attachTheRest(
  design: Design,
  byKind: Map<string, string[]>,
  wiring: Wiring,
  connect: (from: string, to: string) => void,
): string[] {
  const [client] = byKind.get('client')!;
  const wired: string[] = [];
  const reached = new Set<string>();
  const reach = (id: string) => {
    if (reached.has(id)) return;
    reached.add(id);
    for (const { from, to } of design.cables) {
      if (from.nodeId === id) reach(to.nodeId);
    }
  };
  reach(client);
  const visiting = new Set<string>();
  const attach = (id: string) => {
    if (reached.has(id) || visiting.has(id)) return;
    visiting.add(id);
    const kind = design.getNode(id).kind;
    const usual = (wiring.get(kind) ?? UNWIRED_FROM).filter(
      (other) => other !== kind,
    );
    // Never from its own chain: that would only make a loop.
    const after = downstreamOf(design, id);
    const onBoard = usual
      .flatMap((other) => byKind.get(other) ?? [])
      .filter((other) => !after.has(other));
    const from = onBoard.find((other) => !visiting.has(other)) ?? client;
    attach(from);
    connect(from, id);
    wired.push(kind);
    reach(id);
    visiting.delete(id);
  };
  for (const node of design.nodes) {
    // Only the start of a loose chain needs wiring; the rest follows it.
    const fed = design.cables.some(
      (cable) => cable.to.nodeId === node.id && !reached.has(cable.from.nodeId),
    );
    if (!fed) attach(node.id);
  }
  for (const node of design.nodes) attach(node.id);
  return [...new Set(wired)];
}

/** Every part a component's cables lead to, directly or not. */
function downstreamOf(design: Design, id: string): Set<string> {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const at = stack.pop()!;
    for (const { from, to } of design.cables) {
      if (from.nodeId === at && !seen.has(to.nodeId)) {
        seen.add(to.nodeId);
        stack.push(to.nodeId);
      }
    }
  }
  return seen;
}

/** Adds copies wherever a part would be busy, until the traffic holds. */
function sizeCopies(design: Design, scenario: Scenario): void {
  for (let pass = 0; pass < SIZING_PASSES; pass++) {
    const load = computeLoad(design, scenario);
    let changed = false;
    for (const node of design.nodes) {
      if (node.kind === 'client') continue;
      const ratio = load.nodes.get(node.id)?.ratio ?? 0;
      if (ratio <= BUSY_AT || !Number.isFinite(ratio)) continue;
      // As many as keep it under busy, plus one spare to take over: what the
      // score's cost check allows, so the answer loses no points for it.
      const copies = copiesOf(node);
      const spare = findKind(node.kind).redundant ? 0 : 1;
      design.setCopies(node.id, Math.ceil((copies * ratio) / BUSY_AT) + spare);
      changed = true;
    }
    if (!changed) return;
  }
}
