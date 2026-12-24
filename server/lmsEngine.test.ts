import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  buildCourseJsonLd,
  buildExamJsonLd,
  buildSitemapXml,
  buildSubjectJsonLd,
  buildTestSeriesJsonLd,
  canAcceptNewEnrollment,
  canAccessLesson,
  checkCertificateEligibility,
  clampWatchDeltaSeconds,
  computeAssignmentStatus,
  computeCourseCompletion,
  extractYouTubeEmbedUrl,
  evaluateLessonCompletion,
  generateCertificateNumber,
  generateCertificatePdf,
  isEnrollmentAccessible,
  isScheduledCourseLive,
  resolveSafeVaultPath,
  validateProtectedFileUpload,
} from './lmsEngine';

test('enrollment access rejects expired, suspended, refunded, and future-start enrollments', () => {
  const now = Date.parse('2026-12-07T12:00:00Z');
  assert.equal(isEnrollmentAccessible({ status: 'active', starts_at: '2026-12-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' }, now), true);
  assert.equal(isEnrollmentAccessible({ status: 'completed', starts_at: '2026-11-01T00:00:00Z', expires_at: null }, now), true);
  assert.equal(isEnrollmentAccessible({ status: 'active', expires_at: '2026-12-06T00:00:00Z' }, now), false);
  assert.equal(isEnrollmentAccessible({ status: 'suspended' }, now), false);
  assert.equal(isEnrollmentAccessible({ status: 'refunded' }, now), false);
  assert.equal(isEnrollmentAccessible({ status: 'cancelled' }, now), false);
  assert.equal(isEnrollmentAccessible({ status: 'active', starts_at: '2026-12-10T00:00:00Z' }, now), false);
});

test('lesson access allows previews/staff and blocks unenrolled paid lessons', () => {
  const preview = canAccessLesson({
    lessonIsPreview: 1,
    lessonIsFree: 0,
    enrollment: null,
    isPrivilegedStaff: false,
  });
  assert.equal(preview.allowed, true);
  assert.equal(preview.reason, 'preview');

  const blocked = canAccessLesson({
    lessonIsPreview: 0,
    lessonIsFree: 0,
    enrollment: null,
    isPrivilegedStaff: false,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'enrollment_required');

  const staff = canAccessLesson({
    lessonIsPreview: 0,
    lessonIsFree: 0,
    enrollment: null,
    isPrivilegedStaff: true,
  });
  assert.equal(staff.allowed, true);
  assert.equal(staff.reason, 'staff');
});

test('anti-inflation watch time clamps spoofed deltas and ignores rapid page refreshes', () => {
  const now = Date.parse('2026-12-07T12:00:30Z');
  // Rapid refresh 1 second later must return 0
  assert.equal(
    clampWatchDeltaSeconds({
      reportedDeltaSec: 60,
      lastHeartbeatAtIso: '2026-12-07T12:00:29Z',
      nowMs: now,
    }),
    0
  );
  // 10s elapsed + 5s jitter cap = 15s max even if client claims 500s
  assert.equal(
    clampWatchDeltaSeconds({
      reportedDeltaSec: 500,
      lastHeartbeatAtIso: '2026-12-07T12:00:20Z',
      nowMs: now,
    }),
    15
  );
  // Negative or NaN delta returns 0
  assert.equal(clampWatchDeltaSeconds({ reportedDeltaSec: -20, nowMs: now }), 0);
});

test('course completion computes mandatory rollup and next recommended lesson deterministically', () => {
  const lessons = [
    { id: 1, chapter_id: 1, module_id: 1, subject_id: 1, is_mandatory: 1, sort_order: 1 },
    { id: 2, chapter_id: 1, module_id: 1, subject_id: 1, is_mandatory: 1, sort_order: 2 },
    { id: 3, chapter_id: 2, module_id: 1, subject_id: 1, is_mandatory: 0, sort_order: 3 },
  ];

  const partial = computeCourseCompletion(
    lessons,
    new Map([
      [1, { lesson_id: 1, status: 'completed', watched_seconds: 120, watch_position_seconds: 120, completion_percent: 100 }],
      [2, { lesson_id: 2, status: 'in_progress', watched_seconds: 40, watch_position_seconds: 40, completion_percent: 30, last_accessed_at: '2026-12-07T10:00:00Z' }],
    ])
  );
  assert.equal(partial.completionPercent, 50);
  assert.equal(partial.isCourseCompleted, false);
  assert.equal(partial.nextRecommendedLessonId, 2);

  const complete = computeCourseCompletion(
    lessons,
    new Map([
      [1, { lesson_id: 1, status: 'completed', watched_seconds: 120, watch_position_seconds: 120, completion_percent: 100 }],
      [2, { lesson_id: 2, status: 'completed', watched_seconds: 120, watch_position_seconds: 120, completion_percent: 100 }],
    ])
  );
  assert.equal(complete.completionPercent, 100);
  assert.equal(complete.isCourseCompleted, true);
});

test('YouTube embed extraction sanitizes links and rejects unsafe URLs', () => {
  assert.equal(
    extractYouTubeEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1'
  );
  assert.equal(
    extractYouTubeEmbedUrl('https://youtu.be/dQw4w9WgXcQ?t=30'),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1'
  );
  assert.equal(extractYouTubeEmbedUrl('javascript:alert(1)'), null);
  assert.equal(extractYouTubeEmbedUrl('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
});

test('private vault file upload validation and path confinement prevent traversal and fake PDFs', () => {
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF', 'utf8');
  const ok = validateProtectedFileUpload({
    fileName: 'ssc-notes.pdf',
    mimeType: 'application/pdf',
    buffer: validPdf,
    maxSizeBytes: 5 * 1024 * 1024,
    allowedExtensions: ['.pdf'],
  });
  assert.equal(ok.valid, true);

  const fakePdf = Buffer.from('<script>alert(1)</script>', 'utf8');
  const badSig = validateProtectedFileUpload({
    fileName: 'fake.pdf',
    mimeType: 'application/pdf',
    buffer: fakePdf,
    maxSizeBytes: 5 * 1024 * 1024,
    allowedExtensions: ['.pdf'],
  });
  assert.equal(badSig.valid, false);

  const vaultRoot = path.resolve('/tmp/taiyaridesk-private-vault');
  assert.equal(resolveSafeVaultPath(vaultRoot, '../etc/passwd'), null);
  assert.equal(resolveSafeVaultPath(vaultRoot, '/etc/passwd'), null);
  assert.ok(resolveSafeVaultPath(vaultRoot, 'materials/note-01.pdf')?.startsWith(vaultRoot));
});

test('certificate eligibility, serial generation, PDF binary, assignment status, and SEO JSON-LD', () => {
  const ineligible = checkCertificateEligibility({
    enrollment: { status: 'active' },
    completionPercent: 75,
    isCourseCompleted: false,
    courseCertificateEnabled: true,
    minCompletionPercent: 100,
  });
  assert.equal(ineligible.eligible, false);

  const eligible = checkCertificateEligibility({
    enrollment: { status: 'active' },
    completionPercent: 100,
    isCourseCompleted: true,
    courseCertificateEnabled: true,
    minCompletionPercent: 100,
  });
  assert.equal(eligible.eligible, true);

  const serial = generateCertificateNumber('SSC-CGL', 42, new Date('2026-12-07T00:00:00Z'));
  assert.match(serial, /^TD-2026-SSCCGL-00042-[0-9A-F]{4}$/);

  const pdfBuf = generateCertificatePdf({
    certificateNumber: serial,
    studentName: 'Aarav Sharma',
    courseTitle: 'SSC CGL Foundation Batch',
    issuedDate: '07 Dec 2026',
    verifyUrl: 'https://taiyaridesk.in/verify-certificate?code=' + serial,
  });
  assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdfBuf.includes(serial));

  assert.equal(computeAssignmentStatus({ dueAtIso: '2026-12-01T00:00:00Z', submissionStatus: null, nowMs: Date.parse('2026-12-07T00:00:00Z') }), 'overdue');
  assert.equal(computeAssignmentStatus({ dueAtIso: '2026-12-01T00:00:00Z', submissionStatus: 'reviewed', nowMs: Date.parse('2026-12-07T00:00:00Z') }), 'reviewed');

  const jsonLd = buildCourseJsonLd({
    title: 'SSC CGL Foundation',
    description: 'Complete batch',
    slug: 'ssc-cgl-foundation',
    courseType: 'paid',
    priceInr: 1999,
    discountPriceInr: 999,
    instructorName: 'Prof. Rajesh Verma',
    language: 'bilingual',
    siteUrl: 'https://taiyaridesk.in',
  });
  assert.equal(jsonLd['@type'], 'Course');
  assert.equal((jsonLd.offers as { price: number }).price, 999);
});

test('drip release lock, enrollment capacity, and scheduled publishing enforce access rules', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const futureDrip = canAccessLesson({
    lessonIsPreview: 1,
    lessonIsFree: 1,
    enrollment: { status: 'active' },
    isPrivilegedStaff: false,
    dripReleaseAtIso: '2026-12-15T00:00:00Z',
    nowMs: now,
  });
  assert.equal(futureDrip.allowed, false);
  assert.equal(futureDrip.reason, 'drip_locked');
  assert.equal(futureDrip.unlockAt, '2026-12-15T00:00:00Z');

  const staffBypass = canAccessLesson({
    lessonIsPreview: 0,
    lessonIsFree: 0,
    enrollment: null,
    isPrivilegedStaff: true,
    dripReleaseAtIso: '2026-12-15T00:00:00Z',
    nowMs: now,
  });
  assert.equal(staffBypass.allowed, true);
  assert.equal(staffBypass.reason, 'staff');

  const releasedDrip = canAccessLesson({
    lessonIsPreview: 0,
    lessonIsFree: 0,
    enrollment: { status: 'active' },
    isPrivilegedStaff: false,
    dripReleaseAtIso: '2026-12-09T00:00:00Z',
    nowMs: now,
  });
  assert.equal(releasedDrip.allowed, true);
  assert.equal(releasedDrip.reason, 'enrolled');

  assert.equal(canAcceptNewEnrollment(null, 500), true);
  assert.equal(canAcceptNewEnrollment(0, 500), true);
  assert.equal(canAcceptNewEnrollment(10, 9), true);
  assert.equal(canAcceptNewEnrollment(10, 10), false);
  assert.equal(canAcceptNewEnrollment(10, 12), false);

  assert.equal(isScheduledCourseLive('draft', null, now), false);
  assert.equal(isScheduledCourseLive('published', null, now), true);
  assert.equal(isScheduledCourseLive('published', '2026-12-20T00:00:00Z', now), false);
  assert.equal(isScheduledCourseLive('published', '2026-12-01T00:00:00Z', now), true);
});

test('TestSeries, Exam, Subject JSON-LD builders and XML sitemap escaping', () => {
  const tsLd = buildTestSeriesJsonLd({
    title: 'RRB NTPC Mock Series',
    description: '20 Full Length CBTs',
    slug: 'rrb-ntpc-mock-series',
    isPaid: true,
    priceInr: 499,
    discountPriceInr: 299,
    examName: 'RRB NTPC',
    siteUrl: 'https://taiyaridesk.in/',
  });
  assert.equal(tsLd['@type'], 'Product');
  assert.equal(tsLd.url, 'https://taiyaridesk.in/test-series/rrb-ntpc-mock-series');
  assert.equal((tsLd.offers as { price: number }).price, 299);

  const examLd = buildExamJsonLd({
    title: 'SSC CGL',
    description: 'Combined Graduate Level',
    slug: 'ssc-cgl',
    conductingBody: 'Staff Selection Commission',
    siteUrl: 'https://taiyaridesk.in',
  });
  assert.equal(examLd['@type'], 'WebPage');
  assert.equal(examLd.url, 'https://taiyaridesk.in/exams/ssc-cgl');

  const subjLd = buildSubjectJsonLd({
    title: 'Mathematics',
    description: 'Quantitative Aptitude',
    slug: 'mathematics',
    siteUrl: 'https://taiyaridesk.in',
  });
  assert.equal(subjLd['@type'], 'CollectionPage');
  assert.equal(subjLd.url, 'https://taiyaridesk.in/subjects/mathematics');

  const xml = buildSitemapXml([
    { loc: 'https://taiyaridesk.in/courses?a=1&b=2', lastmod: '2026-12-10', changefreq: 'daily', priority: '0.9' },
  ]);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('https://taiyaridesk.in/courses?a=1&amp;b=2'));
  assert.ok(xml.includes('<priority>0.9</priority>'));
});


test('lesson completion enforces the configured server-side rule', () => {
  const watchedRule = evaluateLessonCompletion({
    completionRule: 'watch_80',
    durationSeconds: 600,
    watchedSeconds: 300,
    maxPositionSeconds: 600,
    markCompleted: true,
    assignmentSubmitted: false,
    testPassed: false,
  });
  assert.equal(watchedRule.completed, false);
  assert.equal(watchedRule.completionPercent, 50);

  const watchedEnough = evaluateLessonCompletion({
    completionRule: 'watch_80',
    durationSeconds: 600,
    watchedSeconds: 480,
    maxPositionSeconds: 600,
    markCompleted: false,
    assignmentSubmitted: false,
    testPassed: false,
  });
  assert.equal(watchedEnough.completed, true);
  assert.equal(watchedEnough.completionPercent, 80);

  const assignmentRule = evaluateLessonCompletion({
    completionRule: 'submit_assignment',
    durationSeconds: 600,
    watchedSeconds: 600,
    maxPositionSeconds: 600,
    markCompleted: true,
    assignmentSubmitted: false,
    testPassed: false,
  });
  assert.equal(assignmentRule.completed, false);

  const assignmentSubmitted = evaluateLessonCompletion({
    completionRule: 'submit_assignment',
    durationSeconds: 600,
    watchedSeconds: 0,
    maxPositionSeconds: 0,
    markCompleted: false,
    assignmentSubmitted: true,
    testPassed: false,
  });
  assert.equal(assignmentSubmitted.completed, true);

  const testRule = evaluateLessonCompletion({
    completionRule: 'pass_test',
    durationSeconds: 600,
    watchedSeconds: 600,
    maxPositionSeconds: 600,
    markCompleted: true,
    assignmentSubmitted: false,
    testPassed: false,
  });
  assert.equal(testRule.completed, false);

  const passedTest = evaluateLessonCompletion({
    completionRule: 'pass_test',
    durationSeconds: 600,
    watchedSeconds: 0,
    maxPositionSeconds: 0,
    markCompleted: false,
    assignmentSubmitted: false,
    testPassed: true,
  });
  assert.equal(passedTest.completed, true);

  const viewRule = evaluateLessonCompletion({
    completionRule: 'view_or_complete',
    durationSeconds: 600,
    watchedSeconds: 0,
    maxPositionSeconds: 600,
    markCompleted: false,
    assignmentSubmitted: false,
    testPassed: false,
  });
  assert.equal(viewRule.completed, true);
});
