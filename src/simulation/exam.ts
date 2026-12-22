import type { Design } from '../model/design.ts';
import { checkRules, type AnswerKey, type RuleResult } from './answerKey.ts';
import { takeSnapshot, type Snapshot } from './compare.ts';
import type { Grade, ScoreReport } from './score.ts';

/** The agreed default; an exam can be set shorter or longer. */
export const EXAM_MINUTES = 45;
export const EXAM_LENGTHS = [30, 45, 60, 90];
/** At least 7 in 10 of the key's checks right clears a boss (with a B). */
export const PASS_SHARE = 0.7;
const PASSING_GRADES: Grade[] = ['A', 'B'];

export interface Attempt {
  readingId: string;
  mode: 'practice' | 'exam';
  /** Milliseconds since 1970. */
  startedAt: number;
  finishedAt: number;
  grade: Grade;
  overall: number;
  right: number;
  /** "Close" estimates count half. */
  close: number;
  total: number;
  /** Every stated traffic check held. */
  trafficHeld: boolean;
  passed: boolean;
  /** Each rule's verdict, by id, to show what went wrong later. */
  verdicts: Record<string, RuleResult['verdict']>;
  /** For comparing attempts side by side. */
  snapshot: Snapshot;
}

/** Whether results clear a boss: B or better, 7 in 10 checks, traffic held. */
export function passes(
  grade: Grade,
  results: RuleResult[],
): { passed: boolean; share: number; trafficHeld: boolean } {
  const points = results.reduce(
    (sum, { verdict }) =>
      sum + (verdict === 'right' ? 1 : verdict === 'close' ? 0.5 : 0),
    0,
  );
  const share = results.length ? points / results.length : 0;
  const trafficHeld = results.every(
    ({ rule, verdict }) => rule.type !== 'traffic' || verdict === 'right',
  );
  return {
    passed:
      PASSING_GRADES.includes(grade) && share >= PASS_SHARE && trafficHeld,
    share,
    trafficHeld,
  };
}

/**
 * Grades an attempt at a question: the design's score, and its answer key's
 * checks against the board and what was typed. Only an exam's pass clears a
 * boss; practice is for learning.
 */
export function gradeAttempt({
  design,
  report,
  key,
  typed,
  mode,
  startedAt,
  finishedAt,
}: {
  design: Design;
  report: ScoreReport;
  key: AnswerKey;
  typed: ReadonlyMap<string, string>;
  mode: Attempt['mode'];
  startedAt: number;
  finishedAt: number;
}): { attempt: Attempt; results: RuleResult[] } {
  const results = checkRules(design, key.rules, typed);
  const { passed, trafficHeld } = passes(report.grade, results);
  const count = (verdict: RuleResult['verdict']) =>
    results.filter((result) => result.verdict === verdict).length;
  const time = new Date(finishedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  return {
    results,
    attempt: {
      readingId: key.reading,
      mode,
      startedAt,
      finishedAt,
      grade: report.grade,
      overall: report.overall,
      right: count('right'),
      close: count('close'),
      total: results.length,
      trafficHeld,
      passed,
      verdicts: Object.fromEntries(
        results.map(({ rule, verdict }) => [rule.id, verdict]),
      ),
      snapshot: takeSnapshot(design, report, time),
    },
  };
}

/** "23 min", "1 h 5 min": how long an attempt took. */
export function duration(attempt: Pick<Attempt, 'startedAt' | 'finishedAt'>) {
  const minutes = Math.max(
    0,
    Math.round((attempt.finishedAt - attempt.startedAt) / 60_000),
  );
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
