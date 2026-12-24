import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWeakTopicPlan,
  computeStudyStreak,
  detectMediaMagicBytes,
  decodeBase64Upload,
  gradeCurrentAffairsQuiz,
  sanitizeUploadedStorageName,
} from './phase5Engine.ts';

test('computeStudyStreak handles empty, active today, grace-window yesterday, and broken streaks', () => {
  assert.deepEqual(computeStudyStreak([], '2026-12-24'), {
    currentStreak: 0,
    longestStreak: 0,
    activeToday: false,
    totalActiveDays: 0,
  });

  // Consecutive ending today with duplicates
  const active = computeStudyStreak(
    ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-24T10:00:00Z'],
    '2026-12-24'
  );
  assert.equal(active.currentStreak, 5);
  assert.equal(active.longestStreak, 5);
  assert.equal(active.activeToday, true);
  assert.equal(active.totalActiveDays, 5);

  // Grace window: active yesterday, not yet today
  const grace = computeStudyStreak(['2026-12-21', '2026-12-22', '2026-12-23'], '2026-12-24');
  assert.equal(grace.currentStreak, 3);
  assert.equal(grace.longestStreak, 3);
  assert.equal(grace.activeToday, false);

  // Broken streak: last active 2 days ago, earlier longest streak preserved
  const broken = computeStudyStreak(
    ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-22'],
    '2026-12-24'
  );
  assert.equal(broken.currentStreak, 0);
  assert.equal(broken.longestStreak, 4);
  assert.equal(broken.activeToday, false);
  assert.equal(broken.totalActiveDays, 5);
});

test('buildWeakTopicPlan prioritizes lowest accuracy subjects and caps daily share', () => {
  const plan = buildWeakTopicPlan(
    [
      { subject_name_en: 'Reasoning', accuracy: 82 },
      { subject_name_en: 'Mathematics', subject_name_hi: 'गणित', accuracy: 38.44 },
      { subject_name_en: 'General Knowledge', accuracy: 62 },
    ],
    60
  );
  assert.equal(plan.length, 3);
  assert.equal(plan[0].subject_name_en, 'Mathematics');
  assert.equal(plan[0].subject_name_hi, 'गणित');
  assert.equal(plan[0].priority, 'high');
  assert.equal(plan[0].recommended_questions, 15);
  assert.equal(plan[1].priority, 'medium');
  assert.equal(plan[2].priority, 'low');
  assert.equal(plan[0].recommended_minutes, 20);
  assert.deepEqual(buildWeakTopicPlan([], 60), []);
});

test('detectMediaMagicBytes accepts PNG/JPEG/WebP/PDF and blocks SVG/HTML/JS spoofs', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'binary');
  const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj', 'ascii');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
  const html = Buffer.from('<html><body><script>alert(1)</script></body></html>', 'utf8');

  assert.equal(detectMediaMagicBytes(png, ['image']).ext, '.png');
  assert.equal(detectMediaMagicBytes(jpg, ['image']).ext, '.jpg');
  assert.equal(detectMediaMagicBytes(webp, ['image']).ext, '.webp');
  assert.equal(detectMediaMagicBytes(pdf, ['pdf']).ext, '.pdf');

  assert.equal(detectMediaMagicBytes(svg, ['image']).ok, false);
  assert.equal(detectMediaMagicBytes(html, ['image', 'pdf']).ok, false);
  assert.equal(detectMediaMagicBytes(pdf, ['image']).ok, false);
  assert.equal(detectMediaMagicBytes(png, ['pdf']).ok, false);
  assert.equal(detectMediaMagicBytes(Buffer.from('tiny'), ['image']).ok, false);
});

test('sanitizeUploadedStorageName strips traversal and normalizes extension', () => {
  const safe = sanitizeUploadedStorageName('../../evil <script> Banner.PNG', '.png');
  assert.match(safe, /^evil-script-banner-[0-9a-f]{12}\.png$/);
  assert.equal(safe.includes('..'), false);
  assert.equal(safe.includes('/'), false);
});

test('gradeCurrentAffairsQuiz scores answers case-insensitively', () => {
  const graded = gradeCurrentAffairsQuiz(
    [
      { correct_answer: 'B' },
      { correct_answer: 'A' },
      { correct_answer: 'D' },
    ],
    { '0': 'b', '1': 'C' }
  );
  assert.equal(graded.score, 1);
  assert.equal(graded.total, 3);
  assert.equal(graded.details[0].isCorrect, true);
  assert.equal(graded.details[1].isCorrect, false);
  assert.equal(graded.details[2].isCorrect, false);
  assert.equal(graded.details[2].selected, '');
});

test('decodeBase64Upload strictly validates base64, data URLs, and decoded size', () => {
  const payload = Buffer.from('safe upload payload');
  const encoded = payload.toString('base64');
  assert.deepEqual(decodeBase64Upload(encoded, 100), { ok: true, buffer: payload });
  assert.deepEqual(decodeBase64Upload(`data:application/pdf;base64,${encoded}`, 100), { ok: true, buffer: payload });
  assert.equal(decodeBase64Upload('%%%not-base64%%%', 100).ok, false);
  assert.equal(decodeBase64Upload('YWJjZA', 100).ok, false);
  assert.equal(decodeBase64Upload('', 100).ok, false);
  assert.equal(decodeBase64Upload(Buffer.alloc(20).toString('base64'), 10).ok, false);
  assert.equal(decodeBase64Upload(42, 100).ok, false);
});
