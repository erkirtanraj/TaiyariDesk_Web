import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDaysIso,
  computeNextSm2Review,
  computeTopperPaceAnalytics,
  escapeSmtpDotStuffing,
  formatFromHeader,
  isValidEmailAddress,
  isValidSmtpHostname,
  sanitizeSmtpHeaderValue,
} from './phase6Engine.ts';

test('computeNextSm2Review schedules Again, Hard, Good, and Easy accurately', () => {
  const today = '2026-12-24';

  const good1 = computeNextSm2Review(null, 2, today);
  assert.equal(good1.interval_days, 1);
  assert.equal(good1.repetitions, 1);
  assert.equal(good1.next_review_date, '2026-12-25');

  const good2 = computeNextSm2Review(good1, 2, '2026-12-25');
  assert.equal(good2.interval_days, 4);
  assert.equal(good2.repetitions, 2);

  const easy = computeNextSm2Review(good2, 3, '2026-12-29');
  assert.ok(easy.interval_days > good2.interval_days);
  assert.ok(easy.ease_factor > good2.ease_factor);

  const again = computeNextSm2Review(easy, 0, '2027-01-10');
  assert.equal(again.repetitions, 0);
  assert.equal(again.interval_days, 1);
  assert.equal(again.next_review_date, addDaysIso('2027-01-10', 1));
  assert.ok(again.ease_factor >= 1.3);
});

test('computeTopperPaceAnalytics classifies question pace tags and compares against topper', () => {
  const pace = computeTopperPaceAnalytics({
    studentTimeSeconds: 300,
    durationMinutes: 10,
    totalQuestions: 10,
    cohortTimesSeconds: [240, 360, 420],
    topperTimeSeconds: 240,
    questionBreakdown: [
      { question_id: 1, status: 'correct', time_spent_seconds: 35 }, // target 60s -> fast_correct
      { question_id: 2, status: 'correct', time_spent_seconds: 90 }, // > 75s -> slow_correct
      { question_id: 3, status: 'incorrect', time_spent_seconds: 20 }, // rushed_mistake
      { question_id: 4, status: 'incorrect', time_spent_seconds: 100 }, // time_sink
      { question_id: 5, status: 'unattempted', time_spent_seconds: 10 }, // skipped
    ],
  });

  assert.equal(pace.target_per_q, 60);
  assert.equal(pace.topper_time_seconds, 240);
  assert.equal(pace.cohort_avg_time_seconds, 340);
  assert.equal(pace.counts.fast_correct, 1);
  assert.equal(pace.counts.slow_correct, 1);
  assert.equal(pace.counts.rushed_mistake, 1);
  assert.equal(pace.counts.time_sink, 1);
  assert.equal(pace.counts.skipped, 1);
  assert.equal(pace.verdict, 'on_pace');
});

test('SMTP safety helpers block CRLF injection, dot-stuff payloads, and reject metadata hosts', () => {
  assert.equal(sanitizeSmtpHeaderValue('Hello\r\nBcc: evil@example.com'), 'Hello Bcc: evil@example.com');
  assert.equal(escapeSmtpDotStuffing('line1\n.hidden\nline3'), 'line1\r\n..hidden\r\nline3');
  assert.equal(isValidEmailAddress('student@taiyaridesk.in'), true);
  assert.equal(isValidEmailAddress('bad\r\n@evil.com'), false);
  assert.equal(isValidSmtpHostname('smtp.gmail.com'), true);
  assert.equal(isValidSmtpHostname('169.254.169.254'), false);
  assert.equal(isValidSmtpHostname('metadata.google.internal'), false);
  assert.equal(formatFromHeader('Taiyari"Desk\r\n', 'noreply@taiyaridesk.in'), '"TaiyariDesk" <noreply@taiyaridesk.in>');
});
