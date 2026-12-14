import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFastForwardDuration,
  easeFastForward,
  formatFastForwardFrame,
  parseFastForwardNumber,
  shouldSkipNumericText,
} from './animatedNumber';

test('parseFastForwardNumber parses integers, currency, decimals, percentages, and labels', () => {
  const kpi = parseFastForwardNumber('24');
  assert.ok(kpi);
  assert.equal(kpi.segments.length, 1);
  assert.equal(kpi.segments[0].target, 24);
  assert.equal(kpi.segments[0].decimals, 0);

  const price = parseFastForwardNumber('₹1,499');
  assert.ok(price);
  assert.equal(price.segments[0].target, 1499);
  assert.equal(price.segments[0].useGrouping, true);
  assert.equal(price.segments[0].isIndianGrouping, true);

  const pct = parseFastForwardNumber('87.5%');
  assert.ok(pct);
  assert.equal(pct.segments[0].target, 87.5);
  assert.equal(pct.segments[0].decimals, 1);

  const meta = parseFastForwardNumber('4 Subjects · 12 Topics');
  assert.ok(meta);
  assert.equal(meta.segments.length, 2);
  assert.equal(meta.segments[0].target, 4);
  assert.equal(meta.segments[1].target, 12);
});

test('shouldSkipNumericText safely excludes dates, timers, phone numbers, and IDs', () => {
  assert.equal(shouldSkipNumericText('15 Aug 2026'), true);
  assert.equal(shouldSkipNumericText('2026-08-15'), true);
  assert.equal(shouldSkipNumericText('00:59:12'), true);
  assert.equal(shouldSkipNumericText('+91 80024 19000'), true);
  assert.equal(shouldSkipNumericText('TD-2026-0041'), true);
  assert.equal(shouldSkipNumericText('10+2 Level'), true);
  assert.equal(shouldSkipNumericText('Over 15 years of coaching experience for central and state exams.'), true);
  assert.equal(parseFastForwardNumber('15 Aug 2026'), null);
  assert.equal(parseFastForwardNumber('2026'), null);
  assert.equal(parseFastForwardNumber('0'), null);
});

test('formatFastForwardFrame starts near zero, ramps rapidly, and ends on exact original string', () => {
  const parsed = parseFastForwardNumber('₹1,25,000');
  assert.ok(parsed);
  assert.equal(formatFastForwardFrame(parsed, 0), '₹0');
  const mid = formatFastForwardFrame(parsed, 0.5);
  assert.ok(mid.startsWith('₹'));
  assert.notEqual(mid, '₹0');
  assert.notEqual(mid, '₹1,25,000');
  assert.equal(formatFastForwardFrame(parsed, 1), '₹1,25,000');
});

test('easeFastForward and computeFastForwardDuration stay bounded and monotonic', () => {
  assert.equal(easeFastForward(0), 0);
  assert.equal(easeFastForward(1), 1);
  assert.ok(easeFastForward(0.5) > 0.85);
  assert.ok(computeFastForwardDuration(5) < computeFastForwardDuration(500));
  assert.ok(computeFastForwardDuration(5000) <= 800);
});
