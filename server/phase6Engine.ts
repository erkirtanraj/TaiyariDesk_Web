export type Sm2Quality = 0 | 1 | 2 | 3; // 0=Again, 1=Hard, 2=Good, 3=Easy

export interface Sm2State {
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  next_review_date: string;
}

/**
 * Add calendar days to an ISO YYYY-MM-DD date string safely in UTC.
 */
export function addDaysIso(baseIso: string, days: number): string {
  const clean = String(baseIso || '').slice(0, 10);
  const [y, m, d] = /^\d{4}-\d{2}-\d{2}$/.test(clean)
    ? clean.split('-').map(Number)
    : (() => {
        const now = new Date();
        return [now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate()];
      })();
  const dt = new Date(Date.UTC(y, m - 1, d + Math.max(0, Math.round(days))));
  return dt.toISOString().slice(0, 10);
}

/**
 * Pure SM-2 spaced-repetition scheduler for bilingual exam prep flashcards.
 */
export function computeNextSm2Review(
  current: { ease_factor?: number; interval_days?: number; repetitions?: number } | null | undefined,
  quality: Sm2Quality,
  todayIso: string
): Sm2State {
  let ease = Number(current?.ease_factor);
  if (!Number.isFinite(ease) || ease < 1.3) ease = 2.5;
  let interval = Number(current?.interval_days);
  if (!Number.isFinite(interval) || interval < 0) interval = 0;
  let reps = Number(current?.repetitions);
  if (!Number.isFinite(reps) || reps < 0) reps = 0;

  if (quality === 0) {
    // Again: reset streak, review tomorrow
    reps = 0;
    interval = 1;
    ease = Math.max(1.3, Math.round((ease - 0.2) * 100) / 100);
  } else if (quality === 1) {
    // Hard: modest growth, slight ease drop
    if (reps === 0) {
      interval = 1;
    } else {
      interval = Math.max(2, Math.round(interval * 1.2));
    }
    reps += 1;
    ease = Math.max(1.3, Math.round((ease - 0.14) * 100) / 100);
  } else if (quality === 2) {
    // Good: classic SM-2 schedule
    if (reps === 0) interval = 1;
    else if (reps === 1) interval = 4;
    else interval = Math.max(2, Math.round(interval * ease));
    reps += 1;
  } else {
    // Easy: bonus jump and slight ease boost
    if (reps === 0) interval = 4;
    else if (reps === 1) interval = 7;
    else interval = Math.max(4, Math.round(interval * ease * 1.3));
    reps += 1;
    ease = Math.min(3.5, Math.round((ease + 0.15) * 100) / 100);
  }

  return {
    ease_factor: ease,
    interval_days: Math.min(365, interval),
    repetitions: reps,
    next_review_date: addDaysIso(todayIso, Math.min(365, interval)),
  };
}

export type QuestionPaceTag = 'fast_correct' | 'slow_correct' | 'rushed_mistake' | 'time_sink' | 'skipped';

export interface QuestionPaceItem {
  question_id: number;
  time_spent_seconds: number;
  target_seconds: number;
  status: string;
  pace_tag: QuestionPaceTag;
}

export interface TopperPaceAnalytics {
  student_time_seconds: number;
  topper_time_seconds: number;
  cohort_avg_time_seconds: number;
  total_questions: number;
  duration_seconds: number;
  student_avg_per_q: number;
  topper_avg_per_q: number;
  cohort_avg_per_q: number;
  target_per_q: number;
  pace_delta_vs_topper_seconds: number; // positive = slower than topper
  verdict: 'faster_than_topper' | 'on_pace' | 'slightly_slow' | 'needs_speed';
  counts: {
    fast_correct: number;
    slow_correct: number;
    rushed_mistake: number;
    time_sink: number;
    skipped: number;
  };
  question_times: QuestionPaceItem[];
}

export function computeTopperPaceAnalytics(params: {
  studentTimeSeconds: number;
  durationMinutes: number;
  totalQuestions: number;
  cohortTimesSeconds: number[];
  topperTimeSeconds?: number | null;
  questionBreakdown: Array<{
    question_id: number;
    status: string;
    time_spent_seconds: number;
  }>;
}): TopperPaceAnalytics {
  const totalQ = Math.max(1, params.totalQuestions || params.questionBreakdown.length || 1);
  const durationSec = Math.max(60, Math.round((params.durationMinutes || 30) * 60));
  const targetPerQ = Math.max(15, Math.round(durationSec / totalQ));

  const studentTime = Math.max(0, Math.round(params.studentTimeSeconds || 0));
  const validCohort = params.cohortTimesSeconds.filter((t) => Number.isFinite(t) && t > 0);
  const cohortAvg =
    validCohort.length > 0
      ? Math.round(validCohort.reduce((a, b) => a + b, 0) / validCohort.length)
      : Math.max(studentTime, Math.round(durationSec * 0.78));

  const topperTime =
    params.topperTimeSeconds && params.topperTimeSeconds > 0
      ? Math.round(params.topperTimeSeconds)
      : validCohort.length > 0
      ? Math.round(Math.min(...validCohort))
      : Math.max(Math.round(durationSec * 0.58), Math.round(totalQ * 25));

  const studentAvgPerQ = Math.round(studentTime / totalQ);
  const topperAvgPerQ = Math.round(topperTime / totalQ);
  const cohortAvgPerQ = Math.round(cohortAvg / totalQ);
  const delta = studentTime - topperTime;

  const verdict: TopperPaceAnalytics['verdict'] =
    delta <= 0
      ? 'faster_than_topper'
      : delta <= durationSec * 0.12
      ? 'on_pace'
      : delta <= durationSec * 0.28
      ? 'slightly_slow'
      : 'needs_speed';

  const counts = {
    fast_correct: 0,
    slow_correct: 0,
    rushed_mistake: 0,
    time_sink: 0,
    skipped: 0,
  };

  const question_times: QuestionPaceItem[] = params.questionBreakdown.map((q) => {
    const t = Math.max(0, Math.round(Number(q.time_spent_seconds) || 0));
    const status = String(q.status || 'unattempted');
    let pace_tag: QuestionPaceTag;
    if (status === 'unattempted') {
      pace_tag = 'skipped';
    } else if (status === 'correct') {
      pace_tag = t > 0 && t > targetPerQ * 1.25 ? 'slow_correct' : 'fast_correct';
    } else {
      pace_tag = t > 0 && t >= targetPerQ * 1.25 ? 'time_sink' : 'rushed_mistake';
    }
    counts[pace_tag] += 1;
    return {
      question_id: q.question_id,
      time_spent_seconds: t,
      target_seconds: targetPerQ,
      status,
      pace_tag,
    };
  });

  return {
    student_time_seconds: studentTime,
    topper_time_seconds: topperTime,
    cohort_avg_time_seconds: cohortAvg,
    total_questions: totalQ,
    duration_seconds: durationSec,
    student_avg_per_q: studentAvgPerQ,
    topper_avg_per_q: topperAvgPerQ,
    cohort_avg_per_q: cohortAvgPerQ,
    target_per_q: targetPerQ,
    pace_delta_vs_topper_seconds: delta,
    verdict,
    counts,
    question_times,
  };
}

/**
 * Strip CR/LF control characters to prevent SMTP header injection.
 */
export function sanitizeSmtpHeaderValue(value: string, maxLen = 240): string {
  return String(value || '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * RFC 5321 transparency dot-stuffing for SMTP DATA payloads.
 */
export function escapeSmtpDotStuffing(body: string): string {
  return String(body || '')
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
}

export function isValidEmailAddress(email: string): boolean {
  const clean = sanitizeSmtpHeaderValue(email, 180);
  return /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/.test(clean);
}

export function isValidSmtpHostname(host: string): boolean {
  const clean = String(host || '').trim().toLowerCase();
  if (!clean || clean.length > 253) return false;
  if (/[\r\n\s/\\]/.test(clean)) return false;
  // Disallow link-local metadata endpoints to prevent SSRF via admin-entered SMTP host
  if (clean === '169.254.169.254' || clean === 'metadata.google.internal') return false;
  return /^[a-z0-9.-]+$/.test(clean);
}

export function formatFromHeader(name: string, email: string): string {
  const safeEmail = sanitizeSmtpHeaderValue(email, 180);
  const safeName = sanitizeSmtpHeaderValue(name, 100).replace(/["\\]/g, '');
  return safeName ? `"${safeName}" <${safeEmail}>` : `<${safeEmail}>`;
}
