import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_NAV_ITEMS,
  reorderNavItems,
  sanitizeNavIcon,
  sanitizeNavItems,
  serializeNavItems,
} from './navConfig.ts';

test('sanitizeNavIcon accepts allowlisted icons and rejects unknown or malicious strings', () => {
  assert.equal(sanitizeNavIcon('graduation-cap'), 'graduation-cap');
  assert.equal(sanitizeNavIcon('PHONE-CALL'), 'phone-call');
  assert.equal(sanitizeNavIcon('none'), 'none');
  assert.equal(sanitizeNavIcon('<script>alert(1)</script>', 'book-open'), 'book-open');
});

test('sanitizeNavItems parses JSON, strips invalid targets/duplicates, clamps labels, and keeps fallback items', () => {
  const raw = JSON.stringify([
    { target: 'exams', label_en: 'Govt Exams 2026 Very Long Title Exceeding Limit', label_hi: 'परीक्षाएं', icon: 'trophy', visible: true },
    { target: 'exams', label_en: 'Duplicate', label_hi: 'डुप्लिकेट', icon: 'star', visible: true },
    { target: 'javascript:alert(1)', label_en: 'Bad', label_hi: 'Bad', icon: 'home', visible: true },
    { target: 'courses', label_en: 'Video Batches', label_hi: 'बैच', icon: 'invalid-icon', visible: true },
  ]);

  const items = sanitizeNavItems(raw);
  assert.equal(items.length, DEFAULT_NAV_ITEMS.length);
  assert.equal(items[0].target, 'exams');
  assert.equal(items[0].icon, 'trophy');
  assert.ok(items[0].label_en.length <= 28);
  assert.equal(items[1].target, 'courses');
  assert.equal(items[1].icon, 'graduation-cap'); // falls back to course default icon
  assert.equal(items.filter((i) => i.visible).length, 2);
});

test('sanitizeNavItems guarantees at least one visible link and recovers safely from malformed JSON', () => {
  const fromInvalid = sanitizeNavItems('{broken json');
  assert.equal(fromInvalid.length, DEFAULT_NAV_ITEMS.length);
  assert.equal(fromInvalid.filter((i) => i.visible).length, 5);

  const allHidden = sanitizeNavItems(DEFAULT_NAV_ITEMS.map((i) => ({ ...i, visible: false })));
  assert.ok(allHidden.some((i) => i.visible));
});

test('reorderNavItems moves items accurately within bounds and round-trips through serializeNavItems', () => {
  const moved = reorderNavItems(DEFAULT_NAV_ITEMS, 0, 1);
  assert.equal(moved[0].target, 'test-series');
  assert.equal(moved[1].target, 'courses');

  const outOfBounds = reorderNavItems(DEFAULT_NAV_ITEMS, 0, -1);
  assert.equal(outOfBounds[0].target, 'courses');

  const serialized = serializeNavItems(moved);
  const restored = sanitizeNavItems(serialized);
  assert.equal(restored[0].target, 'test-series');
  assert.equal(restored[1].target, 'courses');
});
