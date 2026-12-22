import type { Design } from '../model/design.ts';
import {
  CLOSE_WITHIN,
  RIGHT_WITHIN,
  estimateQuestions,
  judge,
  parseGuess,
  type Question,
  type Verdict,
} from '../simulation/estimate.ts';
import { formatDollars, formatMs, formatNumber } from '../simulation/format.ts';
import type { ScoreReport } from '../simulation/score.ts';
import { element, foldOnPressOutside } from './dom.ts';

const VERDICT_TEXT: Record<Verdict | 'blank', string> = {
  right: '✓ Right',
  close: '≈ Close',
  wrong: '✕ Not quite',
  blank: 'Not answered',
};

const PLACEHOLDER: Record<string, string> = {
  'a second': 'requests a second',
  '%': '% busy',
  ms: 'ms',
  $: '$ a month',
};

function formatAnswer(question: Question): string {
  if (question.kind === 'choice') {
    return question.options.find((o) => o.value === question.answer)!.label;
  }
  const { answer, unit } = question;
  if (unit === 'ms') return formatMs(answer);
  if (unit === '$') return `${formatDollars(answer)} a month`;
  if (unit === '%') return `${formatNumber(answer)}%`;
  return `${formatNumber(answer)} a second`;
}

function verdictFor(question: Question, guess: string): Verdict | 'blank' {
  if (guess.trim() === '') return 'blank';
  if (question.kind === 'choice') {
    return guess === question.answer ? 'right' : 'wrong';
  }
  const value = parseGuess(guess);
  return value === null ? 'wrong' : judge(value, question.answer);
}

/**
 * Asks for estimates about the design on the board (requests, load, latency,
 * cost, what breaks first) before revealing them, then marks each and shows
 * how it's worked out. Typed guesses survive changes to the board.
 */
export function createEstimatePanel(panel: HTMLDetailsElement): {
  update(design: Design, report: ScoreReport | null, worstDay: boolean): void;
} {
  const body = panel.querySelector<HTMLElement>('.flow-body')!;
  foldOnPressOutside(panel);
  // Keyed by day and question, since the answers differ between days.
  const guesses = new Map<string, string>();
  let questions: Question[] = [];
  let day = '';
  let checked = false;

  function render(): void {
    const form = element('form', 'estimate-form') as HTMLFormElement;
    form.noValidate = true;
    // Typing must not reach the board's shortcuts (Delete, Ctrl+Z…).
    form.addEventListener('keydown', (event) => event.stopPropagation());
    const tally = { right: 0, close: 0, wrong: 0, blank: 0 };

    questions.forEach((question, index) => {
      const key = `${day}:${question.id}`;
      const field = element('div', 'estimate-question');
      const inputId = `estimate-${index}`;
      const label = element('label', '', question.prompt);
      label.setAttribute('for', inputId);
      let input: HTMLInputElement | HTMLSelectElement;
      if (question.kind === 'choice') {
        input = document.createElement('select');
        input.append(new Option('Choose…', ''));
        for (const option of question.options) {
          input.append(new Option(option.label, option.value));
        }
      } else {
        input = document.createElement('input');
        input.type = 'text';
        input.inputMode = 'decimal';
        input.autocomplete = 'off';
        input.placeholder = PLACEHOLDER[question.unit] ?? '';
      }
      input.id = inputId;
      input.value = guesses.get(key) ?? '';
      input.addEventListener('input', () => guesses.set(key, input.value));
      field.append(label, input);

      if (checked) {
        const verdict = verdictFor(question, guesses.get(key) ?? '');
        tally[verdict] += 1;
        field.append(
          element(
            'p',
            `estimate-verdict verdict-${verdict}`,
            VERDICT_TEXT[verdict],
          ),
          element('p', 'estimate-answer', `Answer: ${formatAnswer(question)}`),
        );
        const working = element('ol', 'estimate-working');
        working.append(
          ...question.working.map((line) => element('li', '', line)),
        );
        field.append(working);
      }
      form.append(field);
    });

    const actions = element('div', 'estimate-actions');
    const check = element(
      'button',
      'fix-action',
      checked ? 'Check again' : 'Check',
    );
    check.setAttribute('type', 'submit');
    const clear = element('button', 'secondary-button', 'Clear');
    clear.setAttribute('type', 'button');
    clear.addEventListener('click', () => {
      for (const question of questions) guesses.delete(`${day}:${question.id}`);
      checked = false;
      render();
    });
    actions.append(check, clear);
    form.append(actions);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      checked = true;
      render();
    });

    const children = [
      element('p', 'eyebrow', 'Estimate'),
      element('h2', 'drawer-title', 'Work it out'),
      element(
        'p',
        'drawer-lede',
        `Work out each number for the board as it is, then check. Within ${RIGHT_WITHIN * 100}% is right, within ${CLOSE_WITHIN * 100}% close.`,
      ),
    ];
    if (checked) {
      children.push(
        element(
          'p',
          'estimate-tally',
          `${tally.right} right, ${tally.close} close, ${tally.wrong} not quite${tally.blank ? `, ${tally.blank} not answered` : ''}.`,
        ),
      );
    }
    body.replaceChildren(...children, form);
  }

  return {
    update(design, report, worstDay) {
      panel.hidden = design.nodes.length === 0;
      // New numbers to work out: earlier marks no longer apply.
      checked = false;
      if (!report) {
        questions = [];
        body.replaceChildren(
          element('h2', 'drawer-title', 'Work it out'),
          element('p', 'drawer-lede', 'Connect a client to something first.'),
        );
        return;
      }
      day = worstDay ? 'worst' : 'average';
      questions = estimateQuestions(design, report, worstDay);
      render();
    },
  };
}
