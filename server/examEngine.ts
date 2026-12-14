import crypto from 'node:crypto';

export type QuestionType =
  | 'single_mcq'
  | 'multi_mcq'
  | 'true_false'
  | 'numerical'
  | 'assertion_reason'
  | 'match'
  | 'passage';

export interface ScorableQuestion {
  id: number;
  question_type: QuestionType;
  correct_answer: string;
  marks: number;
  negative_marks: number;
  subject_id: number;
  subject_name_en: string;
  subject_name_hi: string;
  section_id: number | null;
  section_name_en: string;
}

export interface SubmittedAnswer {
  question_id: number;
  selected_answer: string | null;
  time_spent_seconds: number;
}

export interface SubjectBreakdown {
  subject_id: number;
  subject_name_en: string;
  subject_name_hi: string;
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  unattempted: number;
  score: number;
  max_marks: number;
  accuracy: number;
  time_spent_seconds: number;
}

export interface SectionBreakdown {
  section_id: number | null;
  section_name_en: string;
  total: number;
  attempted: number;
  correct: number;
  incorrect: number;
  score: number;
  max_marks: number;
  accuracy: number;
}

export interface QuestionEvaluation {
  question_id: number;
  status: 'correct' | 'incorrect' | 'unattempted';
  marks_awarded: number;
  selected_answer: string | null;
  correct_answer: string;
}

export interface AttemptEvaluationResult {
  total_questions: number;
  attempted_questions: number;
  correct_answers: number;
  incorrect_answers: number;
  unattempted_questions: number;
  positive_marks: number;
  negative_marks: number;
  final_score: number;
  max_marks: number;
  accuracy: number;
  passed: boolean;
  subject_breakdown: SubjectBreakdown[];
  section_breakdown: SectionBreakdown[];
  strong_subjects: string[];
  weak_subjects: string[];
  question_results: QuestionEvaluation[];
}

export function normalizeAnswerString(type: QuestionType, raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';

  if (type === 'multi_mcq') {
    const tokens = trimmed
      .toUpperCase()
      .split(/[,;\s]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    return Array.from(new Set(tokens)).sort().join(',');
  }

  if (type === 'numerical') {
    const num = Number(trimmed);
    if (!Number.isNaN(num)) {
      return String(Number(num.toFixed(4)));
    }
    return trimmed;
  }

  if (type === 'true_false') {
    const lower = trimmed.toLowerCase();
    if (lower === 't' || lower === 'true' || lower === 'a') return 'TRUE';
    if (lower === 'f' || lower === 'false' || lower === 'b') return 'FALSE';
    return trimmed.toUpperCase();
  }

  return trimmed.toUpperCase();
}

export function isAnswerCorrect(type: QuestionType, selected: string | null | undefined, correct: string): boolean {
  const normSel = normalizeAnswerString(type, selected);
  const normCor = normalizeAnswerString(type, correct);
  if (!normSel || !normCor) return false;
  if (type === 'numerical') {
    const a = Number(normSel);
    const b = Number(normCor);
    if (!Number.isNaN(a) && !Number.isNaN(b)) {
      return Math.abs(a - b) <= 0.001;
    }
  }
  return normSel === normCor;
}

export function evaluateAttempt(params: {
  questions: ScorableQuestion[];
  answers: SubmittedAnswer[];
  passingMarks: number;
  negativeMarkingEnabled?: boolean;
}): AttemptEvaluationResult {
  const { questions, answers, passingMarks, negativeMarkingEnabled = true } = params;
  const answerMap = new Map<number, SubmittedAnswer>();
  for (const a of answers) {
    answerMap.set(a.question_id, a);
  }

  let attempted = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unattemptedCount = 0;
  let positiveMarks = 0;
  let negativeMarks = 0;
  let maxMarks = 0;

  const subjMap = new Map<number, SubjectBreakdown>();
  const secMap = new Map<string, SectionBreakdown>();
  const questionResults: QuestionEvaluation[] = [];

  for (const q of questions) {
    maxMarks += q.marks;
    const ans = answerMap.get(q.id);
    const rawSel = ans?.selected_answer ? String(ans.selected_answer).trim() : '';
    const timeSpent = Math.max(0, Number(ans?.time_spent_seconds || 0));

    let subj = subjMap.get(q.subject_id);
    if (!subj) {
      subj = {
        subject_id: q.subject_id,
        subject_name_en: q.subject_name_en,
        subject_name_hi: q.subject_name_hi,
        total: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        unattempted: 0,
        score: 0,
        max_marks: 0,
        accuracy: 0,
        time_spent_seconds: 0,
      };
      subjMap.set(q.subject_id, subj);
    }
    subj.total += 1;
    subj.max_marks += q.marks;
    subj.time_spent_seconds += timeSpent;

    const secKey = `${q.section_id ?? 'default'}:${q.section_name_en}`;
    let sec = secMap.get(secKey);
    if (!sec) {
      sec = {
        section_id: q.section_id,
        section_name_en: q.section_name_en || 'General',
        total: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        score: 0,
        max_marks: 0,
        accuracy: 0,
      };
      secMap.set(secKey, sec);
    }
    sec.total += 1;
    sec.max_marks += q.marks;

    if (!rawSel) {
      unattemptedCount += 1;
      subj.unattempted += 1;
      questionResults.push({
        question_id: q.id,
        status: 'unattempted',
        marks_awarded: 0,
        selected_answer: null,
        correct_answer: q.correct_answer,
      });
      continue;
    }

    attempted += 1;
    subj.attempted += 1;
    sec.attempted += 1;

    if (isAnswerCorrect(q.question_type, rawSel, q.correct_answer)) {
      correctCount += 1;
      subj.correct += 1;
      sec.correct += 1;
      positiveMarks += q.marks;
      subj.score += q.marks;
      sec.score += q.marks;
      questionResults.push({
        question_id: q.id,
        status: 'correct',
        marks_awarded: q.marks,
        selected_answer: rawSel,
        correct_answer: q.correct_answer,
      });
    } else {
      incorrectCount += 1;
      subj.incorrect += 1;
      sec.incorrect += 1;
      const penalty = negativeMarkingEnabled ? Math.max(0, q.negative_marks) : 0;
      negativeMarks += penalty;
      subj.score -= penalty;
      sec.score -= penalty;
      questionResults.push({
        question_id: q.id,
        status: 'incorrect',
        marks_awarded: -penalty,
        selected_answer: rawSel,
        correct_answer: q.correct_answer,
      });
    }
  }

  const subjectBreakdown = Array.from(subjMap.values()).map((s) => ({
    ...s,
    score: Number(s.score.toFixed(2)),
    accuracy: s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0,
  }));

  const sectionBreakdown = Array.from(secMap.values()).map((s) => ({
    ...s,
    score: Number(s.score.toFixed(2)),
    accuracy: s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0,
  }));

  const finalScore = Number((positiveMarks - negativeMarks).toFixed(2));
  const accuracy = attempted > 0 ? Number(((correctCount / attempted) * 100).toFixed(1)) : 0;

  const strongSubjects = subjectBreakdown
    .filter((s) => s.attempted > 0 && s.accuracy >= 70)
    .map((s) => s.subject_name_en);
  const weakSubjects = subjectBreakdown
    .filter((s) => s.attempted === 0 || s.accuracy < 60)
    .map((s) => s.subject_name_en);

  return {
    total_questions: questions.length,
    attempted_questions: attempted,
    correct_answers: correctCount,
    incorrect_answers: incorrectCount,
    unattempted_questions: unattemptedCount,
    positive_marks: Number(positiveMarks.toFixed(2)),
    negative_marks: Number(negativeMarks.toFixed(2)),
    final_score: finalScore,
    max_marks: Number(maxMarks.toFixed(2)),
    accuracy,
    passed: finalScore >= passingMarks,
    subject_breakdown: subjectBreakdown,
    section_breakdown: sectionBreakdown,
    strong_subjects: strongSubjects,
    weak_subjects: weakSubjects,
    question_results: questionResults,
  };
}

export interface LeaderboardInputRow {
  attempt_id: number;
  user_id: number;
  final_score: number;
  accuracy: number;
  time_taken_seconds: number;
  submitted_at: string;
}

export interface RankedLeaderboardRow extends LeaderboardInputRow {
  rank_position: number;
  percentile: number;
}

export function computeLeaderboard(rows: LeaderboardInputRow[]): RankedLeaderboardRow[] {
  if (rows.length === 0) return [];
  // Deterministic tie-breaking: higher score -> higher accuracy -> faster time -> earlier submission
  const sorted = [...rows].sort((a, b) => {
    if (b.final_score !== a.final_score) return b.final_score - a.final_score;
    if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
    if (a.time_taken_seconds !== b.time_taken_seconds) return a.time_taken_seconds - b.time_taken_seconds;
    return a.submitted_at.localeCompare(b.submitted_at);
  });

  const total = sorted.length;
  return sorted.map((row, idx) => {
    const rank = idx + 1;
    // Standard competitive exam percentile: % of participants scored <= current (or rank-based for 1 participant = 100)
    const belowOrEqual = total === 1 ? 1 : total - idx;
    const percentile = Number(((belowOrEqual / total) * 100).toFixed(2));
    return {
      ...row,
      rank_position: rank,
      percentile,
    };
  });
}

export function isAttemptExpired(serverDeadlineIso: string, nowMs = Date.now()): boolean {
  const deadlineMs = new Date(serverDeadlineIso).getTime();
  if (Number.isNaN(deadlineMs)) return true;
  return nowMs >= deadlineMs;
}

export function computeRemainingSeconds(serverDeadlineIso: string, nowMs = Date.now()): number {
  const deadlineMs = new Date(serverDeadlineIso).getTime();
  if (Number.isNaN(deadlineMs)) return 0;
  return Math.max(0, Math.floor((deadlineMs - nowMs) / 1000));
}

export function computeQuestionContentHash(questionEn: string, subjectId: number): string {
  const normalized = `${subjectId}::${String(questionEn || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()}`;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

// ----------------------------------------------------------------------------
// RFC-4180 CSV Parser & Bulk Question Validator
// ----------------------------------------------------------------------------
export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export interface ParsedCsvQuestion {
  rowNumber: number;
  question_en: string;
  question_hi: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: string;
  explanation_en: string;
  explanation_hi: string;
  subject: string;
  topic: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  question_type: QuestionType;
  marks: number;
  negative_marks: number;
  language: string;
  tags: string;
}

export interface CsvImportValidationResult {
  headers: string[];
  validRows: ParsedCsvQuestion[];
  errors: Array<{ rowNumber: number; field: string; message: string }>;
  duplicateRowNumbers: number[];
}

const VALID_TYPES: QuestionType[] = [
  'single_mcq',
  'multi_mcq',
  'true_false',
  'numerical',
  'assertion_reason',
  'match',
  'passage',
];

export function validateQuestionCsv(
  csvText: string,
  existingHashes: Set<string>,
  resolveSubjectId: (subjectName: string) => number | null
): CsvImportValidationResult {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    return {
      headers: [],
      validRows: [],
      errors: [{ rowNumber: 1, field: 'file', message: 'CSV must include a header row and at least one question row.' }],
      duplicateRowNumbers: [],
    };
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  const idxOf = (names: string[]) => {
    for (const n of names) {
      const i = headers.indexOf(n);
      if (i !== -1) return i;
    }
    return -1;
  };

  const validRows: ParsedCsvQuestion[] = [];
  const errors: Array<{ rowNumber: number; field: string; message: string }> = [];
  const duplicateRowNumbers: number[] = [];
  const seenInBatch = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const rowNumber = i + 1;
    const cols = parseCsvLine(lines[i]);
    const get = (names: string[]) => {
      const idx = idxOf(names);
      return idx >= 0 && idx < cols.length ? cols[idx].trim() : '';
    };

    const questionEn = get(['question_en', 'question']);
    const questionHi = get(['question_hi']) || questionEn;
    const optionA = get(['option_a']);
    const optionB = get(['option_b']);
    const optionC = get(['option_c']);
    const optionD = get(['option_d']);
    const correctAnswer = get(['correct_answer']).toUpperCase();
    const explanationEn = get(['explanation_en', 'explanation']);
    const explanationHi = get(['explanation_hi']) || explanationEn;
    const subject = get(['subject']);
    const topic = get(['topic']);
    const rawDiff = get(['difficulty']) || 'Medium';
    const difficulty: 'Easy' | 'Medium' | 'Hard' =
      rawDiff === 'Easy' || rawDiff === 'Hard' ? rawDiff : 'Medium';
    const rawType = (get(['question_type']) || 'single_mcq').toLowerCase() as QuestionType;
    const questionType: QuestionType = VALID_TYPES.includes(rawType) ? rawType : 'single_mcq';
    const marks = Number(get(['marks']) || 2);
    const negativeMarks = Number(get(['negative_marks']) || 0.5);
    const language = get(['language']) || 'bilingual';
    const tags = get(['tags']);

    if (questionEn.length < 8) {
      errors.push({ rowNumber, field: 'question_en', message: 'Question text must be at least 8 characters.' });
      continue;
    }
    if (!correctAnswer) {
      errors.push({ rowNumber, field: 'correct_answer', message: 'Correct answer is required.' });
      continue;
    }
    if (
      (questionType === 'single_mcq' || questionType === 'multi_mcq' || questionType === 'assertion_reason') &&
      (!optionA || !optionB)
    ) {
      errors.push({ rowNumber, field: 'options', message: 'MCQ questions require at least option_a and option_b.' });
      continue;
    }
    if (Number.isNaN(marks) || marks <= 0 || Number.isNaN(negativeMarks) || negativeMarks < 0) {
      errors.push({ rowNumber, field: 'marks', message: 'Marks must be > 0 and negative_marks must be >= 0.' });
      continue;
    }

    const subjId = resolveSubjectId(subject);
    if (!subjId) {
      errors.push({
        rowNumber,
        field: 'subject',
        message: `Unknown subject "${subject || '(empty)'}". Match an existing subject name.`,
      });
      continue;
    }

    const hash = computeQuestionContentHash(questionEn, subjId);
    if (existingHashes.has(hash) || seenInBatch.has(hash)) {
      duplicateRowNumbers.push(rowNumber);
      errors.push({ rowNumber, field: 'question_en', message: 'Duplicate question detected (already in bank or CSV).' });
      continue;
    }
    seenInBatch.add(hash);

    validRows.push({
      rowNumber,
      question_en: questionEn,
      question_hi: questionHi,
      option_a: optionA,
      option_b: optionB,
      option_c: optionC,
      option_d: optionD,
      correct_answer: normalizeAnswerString(questionType, correctAnswer),
      explanation_en: explanationEn,
      explanation_hi: explanationHi,
      subject,
      topic,
      difficulty,
      question_type: questionType,
      marks,
      negative_marks: negativeMarks,
      language,
      tags,
    });
  }

  return { headers, validRows, errors, duplicateRowNumbers };
}
