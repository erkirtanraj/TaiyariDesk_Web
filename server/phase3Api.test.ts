import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';

// Isolated temporary SQLite database for Phase 3 API integration tests
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-p3-test-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');

const { getDb } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');
const { createPhase2Router } = await import('./phase2Routes.ts');
const { createPhase3Router } = await import('./phase3Routes.ts');

const app = express();
app.use(express.json({ limit: '8mb' }));
app.use('/api', createApiRouter());
app.use('/api', createPhase2Router());
app.use('/api', createPhase3Router());

const server = await new Promise<import('node:http').Server>((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function reqJson<T = Record<string, unknown>>(
  urlPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: T;
  try {
    data = JSON.parse(text);
  } catch {
    data = text as unknown as T;
  }
  return { status: res.status, data };
}

test('Phase 3 LMS end-to-end API: catalog, enrollment enforcement, private PDF vault, progress, certificates, and strict instructor isolation', async () => {
  getDb();

  // 1. Setup Super Admin
  const adminSetup = await reqJson<{ token: string; user: { id: number } }>('/api/auth/setup-admin', {
    method: 'POST',
    body: {
      name: 'LMS Super Admin',
      email: 'lms-admin@taiyaridesk.in',
      password: 'AdminPassword123',
      phone: '+919999999999',
    },
  });
  assert.equal(adminSetup.status, 201);
  const adminToken = adminSetup.data.token;

  // 2. Register Student
  const studentReg = await reqJson<{ token: string; user: { id: number } }>('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Riya Kumari',
      email: 'riya.lms@example.com',
      password: 'StudentPass123',
      phone: '+919876543210',
    },
  });
  assert.equal(studentReg.status, 201);
  const studentToken = studentReg.data.token;

  // 3. Create Instructor via Admin Users API
  const createInst = await reqJson('/api/admin/users', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Prof. Vikas Tiwari',
      email: 'vikas.instructor@taiyaridesk.in',
      password: 'InstructorPass123',
      roleSlugs: ['instructor'],
    },
  });
  assert.equal(createInst.status, 201);

  const instLogin = await reqJson<{ token: string; user: { id: number } }>('/api/auth/login', {
    method: 'POST',
    body: { email: 'vikas.instructor@taiyaridesk.in', password: 'InstructorPass123' },
  });
  assert.equal(instLogin.status, 200);
  const instructorToken = instLogin.data.token;
  const instructorId = instLogin.data.user.id;

  // 4. Public Courses Catalog & Course Detail + SEO JSON-LD
  const catalog = await reqJson<{ courses: Array<{ id: number; slug: string; course_type: string }> }>(
    '/api/public/courses'
  );
  assert.equal(catalog.status, 200);
  assert.ok(catalog.data.courses.length >= 4);

  const freeCourse = catalog.data.courses.find((c) => c.slug === 'ssc-cgl-2027-foundation-starter')!;
  const paidCourse = catalog.data.courses.find((c) => c.slug === 'rrb-ntpc-cbt-master-batch')!;
  assert.ok(freeCourse && paidCourse);

  const detail = await reqJson<{
    curriculum: Array<{ modules: Array<{ chapters: Array<{ lessons: Array<{ id: number; is_preview: number; lesson_type: string }> }> }> }>;
    materials: Array<{ id: number; access_type: string }>;
    seo: { jsonLd: Record<string, unknown>; canonicalUrl: string };
  }>(`/api/public/courses/${freeCourse.slug}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.seo.jsonLd['@type'], 'Course');
  const allLessons = detail.data.curriculum[0].modules[0].chapters[0].lessons;
  assert.equal(allLessons.length, 4);

  // 5. Enrollment security: paid course direct self-enroll MUST be rejected (402)
  const paidSelfEnroll = await reqJson(`/api/student/courses/${paidCourse.id}/enroll`, {
    method: 'POST',
    token: studentToken,
  });
  assert.equal(paidSelfEnroll.status, 402);

  // Unenrolled student can view free preview lesson, CANNOT view locked lesson, CANNOT download enrolled PDF
  const previewLesson = allLessons.find((l) => l.is_preview === 1)!;
  const lockedLesson = allLessons.find((l) => l.is_preview === 0)!;
  const previewRes = await reqJson(`/api/student/lessons/${previewLesson.id}`, { token: studentToken });
  assert.equal(previewRes.status, 200);
  const lockedRes = await reqJson(`/api/student/lessons/${lockedLesson.id}`, { token: studentToken });
  assert.equal(lockedRes.status, 403);

  const enrolledPdfId = detail.data.materials[0].id;
  const unauthPdf = await fetch(`${baseUrl}/api/materials/${enrolledPdfId}/download`);
  assert.equal(unauthPdf.status, 401);
  const unenrolledPdf = await fetch(`${baseUrl}/api/materials/${enrolledPdfId}/download`, {
    headers: { Authorization: `Bearer ${studentToken}` },
  });
  assert.equal(unenrolledPdf.status, 403);

  // 6. Free self-enrollment succeeds and unlocks locked lessons + protected PDF download
  const freeEnroll = await reqJson(`/api/student/courses/${freeCourse.id}/enroll`, {
    method: 'POST',
    token: studentToken,
  });
  assert.equal(freeEnroll.status, 201);

  const unlockedRes = await reqJson(`/api/student/lessons/${lockedLesson.id}`, { token: studentToken });
  assert.equal(unlockedRes.status, 200);

  const enrolledPdfRes = await fetch(`${baseUrl}/api/materials/${enrolledPdfId}/download`, {
    headers: { Authorization: `Bearer ${studentToken}` },
  });
  assert.equal(enrolledPdfRes.status, 200);
  assert.equal(enrolledPdfRes.headers.get('content-type'), 'application/pdf');
  const pdfBytes = Buffer.from(await enrolledPdfRes.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');

  // 7. Certificate blocked before 100% completion
  const earlyCert = await reqJson(`/api/student/courses/${freeCourse.id}/certificate`, {
    method: 'POST',
    token: studentToken,
  });
  assert.equal(earlyCert.status, 403);

  // Complete all 4 mandatory lessons (including assignment submission)
  const assignLesson = allLessons.find((l) => l.lesson_type === 'assignment')!;
  const assignDetail = await reqJson<{ assignment: { id: number } }>(`/api/student/lessons/${assignLesson.id}`, {
    token: studentToken,
  });
  assert.equal(assignDetail.status, 200);
  const assignmentId = assignDetail.data.assignment.id;

  const submitAssign = await reqJson<{ submission: { id: number } }>(`/api/student/assignments/${assignmentId}/submit`, {
    method: 'POST',
    token: studentToken,
    body: {
      submission_text: '1) 20% reduction. 2) 9:12:14. 3) 28% net discount.',
    },
  });
  assert.equal(submitAssign.status, 201);
  const submissionId = submitAssign.data.submission.id;

  for (const lesson of allLessons) {
    const progRes = await reqJson(`/api/student/lessons/${lesson.id}/progress`, {
      method: 'POST',
      token: studentToken,
      body: { watch_position_seconds: 600, delta_seconds: 9999, mark_completed: true },
    });
    assert.equal(progRes.status, 200);
    // Anti-inflation check: clampedDeltaSeconds cannot exceed 90
    assert.ok(Number((progRes.data as { clampedDeltaSeconds: number }).clampedDeltaSeconds) <= 90);
  }

  // 8. Generate verified certificate & verify publicly (privacy-safe)
  const certRes = await reqJson<{ certificate: { certificate_number: string } }>(
    `/api/student/courses/${freeCourse.id}/certificate`,
    { method: 'POST', token: studentToken }
  );
  assert.equal(certRes.status, 201);
  const certCode = certRes.data.certificate.certificate_number;
  assert.ok(certCode.startsWith('TD-'));

  const certPdfRes = await fetch(`${baseUrl}/api/student/certificates/${certCode}/pdf`, {
    headers: { Authorization: `Bearer ${studentToken}` },
  });
  assert.equal(certPdfRes.status, 200);
  const certPdfBuf = Buffer.from(await certPdfRes.arrayBuffer());
  assert.equal(certPdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

  const publicVerify = await reqJson<{ valid: boolean; certificate: Record<string, unknown> }>(
    `/api/public/certificates/verify/${certCode}`
  );
  assert.equal(publicVerify.status, 200);
  assert.equal(publicVerify.data.valid, true);
  assert.equal(publicVerify.data.certificate.student_name, 'Riya Kumari');
  assert.equal('email' in publicVerify.data.certificate, false);
  assert.equal('phone' in publicVerify.data.certificate, false);

  // 9. Strict Instructor Scope & Isolation Checks
  // Plain instructor MUST NOT access global Admin LMS overview
  const instGlobalAttempt = await reqJson('/api/admin/lms/overview', { token: instructorToken });
  assert.equal(instGlobalAttempt.status, 403);

  // Before assignment, instructor sees 0 courses and gets 403 grading submission
  const wsBefore = await reqJson<{ assignedCourses: unknown[] }>('/api/instructor/workspace', {
    token: instructorToken,
  });
  assert.equal(wsBefore.status, 200);
  assert.equal(wsBefore.data.assignedCourses.length, 0);

  const gradeBefore = await reqJson(`/api/instructor/submissions/${submissionId}/grade`, {
    method: 'POST',
    token: instructorToken,
    body: { marks_awarded: 18, grade_label: 'A', feedback_text: 'Excellent steps!' },
  });
  assert.equal(gradeBefore.status, 403);

  // Admin assigns Instructor ONLY to freeCourse (NOT paidCourse)
  const assignInst = await reqJson(`/api/admin/lms/courses/${freeCourse.id}/instructors`, {
    method: 'POST',
    token: adminToken,
    body: { user_id: instructorId, role_label: 'Lead Quant Faculty' },
  });
  assert.equal(assignInst.status, 201);

  const wsAfter = await reqJson<{ assignedCourses: Array<{ id: number }>; submissions: Array<{ id: number }> }>(
    '/api/instructor/workspace',
    { token: instructorToken }
  );
  assert.equal(wsAfter.status, 200);
  assert.equal(wsAfter.data.assignedCourses.length, 1);
  assert.equal(wsAfter.data.assignedCourses[0].id, freeCourse.id);
  assert.ok(wsAfter.data.submissions.some((s) => s.id === submissionId));

  // Instructor CAN grade assigned course submission, CANNOT schedule live class on unassigned paidCourse
  const gradeAfter = await reqJson(`/api/instructor/submissions/${submissionId}/grade`, {
    method: 'POST',
    token: instructorToken,
    body: { marks_awarded: 19, grade_label: 'A+', feedback_text: 'Very crisp arithmetic shortcuts.' },
  });
  assert.equal(gradeAfter.status, 200);

  const unassignedLive = await reqJson('/api/lms/live-classes', {
    method: 'POST',
    token: instructorToken,
    body: {
      course_id: paidCourse.id,
      title_en: 'Unauthorized Session',
      scheduled_date: '2027-02-01',
      start_time: '18:00',
      end_time: '19:00',
      meeting_url: 'https://meet.google.com/unauthorized',
    },
  });
  assert.equal(unassignedLive.status, 403);

  // 10. Protected PDF upload validation rejects fake non-PDF binary
  const badUpload = await reqJson('/api/lms/materials', {
    method: 'POST',
    token: instructorToken,
    body: {
      course_id: freeCourse.id,
      title_en: 'Fake Note',
      file_name: 'fake.pdf',
      mime_type: 'application/pdf',
      file_base64: Buffer.from('not a pdf file').toString('base64'),
    },
  });
  assert.equal(badUpload.status, 400);

  // Curriculum reorder works for assigned instructor
  const reversedIds = [...allLessons].reverse().map((l) => l.id);
  const reorderRes = await reqJson('/api/lms/reorder', {
    method: 'POST',
    token: instructorToken,
    body: { entity: 'lesson', course_id: freeCourse.id, ordered_ids: reversedIds },
  });
  assert.equal(reorderRes.status, 200);
});

test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
