import { findKind, isKnownKind } from '../content/components.ts';
import type { Design } from '../model/design.ts';
import { judge, parseGuess, type Verdict } from './estimate.ts';
import { formatNumber } from './format.ts';
import { AVERAGE_DAY, WORST_DAY, computeLoad, describeUsers } from './load.ts';
import { reachedByTraffic, withoutCopy } from './score.ts';

/** Where in its reading a rule comes from, word for word. */
export interface Citation {
  /** The section's heading; empty for the introduction. */
  section: string;
  quote: string;
}

interface RuleBase {
  id: string;
  /** What the rule asks of a design, in plain words. */
  says: string;
  /** For keys drafted from a source: the words it rests on. */
  source?: Citation;
  /** For rules you write: where you read it, in your words. */
  note?: string;
}

export type Rule =
  | (RuleBase & { type: 'component'; kind: string; min?: number })
  | (RuleBase & { type: 'path'; through: string[] })
  | (RuleBase & { type: 'redundant'; kind: string })
  | (RuleBase & { type: 'traffic'; users: number; day: 'average' | 'worst' })
  | (RuleBase & {
      type: 'estimate';
      prompt: string;
      answer: number;
      unit: string;
      working?: string[];
    })
  | (RuleBase & {
      type: 'choice';
      prompt: string;
      options: string[];
      answer: string;
    });

export interface AnswerKey {
  /** The reading it checks answers to. */
  reading: string;
  /** When it was last checked against the reading, by a person. */
  reviewed: string;
  rules: Rule[];
}

export interface RuleResult {
  rule: Rule;
  verdict: Verdict | 'blank';
  /** What was found, in plain words. */
  detail: string;
  /** Components to point at. */
  nodeIds: string[];
}

/** Rules about the board, as opposed to numbers and choices typed in. */
export const ON_THE_BOARD = new Set([
  'component',
  'path',
  'redundant',
  'traffic',
]);

/** What's wrong with a rule's shape, if anything (for files and the editor). */
export function ruleProblems(rule: Rule): string[] {
  const problems: string[] = [];
  if (!rule.id || !rule.says?.trim()) problems.push('needs an id and says');
  const kinds =
    rule.type === 'path' ? rule.through : 'kind' in rule ? [rule.kind] : [];
  for (const kind of kinds) {
    if (!isKnownKind(kind)) problems.push(`unknown component "${kind}"`);
  }
  if (rule.type === 'path' && rule.through.length < 2) {
    problems.push('a path needs two or more components');
  }
  if (rule.type === 'traffic' && !(rule.users > 0)) {
    problems.push('traffic needs a number of users');
  }
  if (rule.type === 'estimate' && !Number.isFinite(rule.answer)) {
    problems.push('an estimate needs a number');
  }
  if (rule.type === 'choice' && !rule.options.includes(rule.answer)) {
    problems.push('the answer must be one of the options');
  }
  return problems;
}

const labelOf = (kind: string) => findKind(kind).label;

/** Every component reachable from a node, following cables from → to. */
function reachableFrom(design: Design, start: string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [...start];
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const { from, to } of design.cables) {
      if (from.nodeId !== id || seen.has(to.nodeId)) continue;
      seen.add(to.nodeId);
      stack.push(to.nodeId);
    }
  }
  return seen;
}

/** Components of a kind that traffic from a client reaches. */
function reachedOfKind(design: Design, kind: string): string[] {
  const clients = design.nodes.filter((node) => node.kind === 'client');
  const reached = reachableFrom(
    design,
    clients.map((node) => node.id),
  );
  return design.nodes
    .filter((node) => node.kind === kind && reached.has(node.id))
    .map((node) => node.id);
}

/** The first chain of components of these kinds, in order, if any. */
function chain(design: Design, kinds: string[]): string[] | null {
  const ofKind = (kind: string) =>
    design.nodes.filter((node) => node.kind === kind).map((node) => node.id);
  function from(id: string, rest: string[]): string[] | null {
    if (rest.length === 0) return [id];
    const reached = reachableFrom(design, [id]);
    for (const next of ofKind(rest[0])) {
      if (!reached.has(next)) continue;
      const tail = from(next, rest.slice(1));
      if (tail) return [id, ...tail];
    }
    return null;
  }
  for (const start of ofKind(kinds[0])) {
    const found = from(start, kinds.slice(1));
    if (found) return found;
  }
  return null;
}

/** Checks one rule against the board, or against what was typed for it. */
export function checkRule(design: Design, rule: Rule, typed = ''): RuleResult {
  const result = (
    verdict: RuleResult['verdict'],
    detail: string,
    nodeIds: string[] = [],
  ): RuleResult => ({ rule, verdict, detail, nodeIds });

  switch (rule.type) {
    case 'component': {
      const min = rule.min ?? 1;
      const found = reachedOfKind(design, rule.kind);
      const label = labelOf(rule.kind);
      if (found.length >= min) {
        return result('right', `Found ${found.length} × ${label}.`, found);
      }
      const have = found.length === 0 ? 'No' : `Only ${found.length} ×`;
      const need = min > 1 ? `; it needs ${min}` : '';
      return result('wrong', `${have} ${label} that traffic reaches${need}.`);
    }
    case 'path': {
      const found = chain(design, rule.through);
      const names = rule.through.map(labelOf).join(' → ');
      return found
        ? result('right', `Traffic goes ${names}.`, found)
        : result('wrong', `Nothing on the board goes ${names}.`);
    }
    case 'redundant': {
      const present = design.nodes.some((node) => node.kind === rule.kind);
      if (!present) {
        return result(
          'wrong',
          `There's no ${labelOf(rule.kind)} on the board.`,
        );
      }
      // Only parts traffic reaches count: an unconnected one proves nothing.
      const used = [...reachedByTraffic(design)].filter(
        (id) => design.getNode(id).kind === rule.kind,
      );
      if (used.length === 0) {
        return result(
          'wrong',
          `No traffic reaches the ${labelOf(rule.kind)}: connect it.`,
        );
      }
      const alone = withoutCopy(design, used);
      return alone.length === 0
        ? result(
            'right',
            `Every ${labelOf(rule.kind)} has a copy to take over.`,
          )
        : result(
            'wrong',
            `${alone.length} × ${labelOf(rule.kind)} with nothing to take over if it fails.`,
            alone,
          );
    }
    case 'traffic': {
      const day = rule.day === 'worst' ? WORST_DAY : AVERAGE_DAY;
      const load = computeLoad(design, { ...day, totalUsers: rule.users });
      const when = `At ${describeUsers(rule.users)} on ${rule.day === 'worst' ? 'the worst day' : 'an average day'}`;
      if (load.health.size === 0) {
        return result('wrong', `${when}, nothing answers: connect a client.`);
      }
      const failing = [...load.health].filter(([, h]) => h === 'failing');
      const weakest = [...load.weakestLink.values()].reduce((a, b) =>
        (load.nodes.get(b)?.ratio ?? 0) > (load.nodes.get(a)?.ratio ?? 0)
          ? b
          : a,
      );
      const ratio = load.nodes.get(weakest)?.ratio ?? 0;
      const name =
        design.getNode(weakest).label ?? labelOf(design.getNode(weakest).kind);
      return failing.length === 0
        ? result(
            'right',
            `${when}, users get answers (busiest: ${name} at ${formatNumber(ratio * 100)}%).`,
          )
        : result(
            'wrong',
            `${when}, ${name} gets ${formatNumber(ratio * 100)}% of what it can handle, so some requests fail.`,
            [weakest],
          );
    }
    case 'estimate': {
      if (!typed.trim()) return result('blank', 'Not answered.');
      const guess = parseGuess(typed);
      return guess === null
        ? result('wrong', `"${typed}" isn't a number.`)
        : result(
            judge(guess, rule.answer),
            `The answer is ${formatNumber(rule.answer)} ${rule.unit}.`,
          );
    }
    case 'choice': {
      if (!typed) return result('blank', 'Not answered.');
      return typed === rule.answer
        ? result('right', `Yes: ${rule.answer}.`)
        : result('wrong', `The answer is ${rule.answer}.`);
    }
  }
}

/** Checks every rule; `typed` holds what was entered, by rule id. */
export function checkRules(
  design: Design,
  rules: Rule[],
  typed: ReadonlyMap<string, string> = new Map(),
): RuleResult[] {
  return rules.map((rule) => checkRule(design, rule, typed.get(rule.id)));
}
