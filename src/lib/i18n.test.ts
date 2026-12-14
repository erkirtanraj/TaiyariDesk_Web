import test from 'node:test';
import assert from 'node:assert/strict';
import { formatExamDate, paginateArray, pickLocale, t } from './i18n';

test('pickLocale returns Hindi text when locale is hi and falls back safely to English', () => {
  assert.equal(pickLocale('hi', 'SSC Exams', 'एसएससी परीक्षाएं'), 'एसएससी परीक्षाएं');
  assert.equal(pickLocale('hi', 'SSC Exams', ''), 'SSC Exams');
  assert.equal(pickLocale('en', 'SSC Exams', 'एसएससी परीक्षाएं'), 'SSC Exams');
});

test('t returns localized UI strings for en and hi', () => {
  assert.equal(t('en', 'signIn'), 'Sign In');
  assert.equal(t('hi', 'signIn'), 'लॉगिन करें');
});

test('formatExamDate handles missing dates and valid ISO dates', () => {
  assert.equal(formatExamDate(null, 'en'), 'To be announced');
  assert.equal(formatExamDate(null, 'hi'), 'शीघ्र घोषित');
  assert.ok(formatExamDate('2027-02-18', 'en').includes('2027'));
});

test('paginateArray slices deterministic windows and clamps out-of-range pages', () => {
  const res = paginateArray([1, 2, 3, 4, 5], 2, 2);
  assert.deepEqual(res.items, [3, 4]);
  assert.equal(res.totalPages, 3);
  const clamped = paginateArray([1, 2, 3], 99, 2);
  assert.equal(clamped.page, 2);
  assert.deepEqual(clamped.items, [3]);
});
