import { db, safeJsonParse } from './db.ts';

export type QuestionType =
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'long_text'
  | 'fill_blank'
  | 'multiple_select'
  | 'ordering'
  | 'image_question'
  | 'code_question'
  | 'custom';

export interface DbQuestionRow {
  id: number;
  exam_id: number;
  order_index: number;
  question_type: QuestionType;
  prompt: string;
  points: number;
  explanation: string;
  image_url: string | null;
  code_snippet: string | null;
  code_language: string | null;
  accepted_answers_json: string | null;
  keywords_json: string | null;
  blanks_json: string | null;
  ordering_items_json: string | null;
  correct_order_json: string | null;
  config_json: string | null;
}

export interface DbOptionRow {
  id: number;
  question_id: number;
  order_index: number;
  option_text: string;
  is_correct: number;
}

export interface GradeResult {
  is_correct: number | null; // 1 correct, 0 wrong, null unanswered
  awarded_points: number;
  max_points: number;
  answered: boolean;
}

export function normalizeTextForCompare(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic tashkeel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0621-\u064Aa-z0-9\s.+*/^=()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAnswerEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) {
    return value.length === 0 || value.every((item) => String(item ?? '').trim().length === 0);
  }
  if (typeof value === 'object') {
    const vals = Object.values(value as Record<string, unknown>);
    return vals.length === 0 || vals.every((item) => isAnswerEmpty(item));
  }
  return false;
}

export function gradeQuestion(
  question: DbQuestionRow,
  options: DbOptionRow[],
  rawAnswer: unknown
): GradeResult {
  const maxPoints = Number(question.points) || 0;
  if (isAnswerEmpty(rawAnswer)) {
    return { is_correct: null, awarded_points: 0, max_points: maxPoints, answered: false };
  }

  const qType = question.question_type;
  const config = safeJsonParse<Record<string, unknown>>(question.config_json, {});

  // MCQ, True/False, and option-based Image/Code/Custom questions
  if (
    qType === 'mcq' ||
    qType === 'true_false' ||
    ((qType === 'image_question' || qType === 'code_question' || qType === 'custom') &&
      options.length > 0 &&
      config.input_mode !== 'text')
  ) {
    const selectedId = Number(rawAnswer);
    const correctOpt = options.find((o) => o.is_correct === 1);
    const isRight = Boolean(correctOpt && Number(correctOpt.id) === selectedId);
    return {
      is_correct: isRight ? 1 : 0,
      awarded_points: isRight ? maxPoints : 0,
      max_points: maxPoints,
      answered: true,
    };
  }

  // Multiple Select
  if (qType === 'multiple_select') {
    const selectedIds = Array.isArray(rawAnswer)
      ? Array.from(new Set(rawAnswer.map((v) => Number(v)).filter((v) => Number.isFinite(v))))
      : [];
    const correctIds = options.filter((o) => o.is_correct === 1).map((o) => o.id);
    if (correctIds.length === 0) {
      return { is_correct: 0, awarded_points: 0, max_points: maxPoints, answered: true };
    }
    const correctSet = new Set(correctIds);
    const selectedSet = new Set(selectedIds);
    const exactMatch =
      selectedSet.size === correctSet.size &&
      Array.from(selectedSet).every((id) => correctSet.has(id));

    if (exactMatch) {
      return { is_correct: 1, awarded_points: maxPoints, max_points: maxPoints, answered: true };
    }

    if (config.partial_credit !== false) {
      let hits = 0;
      let wrongs = 0;
      for (const id of selectedSet) {
        if (correctSet.has(id)) hits++;
        else wrongs++;
      }
      const ratio = Math.max(0, (hits - wrongs) / correctSet.size);
      const awarded = Math.round(ratio * maxPoints * 100) / 100;
      return {
        is_correct: awarded >= maxPoints ? 1 : 0,
        awarded_points: awarded,
        max_points: maxPoints,
        answered: true,
      };
    }

    return { is_correct: 0, awarded_points: 0, max_points: maxPoints, answered: true };
  }

  // Ordering
  if (qType === 'ordering') {
    const submittedOrder = Array.isArray(rawAnswer) ? rawAnswer.map((v) => String(v)) : [];
    const correctOrder = safeJsonParse<string[]>(question.correct_order_json, []);
    if (correctOrder.length === 0) {
      return { is_correct: 0, awarded_points: 0, max_points: maxPoints, answered: true };
    }
    let matchedPositions = 0;
    for (let i = 0; i < correctOrder.length; i++) {
      if (submittedOrder[i] === correctOrder[i]) {
        matchedPositions++;
      }
    }
    const exact =
      submittedOrder.length === correctOrder.length && matchedPositions === correctOrder.length;
    if (exact) {
      return { is_correct: 1, awarded_points: maxPoints, max_points: maxPoints, answered: true };
    }
    const ratio = config.partial_credit === false ? 0 : matchedPositions / correctOrder.length;
    const awarded = Math.round(ratio * maxPoints * 100) / 100;
    return {
      is_correct: 0,
      awarded_points: awarded,
      max_points: maxPoints,
      answered: true,
    };
  }

  // Fill in the Blank (single or multiple blanks with partial credit)
  if (qType === 'fill_blank') {
    const blanks = safeJsonParse<Array<{ label?: string; accepted: string[] }>>(
      question.blanks_json,
      []
    );
    const submitted = Array.isArray(rawAnswer)
      ? rawAnswer.map((v) => String(v ?? ''))
      : [String(rawAnswer ?? '')];

    if (blanks.length === 0) {
      const accepted = safeJsonParse<string[]>(question.accepted_answers_json, []);
      const normSub = normalizeTextForCompare(submitted[0] || '');
      const isRight = accepted.some((a) => normalizeTextForCompare(a) === normSub);
      return {
        is_correct: isRight ? 1 : 0,
        awarded_points: isRight ? maxPoints : 0,
        max_points: maxPoints,
        answered: true,
      };
    }

    let matched = 0;
    for (let i = 0; i < blanks.length; i++) {
      const normSub = normalizeTextForCompare(submitted[i] || '');
      if (!normSub) continue;
      const acceptedList = blanks[i].accepted || [];
      if (acceptedList.some((a) => normalizeTextForCompare(a) === normSub)) {
        matched++;
      }
    }
    const allCorrect = matched === blanks.length;
    const awarded = Math.round((matched / blanks.length) * maxPoints * 100) / 100;
    return {
      is_correct: allCorrect ? 1 : 0,
      awarded_points: awarded,
      max_points: maxPoints,
      answered: true,
    };
  }

  // Short Answer (and text-mode Image / Code questions)
  if (
    qType === 'short_answer' ||
    qType === 'image_question' ||
    qType === 'code_question'
  ) {
    const accepted = safeJsonParse<string[]>(question.accepted_answers_json, []);
    const subStr = normalizeTextForCompare(String(rawAnswer));
    const isRight = accepted.some((ans) => normalizeTextForCompare(ans) === subStr);
    return {
      is_correct: isRight ? 1 : 0,
      awarded_points: isRight ? maxPoints : 0,
      max_points: maxPoints,
      answered: true,
    };
  }

  // Long Text & Custom (Keyword rubric provisional scoring + manual admin override)
  const keywords = safeJsonParse<string[]>(question.keywords_json, []);
  if (keywords.length === 0) {
    return {
      is_correct: 0,
      awarded_points: 0,
      max_points: maxPoints,
      answered: true,
    };
  }
  const normalized = normalizeTextForCompare(String(rawAnswer));
  let hitCount = 0;
  for (const kw of keywords) {
    const normKw = normalizeTextForCompare(kw);
    if (normKw && normalized.includes(normKw)) {
      hitCount++;
    }
  }
  const ratio = Math.min(1, hitCount / keywords.length);
  const awarded = Math.round(ratio * maxPoints * 100) / 100;
  const consideredCorrect = ratio >= 0.7 ? 1 : 0;
  return {
    is_correct: consideredCorrect,
    awarded_points: awarded,
    max_points: maxPoints,
    answered: true,
  };
}

export function recalculateAttemptTotals(attemptId: number): {
  total_points: number;
  earned_points: number;
  percentage: number;
  passed: number;
  correct_count: number;
  wrong_count: number;
  unanswered_count: number;
} {
  const attempt = db
    .prepare(
      `SELECT a.id, a.exam_id, e.pass_percentage, e.pass_mode
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       WHERE a.id = ?`
    )
    .get(attemptId) as
    | { id: number; exam_id: number; pass_percentage: number; pass_mode: string }
    | undefined;

  if (!attempt) {
    throw new Error('Attempt not found');
  }

  const questions = db
    .prepare('SELECT id, points FROM questions WHERE exam_id = ?')
    .all(attempt.exam_id) as Array<{ id: number; points: number }>;

  const answers = db
    .prepare('SELECT question_id, is_correct, awarded_points, answer_json FROM answers WHERE attempt_id = ?')
    .all(attemptId) as Array<{
    question_id: number;
    is_correct: number | null;
    awarded_points: number;
    answer_json: string | null;
  }>;

  const ansMap = new Map(answers.map((a) => [a.question_id, a]));

  let totalPoints = 0;
  let earnedPoints = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;

  for (const q of questions) {
    totalPoints += Number(q.points) || 0;
    const ans = ansMap.get(q.id);
    if (!ans || ans.is_correct === null || isAnswerEmpty(safeJsonParse(ans.answer_json, null))) {
      unansweredCount++;
      continue;
    }
    earnedPoints += Number(ans.awarded_points) || 0;
    if (ans.is_correct === 1) {
      correctCount++;
    } else {
      wrongCount++;
    }
  }

  totalPoints = Math.round(totalPoints * 100) / 100;
  earnedPoints = Math.round(earnedPoints * 100) / 100;
  const percentage =
    totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 1000) / 10 : 0;
  const threshold = attempt.pass_mode === 'auto' ? 50 : Number(attempt.pass_percentage) || 50;
  const passed = percentage >= threshold ? 1 : 0;

  db.prepare(
    `UPDATE attempts
     SET total_points = ?, earned_points = ?, percentage = ?, passed = ?,
         correct_count = ?, wrong_count = ?, unanswered_count = ?
     WHERE id = ?`
  ).run(
    totalPoints,
    earnedPoints,
    percentage,
    passed,
    correctCount,
    wrongCount,
    unansweredCount,
    attemptId
  );

  return {
    total_points: totalPoints,
    earned_points: earnedPoints,
    percentage,
    passed,
    correct_count: correctCount,
    wrong_count: wrongCount,
    unanswered_count: unansweredCount,
  };
}
