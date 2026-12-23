/**
 * Exams: starting one on a clean board, hiding the aids, keeping what's
 * typed, grading on submit (or when time runs out), and handing the board
 * back to the question afterwards.
 */
import { gradeAttempt } from '../simulation/exam.ts';
import { readItem, writeItem } from '../ui/userStore.ts';
import { createExamBar, type ExamState } from '../ui/exam.ts';
import { showToast } from './toast.ts';
import {
  boardHash,
  leaveBoard,
  loadBoard,
  presentBoard,
  takeBoard,
  templateSelect,
} from './boards.ts';
import { design, down, scene, session, undoHistory } from './state.ts';
import {
  examBoardKey,
  questionBoardKey,
  type SavedBoard,
} from '../model/myDesigns.ts';
import { toTemplate } from '../model/templates.ts';
import {
  setLibraryOpen,
  setMapOpen,
  setNutshellOpen,
  setReaderOpen,
} from './pages.ts';
import { syncDrawer } from './drawer.ts';
import { keepAsDesign } from './designs.ts';
import { isBoss, openReading, saveAttempt, showAttempts } from './questions.ts';
import { computeScore } from '../simulation/score.ts';
import { bossKey } from '../model/progress.ts';

// Where what's typed in an exam is kept, so a reload keeps it.
const EXAM_TYPED_KEY = 'exam:typed';

/** The exam under way, kept with your data so a reload carries on. */
export const examNow = () => readItem<ExamState>('exam:current');

/**
 * What's typed in an exam, saved with your data as it's typed: a reload
 * mid-exam keeps it, and so does the submit that time running out makes.
 */
/** The answers typed in an exam still under way, as they were left. */
export function restoreExamAnswers(): void {
  session.examTyped = examAnswers(
    examNow() ? (readItem<Record<string, string>>(EXAM_TYPED_KEY) ?? {}) : {},
  );
}

function examAnswers(saved: Record<string, string> = {}): Map<string, string> {
  const answers = new Map(Object.entries(saved));
  const set = answers.set.bind(answers);
  answers.set = (key, value) => {
    set(key, value);
    writeItem(EXAM_TYPED_KEY, Object.fromEntries(answers));
    return answers;
  };
  return answers;
}

const examBar = createExamBar(
  document.querySelector<HTMLElement>('#exam-bar')!,
  {
    submit: () => void submitExam(),
    quit: () => {
      const exam = examNow();
      writeItem('exam:current', null);
      const kept = exam
        ? examBoardToQuestion(exam.readingId, exam.title)
        : null;
      applyExamMode();
      showToast(
        'Exam ended without a grade.' +
          (kept ? ` Your practice board is in My designs as “${kept}”.` : ''),
      );
    },
  },
);

/**
 * Starts an exam on the open question: a clean board (the practice board
 * stays saved with the question) and the aids hidden until it's submitted.
 */
export function startExam(minutes: number): void {
  if (session.currentReading?.type !== 'reading') return;
  const { reading, url } = session.currentReading;
  if (!leaveBoard()) return;
  // Nothing from before comes back with an Undo: the practice board stays
  // saved with the question.
  undoHistory.clear();
  design.clear();
  // Saved empty at once, so a reload never brings back the last attempt.
  writeItem(examBoardKey(reading.id), {
    savedAt: Date.now(),
    board: toTemplate(design),
  } satisfies SavedBoard);
  takeBoard({ type: 'exam', id: reading.id });
  session.currentTemplate = null;
  session.currentSection = null;
  templateSelect.value = '';
  scene.selection = null;
  down.clear();
  history.replaceState(null, '', '#');
  const now = Date.now();
  writeItem('exam:current', {
    readingId: reading.id,
    readingUrl: url,
    title: reading.title,
    startedAt: now,
    endsAt: now + minutes * 60_000,
  } satisfies ExamState);
  writeItem(EXAM_TYPED_KEY, null);
  session.examTyped = examAnswers();
  session.lastResult = null;
  applyExamMode();
}

/** Hides the aids during an exam, and brings them back after. */
function applyExamMode(): void {
  const exam = examNow();
  document.body.classList.toggle('exam-on', !!exam);
  if (exam) {
    examBar.show(exam);
    setLibraryOpen(false);
    setMapOpen(false);
    setNutshellOpen(false);
    setReaderOpen(false);
  } else {
    examBar.hide();
  }
  session.lessonOpen = true;
  session.drawerShowing = '';
  syncDrawer();
}

/**
 * After an exam, its board stays on screen and becomes the question's own
 * board, where the next edits save. A practice board with work on it is
 * kept as a design first; says its name, if so.
 */
function examBoardToQuestion(readingId: string, title: string): string | null {
  if (session.owner.type !== 'exam') return null;
  const practice = readItem<SavedBoard>(questionBoardKey(readingId));
  const kept =
    practice && practice.board.nodes.length > 0
      ? keepAsDesign(`${title}: practice board`, practice.board)
      : null;
  writeItem(questionBoardKey(readingId), {
    savedAt: Date.now(),
    board: toTemplate(design),
  } satisfies SavedBoard);
  takeBoard({ type: 'question', id: readingId });
  history.replaceState(null, '', boardHash());
  return kept;
}

// One submit at a time: the timer and the button can both ask.
let submitting = false;

/**
 * Grades the exam on the board as it is and what was typed. A pass clears
 * the boss, opening the next world; either way the answer unlocks.
 */
async function submitExam(): Promise<void> {
  if (submitting || !examNow()) return;
  submitting = true;
  try {
    await gradeExam();
  } finally {
    submitting = false;
  }
}

async function gradeExam(): Promise<void> {
  const exam = examNow();
  if (!exam) return;
  if (
    session.currentReading?.type !== 'reading' ||
    session.currentReading.reading.id !== exam.readingId
  ) {
    await openReading({ url: exam.readingUrl, title: exam.title });
  }
  // Submitted or ended elsewhere meanwhile.
  if (!examNow()) return;
  if (
    session.currentReading?.type !== 'reading' ||
    session.currentReading.reading.id !== exam.readingId ||
    !session.currentReading.key
  ) {
    // The question couldn't be loaded to grade it: the exam ends anyway,
    // rather than leave the board locked, and the work is kept.
    writeItem('exam:current', null);
    examBoardToQuestion(exam.readingId, exam.title);
    applyExamMode();
    showToast(
      "Couldn't load the question to grade this exam, so it ended without a grade. Your board is kept.",
      { error: true },
    );
    return;
  }
  const { reading, key } = session.currentReading;
  const report = computeScore(design);
  writeItem('exam:current', null);
  const keptPractice = examBoardToQuestion(reading.id, reading.title);
  const practiceNote = keptPractice
    ? ` Your practice board is in My designs as “${keptPractice}”.`
    : '';
  if (!report) {
    applyExamMode();
    showToast(
      'Nothing on the board answers yet, so there was nothing to grade.' +
        practiceNote,
      {
        error: true,
      },
    );
    return;
  }
  const { attempt, results } = gradeAttempt({
    design,
    report,
    key,
    typed: session.examTyped,
    mode: 'exam',
    startedAt: exam.startedAt,
    finishedAt: Date.now(),
  });
  saveAttempt(attempt);
  const clearedBoss = attempt.passed && isBoss(reading.id);
  if (clearedBoss) writeItem(bossKey(reading.id), attempt.finishedAt);
  // The answer unlocks, whatever the result.
  writeItem(`revealed:${reading.id}`, reading.sections.length);
  session.lastResult = { readingId: reading.id, attempt, results, clearedBoss };
  showAttempts();
  applyExamMode();
  showToast(
    (clearedBoss
      ? 'Boss cleared: the next world is open.'
      : attempt.passed
        ? 'Passed.'
        : 'Not yet: the report shows what to work on.') + practiceNote,
  );
}

/** An exam left running (a reload, another device) carries on. */
export async function resumeExam(): Promise<void> {
  const exam = examNow();
  // Submitted or ended on another device: this board is the question's now.
  if (!exam && session.owner.type === 'exam') {
    const kept = examBoardToQuestion(session.owner.id, 'Exam');
    if (kept) showToast(`Your practice board is in My designs as “${kept}”.`);
  }
  if (
    exam &&
    (session.currentReading?.type !== 'reading' ||
      session.currentReading.reading.id !== exam.readingId)
  ) {
    await openReading({ url: exam.readingUrl, title: exam.title });
  }
  // The exam's board, as it was when the page was left.
  if (
    exam &&
    !(session.owner.type === 'exam' && session.owner.id === exam.readingId)
  ) {
    leaveBoard();
    const saved = readItem<SavedBoard>(examBoardKey(exam.readingId));
    if (saved) loadBoard(saved.board);
    else design.clear();
    takeBoard({ type: 'exam', id: exam.readingId });
    presentBoard('#');
  }
  applyExamMode();
}
