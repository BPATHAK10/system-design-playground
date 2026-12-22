import { COMPONENT_KINDS } from '../content/components.ts';
import type { Design } from '../model/design.ts';
import {
  ON_THE_BOARD,
  checkRules,
  ruleProblems,
  type AnswerKey,
  type Rule,
  type RuleResult,
} from '../simulation/answerKey.ts';
import { button, element, keepKeysIn, section } from './dom.ts';
import { readItem, writeItem } from './userStore.ts';

const MARK: Record<RuleResult['verdict'], string> = {
  right: '✓',
  close: '≈',
  wrong: '✕',
  blank: '–',
};

/** Your rules are saved in this browser at once, and synced. */
const loadOwnRules = (id: string) => readItem<Rule[]>(`rules:${id}`) ?? [];
const saveOwnRules = (id: string, rules: Rule[]) =>
  writeItem(`rules:${id}`, rules.length ? rules : null);

function kindSelect(name: string): HTMLSelectElement {
  const select = document.createElement('select');
  select.name = name;
  for (const kind of COMPONENT_KINDS) {
    select.append(new Option(kind.label, kind.id));
  }
  return select;
}

/** A field for a typed answer: a number box, or the options to pick from. */
export function answerField(
  rule: Rule,
  typed: Map<string, string>,
): HTMLElement {
  const field = element('label', 'check-answer');
  field.append(
    element(
      'span',
      '',
      rule.type === 'estimate' || rule.type === 'choice' ? rule.prompt : '',
    ),
  );
  let input: HTMLInputElement | HTMLSelectElement;
  if (rule.type === 'choice') {
    input = document.createElement('select');
    input.append(new Option('Choose…', ''));
    for (const option of rule.options) input.append(new Option(option, option));
  } else {
    input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.placeholder = rule.type === 'estimate' ? rule.unit : '';
  }
  input.value = typed.get(rule.id) ?? '';
  input.addEventListener('input', () => typed.set(rule.id, input.value));
  field.append(input);
  return field;
}

export function resultItem(
  result: RuleResult,
  showMe: (nodeIds: string[]) => void,
): HTMLElement {
  const { rule, verdict, detail, nodeIds } = result;
  const item = element('li', `check-result check-${verdict}`);
  const head = element('p', 'check-says');
  head.append(element('strong', '', `${MARK[verdict]} `), rule.says);
  item.append(head, element('p', 'check-detail', detail));
  if (rule.type === 'estimate' && rule.working?.length) {
    const working = element('ol', 'estimate-working');
    working.append(...rule.working.map((line) => element('li', '', line)));
    item.append(working);
  }
  if (rule.source) {
    const where = rule.source.section || 'the introduction';
    item.append(
      element('p', 'check-source', `From ${where}: “${rule.source.quote}”`),
    );
  }
  if (rule.note)
    item.append(element('p', 'check-source', `Your note: ${rule.note}`));
  if (nodeIds.length > 0 && verdict !== 'right') {
    item.append(button('Show me', 'fix-action', () => showMe(nodeIds)));
  }
  return item;
}

/** The form for writing a rule of your own, in your own words. */
function ruleEditor(onAdd: (rule: Rule) => string[]): HTMLElement {
  const form = element('form', 'check-editor') as HTMLFormElement;
  form.noValidate = true;
  const type = document.createElement('select');
  type.name = 'type';
  for (const [value, label] of [
    ['component', 'Has a component'],
    ['path', 'Traffic goes from one component to another'],
    ['redundant', 'No single point of failure in a component'],
    ['traffic', 'Holds a number of daily users'],
    ['estimate', 'A number to work out'],
    ['choice', 'A choice with one right answer'],
  ]) {
    type.append(new Option(label, value));
  }
  const fields = element('div', 'check-editor-fields');
  const says = Object.assign(document.createElement('input'), {
    name: 'says',
    placeholder: 'What it checks, in your words',
  });
  const note = Object.assign(document.createElement('input'), {
    name: 'note',
    placeholder: 'Where you read it (optional)',
  });
  const problems = element('p', 'check-problems');

  const text = (name: string, placeholder: string, inputMode = 'text') =>
    Object.assign(document.createElement('input'), {
      name,
      placeholder,
      inputMode,
    });
  function showFields(): void {
    const t = type.value;
    const parts: HTMLElement[] =
      t === 'component' || t === 'redundant'
        ? [kindSelect('kind')]
        : t === 'path'
          ? [
              kindSelect('from'),
              element('span', 'check-arrow', '→'),
              kindSelect('to'),
            ]
          : t === 'traffic'
            ? [
                text('users', 'Daily users, e.g. 1000000', 'numeric'),
                dayPicker(),
              ]
            : t === 'estimate'
              ? [
                  text('prompt', 'The question'),
                  text('answer', 'The answer, e.g. 1160', 'decimal'),
                  text('unit', 'Unit, e.g. a second'),
                ]
              : [
                  text('prompt', 'The question'),
                  text('options', 'Options, separated by commas'),
                  text('answer', 'The right option, exactly'),
                ];
    fields.replaceChildren(...parts);
  }
  function dayPicker(): HTMLSelectElement {
    const day = document.createElement('select');
    day.name = 'day';
    day.append(
      new Option('Average day', 'average'),
      new Option('Worst day', 'worst'),
    );
    return day;
  }
  type.addEventListener('change', showFields);
  showFields();

  // Typing must not reach the board's shortcuts.
  keepKeysIn(form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = (name: string) =>
      (
        form.elements.namedItem(name) as HTMLInputElement | null
      )?.value.trim() ?? '';
    const base = {
      id: `own-${Date.now().toString(36)}`,
      says: value('says'),
      ...(value('note') ? { note: value('note') } : {}),
    };
    const t = type.value;
    const rule: Rule =
      t === 'component'
        ? { ...base, type: 'component', kind: value('kind') }
        : t === 'redundant'
          ? { ...base, type: 'redundant', kind: value('kind') }
          : t === 'path'
            ? { ...base, type: 'path', through: [value('from'), value('to')] }
            : t === 'traffic'
              ? {
                  ...base,
                  type: 'traffic',
                  users: Number(value('users').replace(/,/g, '')),
                  day: value('day') as 'average' | 'worst',
                }
              : t === 'estimate'
                ? {
                    ...base,
                    type: 'estimate',
                    prompt: value('prompt'),
                    answer: Number(value('answer').replace(/,/g, '')),
                    unit: value('unit'),
                  }
                : {
                    ...base,
                    type: 'choice',
                    prompt: value('prompt'),
                    options: value('options')
                      .split(',')
                      .map((o) => o.trim())
                      .filter(Boolean),
                    answer: value('answer'),
                  };
    const found = onAdd(rule);
    problems.textContent = found.length
      ? `Not added: ${found.join('; ')}.`
      : '';
    if (found.length === 0) {
      says.value = '';
      note.value = '';
      showFields();
    }
  });
  form.append(
    type,
    fields,
    says,
    note,
    problems,
    Object.assign(element('button', 'secondary-button', 'Add the rule'), {
      type: 'submit',
    }),
  );
  return form;
}

/**
 * Checks the board against answer keys drafted from the sources, and against
 * rules you write yourself. What the keys expect stays hidden until Check,
 * so it doesn't give the answer away.
 */
export function checkSection({
  keys,
  ownerId,
  design,
  showMe,
  onCheck,
}: {
  keys: { source: string; key: AnswerKey }[];
  ownerId: string;
  design: Design;
  showMe: (nodeIds: string[]) => void;
  /** Told what was typed for the first key each time the design is checked. */
  onCheck?: (typed: ReadonlyMap<string, string>) => void;
}): HTMLElement {
  const wrapper = element('div', 'check');
  // What was typed, per answer key: two sources reuse rule ids such as
  // "writes" with different answers.
  const typedBySet = new Map<string, Map<string, string>>();
  const typedFor = (title: string) => {
    if (!typedBySet.has(title)) typedBySet.set(title, new Map());
    return typedBySet.get(title)!;
  };
  let ownRules = loadOwnRules(ownerId);
  let checked = false;

  function render(): void {
    const sets = [
      ...keys.map(({ source, key }) => ({
        title: `Answer key from ${source}`,
        rules: key.rules,
        own: false,
      })),
      ...(ownRules.length
        ? [{ title: 'Your rules', rules: ownRules, own: true }]
        : []),
    ];
    const children: HTMLElement[] = [];
    if (sets.length === 0) {
      children.push(
        element(
          'p',
          'score-note',
          'No answer key here yet: add your own rules below, from what you read.',
        ),
      );
    }
    for (const set of sets) {
      const board = set.rules.filter((r) => ON_THE_BOARD.has(r.type)).length;
      const asked = set.rules.filter((r) => !ON_THE_BOARD.has(r.type));
      const block = element('div', 'check-set');
      block.append(
        element('h4', 'check-title', set.title),
        element(
          'p',
          'score-note',
          `${board} ${board === 1 ? 'check' : 'checks'} on your board, ${asked.length} to answer here.`,
        ),
        ...asked.map((rule) => answerField(rule, typedFor(set.title))),
      );
      if (checked) {
        const results = checkRules(design, set.rules, typedFor(set.title));
        const right = results.filter((r) => r.verdict === 'right').length;
        block.append(
          element(
            'p',
            'estimate-tally',
            `${right} of ${results.length} right.`,
          ),
        );
        const list = element('ul', 'check-results');
        results.forEach((result, i) => {
          const item = resultItem(result, showMe);
          if (set.own) {
            item.append(
              button('Delete', 'secondary-button check-delete', () => {
                ownRules = ownRules.filter((r) => r.id !== set.rules[i].id);
                saveOwnRules(ownerId, ownRules);
                render();
              }),
            );
          }
          list.append(item);
        });
        block.append(list);
      }
      children.push(block);
    }
    if (sets.length > 0) {
      children.push(
        button(
          checked ? 'Check again' : 'Check my design',
          'fix-action check-run',
          () => {
            checked = true;
            render();
            onCheck?.(typedFor(sets[0].title));
          },
        ),
      );
    }
    const editor = document.createElement('details');
    editor.className = 'check-own';
    editor.append(
      element('summary', '', 'Add a rule of your own'),
      ruleEditor((rule) => {
        const problems = ruleProblems(rule);
        if (problems.length === 0) {
          ownRules = [...ownRules, rule];
          saveOwnRules(ownerId, ownRules);
          render();
        }
        return problems;
      }),
    );
    children.push(editor);
    wrapper.replaceChildren(section('Check your design', children));
  }
  render();
  return wrapper;
}
