import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeLeaderboard,
  computeQuestionContentHash,
  computeRemainingSeconds,
  evaluateAttempt,
  isAnswerCorrect,
  isAttemptExpired,
  parseCsvLine,
  validateQuestionCsv,
  type ScorableQuestion,
} from './examEngine.ts';

test('isAnswerCorrect evaluates all 7 competitive exam question types accurately', () => {
  assert.equal(isAnswerCorrect('single_mcq', 'B', 'b'), true);
  assert.equal(isAnswerCorrect('single_mcq', 'B', 'A'), false);
  assert.equal(isAnswerCorrect('multi_mcq', 'A,C', 'c, a'), true);
  assert.equal(isAnswerCorrect('multi_mcq', 'A,C', 'A'), false);
  assert.equal(isAnswerCorrect('true_false', 'TRUE', 'true'), true);
  assert.equal(isAnswerCorrect('numerical', '42.5', '42.5004'), true);
  assert.equal(isAnswerCorrect('numerical', '42.5', '42.6'), false);
  assert.equal(isAnswerCorrect('assertion_reason', 'A', 'A'), true);
  assert.equal(isAnswerCorrect('match', 'C', 'C'), true);
  assert.equal(isAnswerCorrect('passage', 'D', 'D'), true);
  assert.equal(isAnswerCorrect('single_mcq', null, 'A'), false);
});

test('evaluateAttempt computes positive marks, negative marks, accuracy, subject breakdown, and pass/fail', () => {
  const questions: ScorableQuestion[] = [
    {
      id: 1,
      question_type: 'single_mcq',
      correct_answer: 'B',
      marks: 2,
      negative_marks: 0.5,
      subject_id: 10,
      subject_name_en: 'Quantitative Aptitude',
      subject_name_hi: 'गणित',
      section_id: 1,
      section_name_en: 'Section A',
    },
    {
      id: 2,
      question_type: 'numerical',
      correct_answer: '24',
      marks: 2,
      negative_marks: 0.5,
      subject_id: 10,
      subject_name_en: 'Quantitative Aptitude',
      subject_name_hi: 'गणित',
      section_id: 1,
      section_name_en: 'Section A',
    },
    {
      id: 3,
      question_type: 'multi_mcq',
      correct_answer: 'A,C',
      marks: 2,
      negative_marks: 0.5,
      subject_id: 20,
      subject_name_en: 'General Awareness',
      subject_name_hi: 'सामान्य जागरूकता',
      section_id: 2,
      section_name_en: 'Section B',
    },
    {
      id: 4,
      question_type: 'true_false',
      correct_answer: 'TRUE',
      marks: 2,
      negative_marks: 0.5,
      subject_id: 20,
      subject_name_en: 'General Awareness',
      subject_name_hi: 'सामान्य जागरूकता',
      section_id: 2,
      section_name_en: 'Section B',
    },
  ];

  const evalResult = evaluateAttempt({
    questions,
    answers: [
      { question_id: 1, selected_answer: 'B', time_spent_seconds: 30 }, // +2
      { question_id: 2, selected_answer: '25', time_spent_seconds: 40 }, // -0.5
      { question_id: 3, selected_answer: 'C,A', time_spent_seconds: 25 }, // +2
      // Q4 unattempted (0)
    ],
    passingMarks: 3,
    negativeMarkingEnabled: true,
  });

  assert.equal(evalResult.total_questions, 4);
  assert.equal(evalResult.attempted_questions, 3);
  assert.equal(evalResult.correct_answers, 2);
  assert.equal(evalResult.incorrect_answers, 1);
  assert.equal(evalResult.unattempted_questions, 1);
  assert.equal(evalResult.positive_marks, 4);
  assert.equal(evalResult.negative_marks, 0.5);
  assert.equal(evalResult.final_score, 3.5);
  assert.equal(evalResult.max_marks, 8);
  assert.equal(evalResult.passed, true);
  assert.equal(evalResult.accuracy, 66.7);
  assert.equal(evalResult.subject_breakdown.length, 2);
  assert.deepEqual(evalResult.strong_subjects, ['General Awareness']);
  assert.deepEqual(evalResult.weak_subjects, ['Quantitative Aptitude']);
});

test('computeLeaderboard enforces tie-breaking rules and percentile calculation', () => {
  const ranked = computeLeaderboard([
    { attempt_id: 101, user_id: 1, final_score: 10, accuracy: 80, time_taken_seconds: 300, submitted_at: '2026-12-01T10:00:00Z' },
    { attempt_id: 102, user_id: 2, final_score: 10, accuracy: 90, time_taken_seconds: 350, submitted_at: '2026-12-01T10:05:00Z' },
    { attempt_id: 103, user_id: 3, final_score: 10, accuracy: 90, time_taken_seconds: 220, submitted_at: '2026-12-01T10:06:00Z' },
    { attempt_id: 104, user_id: 4, final_score: 6, accuracy: 60, time_taken_seconds: 180, submitted_at: '2026-12-01T10:07:00Z' },
  ]);

  // Same score (10), higher accuracy (90) wins, then lower time (220s vs 350s) wins
  assert.deepEqual(
    ranked.map((r) => ({ user: r.user_id, rank: r.rank_position })),
    [
      { user: 3, rank: 1 },
      { user: 2, rank: 2 },
      { user: 1, rank: 3 },
      { user: 4, rank: 4 },
    ]
  );
  assert.equal(ranked[0].percentile, 100);
  assert.equal(ranked[3].percentile, 25);
});

test('server timer helpers accurately detect deadline expiration', () => {
  const now = Date.now();
  const past = new Date(now - 5000).toISOString();
  const future = new Date(now + 120_000).toISOString();

  assert.equal(isAttemptExpired(past, now), true);
  assert.equal(computeRemainingSeconds(past, now), 0);
  assert.equal(isAttemptExpired(future, now), false);
  assert.equal(computeRemainingSeconds(future, now), 120);
});

test('CSV bulk validation parses quoted commas, flags row-numbered errors, and detects duplicates', () => {
  assert.deepEqual(parseCsvLine('"Hello, World","B","2"'), ['Hello, World', 'B', '2']);

  const existingHash = computeQuestionContentHash('What is the capital of Jharkhand?', 1);
  const csv = [
    'question_en,question_hi,option_a,option_b,option_c,option_d,correct_answer,explanation_en,subject,difficulty,question_type,marks,negative_marks',
    '"What is 20% of 500?","500 का 20% क्या है?","80","100","120","140","B","20/100*500=100","Quantitative Aptitude","Easy","single_mcq","2","0.5"',
    '"What is the capital of Jharkhand?","झारखंड की राजधानी?","Ranchi","Patna","Gaya","Bokaro","A","Ranchi","Quantitative Aptitude","Easy","single_mcq","2","0.5"',
    '"Which river flows through Ranchi plateau?","रांची पठार से कौन सी नदी बहती है?","Subarnarekha","Ganga","Yamuna","Kaveri","A","Subarnarekha","Unknown Subject","Easy","single_mcq","2","0.5"',
  ].join('\n');

  const report = validateQuestionCsv(csv, new Set([existingHash]), (subj) =>
    subj.toLowerCase() === 'quantitative aptitude' ? 1 : null
  );

  assert.equal(report.validRows.length, 1);
  assert.equal(report.validRows[0].correct_answer, 'B');
  assert.deepEqual(report.duplicateRowNumbers, [3]);
  assert.ok(report.errors.some((e) => e.rowNumber === 3 && e.message.toLowerCase().includes('duplicate')));
  assert.ok(report.errors.some((e) => e.rowNumber === 4 && e.field === 'subject'));
});
