import {
  ON_THE_BOARD,
  type AnswerKey,
  type RuleResult,
} from '../simulation/answerKey.ts';
import {
  duration,
  EXAM_LENGTHS,
  EXAM_MINUTES,
  PASS_SHARE,
  type Attempt,
} from '../simulation/exam.ts';
import { answerField, resultItem } from './checkPanel.ts';
import { compareTable } from './compareTable.ts';
import { element, section } from './dom.ts';

export interface ExamState {
  readingId: string;
  readingUrl: string;
  title: string;
  startedAt: number;
  endsAt: number;
}

/** How to start an exam on a question: its length, and a button. */
export function startExamControl(
  isBoss: boolean,
  start: (minutes: number) => void,
  /** The world to clear first, for a boss whose world is still locked. */
  lockedUntil = 0,
): HTMLElement {
  if (lockedUntil) {
    return section('Exam', [
      element(
        'p',
        'score-note',
        `🔒 This boss's world is still locked. Clear a boss of World ${lockedUntil} to take its exam; practise it here any time.`,
      ),
    ]);
  }
  const length = document.createElement('select');
  length.setAttribute('aria-label', 'Exam length');
  for (const minutes of EXAM_LENGTHS) {
    const option = new Option(`${minutes} minutes`, String(minutes));
    option.selected = minutes === EXAM_MINUTES;
    length.append(option);
  }
  const go = element('button', 'fix-action exam-start', 'Start exam');
  go.setAttribute('type', 'button');
  go.addEventListener('click', () => start(Number(length.value)));
  const row = element('div', 'exam-controls');
  row.append(length, go);
  return section('Exam', [
    element(
      'p',
      'score-note',
      `${isBoss ? 'A boss: clear it with a B or better and 7 in 10 checks right, including any stated traffic, to open the next world. ' : ''}The board is cleared, and hints, Fix, the flow check, the score and the answer stay hidden until you submit. Your notes stay.`,
    ),
    row,
  ]);
}

/** The exam's numbers and choices to answer; the board is the rest. */
export function examQuestions(
  key: AnswerKey,
  typed: Map<string, string>,
): HTMLElement {
  const asked = key.rules.filter((rule) => !ON_THE_BOARD.has(rule.type));
  const onBoard = key.rules.length - asked.length;
  const form = element('div', 'check-set');
  // Typing must not reach the board's shortcuts.
  form.addEventListener('keydown', (event) => event.stopPropagation());
  form.append(
    element(
      'p',
      'score-note',
      `${onBoard} ${onBoard === 1 ? 'check' : 'checks'} will look at your board, and ${asked.length} at your answers here. Submit when you're done.`,
    ),
    ...asked.map((rule) => answerField(rule, typed)),
  );
  return section('Your answers', [form]);
}

/** What an attempt achieved, check by check, now the answer can be seen. */
export function examReport(
  attempt: Attempt,
  results: RuleResult[],
  clearedBoss: boolean,
  showMe: (nodeIds: string[]) => void,
): HTMLElement {
  const needed = Math.ceil(PASS_SHARE * attempt.total);
  const points = attempt.right + attempt.close / 2;
  const headline = attempt.passed
    ? clearedBoss
      ? 'Boss cleared ✓: the next world is open'
      : 'Passed ✓'
    : 'Not yet';
  const why = attempt.passed
    ? ''
    : [
        attempt.grade === 'A' || attempt.grade === 'B'
          ? ''
          : `the grade is ${attempt.grade}, and it needs a B`,
        points >= needed
          ? ''
          : `${points} of ${attempt.total} checks right, and it needs ${needed}`,
        attempt.trafficHeld ? '' : "the stated traffic isn't held",
      ]
        .filter(Boolean)
        .join('; ');
  const list = element('ul', 'check-results');
  list.append(...results.map((result) => resultItem(result, showMe)));
  return section(`${attempt.mode === 'exam' ? 'Exam' : 'Practice'} result`, [
    element(
      'p',
      `exam-headline ${attempt.passed ? 'exam-passed' : 'exam-not-yet'}`,
      headline,
    ),
    element(
      'p',
      'score-note',
      `Grade ${attempt.grade} (${attempt.overall}) · ${points} of ${attempt.total} checks · ${duration(attempt)}${why ? ` · ${why}` : ''}. The answer steps are open below.`,
    ),
    list,
  ]);
}

const when = (time: number) =>
  new Date(time).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Every attempt at a question, newest first, and any two side by side. */
export function attemptsSection(attempts: Attempt[]): HTMLElement | null {
  if (attempts.length === 0) return null;
  const sorted = [...attempts].sort((a, b) => b.finishedAt - a.finishedAt);
  const label = (attempt: Attempt) =>
    `${attempt.mode === 'exam' ? 'Exam' : 'Practice'}, ${when(attempt.finishedAt)}`;
  const list = element('ul', 'check-results');
  for (const attempt of sorted) {
    const points = attempt.right + attempt.close / 2;
    list.append(
      element(
        'li',
        'check-result',
        `${label(attempt)} · ${attempt.grade} (${attempt.overall}) · ${points} of ${attempt.total} checks · ${duration(attempt)}${attempt.passed ? (attempt.mode === 'exam' ? ' · ✓ passed' : ' · would pass') : ''}`,
      ),
    );
  }
  const content: HTMLElement[] = [list];
  if (sorted.length >= 2) {
    const pick = (selected: number) => {
      const select = document.createElement('select');
      sorted.forEach((attempt, i) => {
        const option = new Option(label(attempt), String(i));
        option.selected = i === selected;
        select.append(option);
      });
      return select;
    };
    // The latest against the one before it, to see what changed.
    const a = pick(1);
    const b = pick(0);
    const table = element('div');
    const show = () =>
      table.replaceChildren(
        compareTable(
          sorted[Number(a.value)].snapshot,
          sorted[Number(b.value)].snapshot,
          ['A', 'B'],
        ),
      );
    a.addEventListener('change', show);
    b.addEventListener('change', show);
    show();
    const pickers = element('div', 'exam-controls');
    pickers.append(a, b);
    content.push(element('h4', 'check-title', 'Compare two'), pickers, table);
  }
  return section('Your attempts', content);
}

/**
 * The bar shown during an exam: what it's on, the time left, and Submit.
 * When time runs out it submits by itself.
 */
export function createExamBar(
  bar: HTMLElement,
  { submit, quit }: { submit: () => void; quit: () => void },
) {
  const title = element('span', 'exam-title');
  const clock = element('strong', 'exam-clock');
  const send = element('button', 'fix-action', 'Submit');
  send.setAttribute('type', 'button');
  send.addEventListener('click', submit);
  const stop = element('button', 'secondary-button', 'Give up');
  stop.setAttribute('type', 'button');
  stop.addEventListener('click', quit);
  bar.replaceChildren(title, clock, send, stop);
  let ticking: number | undefined;

  return {
    show(exam: ExamState): void {
      bar.hidden = false;
      title.textContent = `Exam: ${exam.title}`;
      window.clearInterval(ticking);
      const tick = () => {
        const left = Math.max(0, exam.endsAt - Date.now());
        const minutes = Math.floor(left / 60_000);
        const seconds = Math.floor((left % 60_000) / 1000);
        clock.textContent = `${minutes}:${String(seconds).padStart(2, '0')} left`;
        if (left === 0) {
          window.clearInterval(ticking);
          submit();
        }
      };
      tick();
      ticking = window.setInterval(tick, 1000);
    },
    hide(): void {
      bar.hidden = true;
      window.clearInterval(ticking);
    },
  };
}
