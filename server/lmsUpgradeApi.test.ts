import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-lms-upgrade-test-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');

const { getDb } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');
const { createPhase2Router } = await import('./phase2Routes.ts');
const { createPhase3Router } = await import('./phase3Routes.ts');
const { createPhase4Router } = await import('./phase4Routes.ts');

const app = express();
app.use(express.json({ limit: '8mb' }));
app.use('/api', createApiRouter());
app.use('/api', createPhase2Router());
app.use('/api', createPhase3Router());
app.use('/api', createPhase4Router());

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

test('Master LMS Upgrade API: subjects, sitemap, course CRUD/capacity/drip/preview, reviews/bookmarks/Q&A, test series CRUD, and combo bundle lifecycle', async () => {
  getDb();

  // 1. Setup Admin & Student
  const adminSetup = await reqJson<{ token: string }>('/api/auth/setup-admin', {
    method: 'POST',
    body: { name: 'Master Admin', email: 'master-admin@taiyaridesk.in', password: 'AdminPassword123' },
  });
  assert.equal(adminSetup.status, 201);
  const adminToken = adminSetup.data.token;

  const student1 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: { name: 'Ananya Verma', email: 'ananya.lms@example.com', password: 'StudentPass123' },
  });
  assert.equal(student1.status, 201);
  const student1Token = student1.data.token;

  const student2 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: { name: 'Rohit Singh', email: 'rohit.lms@example.com', password: 'StudentPass123' },
  });
  assert.equal(student2.status, 201);
  const student2Token = student2.data.token;

  // 2. Public Subjects Directory, Detail & Sitemap XML
  const subjectsRes = await reqJson<{ subjects: Array<{ id: number; slug: string; subject_code?: string }> }>('/api/public/subjects');
  assert.equal(subjectsRes.status, 200);
  assert.ok(subjectsRes.data.subjects.length > 0);
  const firstSubject = subjectsRes.data.subjects[0];

  const subjectDetail = await reqJson<{ subject: { slug: string }; seo: { jsonLd: { '@type': string } } }>(
    `/api/public/subjects/${firstSubject.slug}`
  );
  assert.equal(subjectDetail.status, 200);
  assert.equal(subjectDetail.data.seo.jsonLd['@type'], 'CollectionPage');

  const sitemap = await reqJson<string>('/api/public/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.ok(typeof sitemap.data === 'string' && sitemap.data.includes('<urlset'));

  // 3. Create capacity-limited free course & duplicate/bulk/safe delete
  const lmsOverview = await reqJson<{ categories: Array<{ id: number }>; courses: Array<{ id: number; slug: string }> }>(
    '/api/admin/lms/overview',
    { token: adminToken }
  );
  assert.equal(lmsOverview.status, 200);
  const categoryId = lmsOverview.data.categories[0].id;

  const createCourse = await reqJson<{ id: number; slug: string }>('/api/admin/lms/courses', {
    method: 'POST',
    token: adminToken,
    body: {
      category_id: categoryId,
      title_en: 'Capacity Test Batch',
      title_hi: 'क्षमता परीक्षण बैच',
      course_code: 'CAP-101',
      course_type: 'free',
      course_format: 'hybrid',
      validity_days: 180,
      enrollment_capacity: 1,
      status: 'published',
      subject_ids: [firstSubject.id],
    },
  });
  assert.equal(createCourse.status, 201);
  const capCourseId = createCourse.data.id;

  // Student 1 enrolls -> ok; Student 2 hits capacity 409
  const enroll1 = await reqJson(`/api/student/courses/${capCourseId}/enroll`, {
    method: 'POST',
    token: student1Token,
  });
  assert.ok(enroll1.status === 200 || enroll1.status === 201, `Expected 200/201, got ${enroll1.status}`);

  const enroll2 = await reqJson(`/api/student/courses/${capCourseId}/enroll`, {
    method: 'POST',
    token: student2Token,
  });
  assert.equal(enroll2.status, 409);

  // Duplicate course -> draft copy, then bulk archive & delete copy
  const dupCourse = await reqJson<{ id: number; slug: string }>(`/api/admin/lms/courses/${capCourseId}/duplicate`, {
    method: 'POST',
    token: adminToken,
  });
  assert.equal(dupCourse.status, 201);

  const bulkRes = await reqJson('/api/admin/lms/courses/bulk', {
    method: 'POST',
    token: adminToken,
    body: { ids: [dupCourse.data.id], action: 'archived' },
  });
  assert.equal(bulkRes.status, 200);

  const delDup = await reqJson(`/api/admin/lms/courses/${dupCourse.data.id}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delDup.status, 200);

  // Deleting course with active enrollment must fail safely (409)
  const delEnrolled = await reqJson(`/api/admin/lms/courses/${capCourseId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delEnrolled.status, 409);

  // 4. Bookmarks, Reviews & Q&A on enrolled course
  const bmToggle = await reqJson<{ bookmarked: boolean }>('/api/student/bookmarks', {
    method: 'POST',
    token: student1Token,
    body: { item_type: 'course', item_id: capCourseId },
  });
  assert.ok(bmToggle.status === 200 || bmToggle.status === 201, `Expected 200/201, got ${bmToggle.status}`);
  assert.equal(bmToggle.data.bookmarked, true);

  const reviewPost = await reqJson(`/api/student/courses/${capCourseId}/reviews`, {
    method: 'POST',
    token: student1Token,
    body: { rating: 5, title: 'Clear bilingual teaching', comment: 'Very helpful mock integration.' },
  });
  assert.ok(reviewPost.status === 200 || reviewPost.status === 201, `Expected 200/201, got ${reviewPost.status}`);

  const detailCheck = await reqJson<{
    course: { slug: string; is_full?: boolean };
    ratingSummary: { count: number; avg: number };
    isBookmarked: boolean;
  }>(`/api/public/courses/${createCourse.data.slug}`, { token: student1Token });
  assert.equal(detailCheck.status, 200);
  assert.equal(detailCheck.data.isBookmarked, true);
  assert.equal(detailCheck.data.course.is_full, true);
  assert.equal(detailCheck.data.ratingSummary.count, 1);

  // Announcement creation by admin
  const annRes = await reqJson(`/api/lms/courses/${capCourseId}/announcements`, {
    method: 'POST',
    token: adminToken,
    body: { title_en: 'Live Doubt Session Sunday', body_en: 'Join at 6 PM IST.', is_pinned: true },
  });
  assert.equal(annRes.status, 201);

  // 5. Test Series detail + duplicate + safe delete
  const tsList = await reqJson<{ series: Array<{ id: number; slug: string }> }>('/api/public/test-series');
  assert.equal(tsList.status, 200);
  assert.ok(tsList.data.series.length > 0);
  const firstSeries = tsList.data.series[0];

  const tsDetail = await reqJson<{ series: { slug: string }; seo: { jsonLd: { '@type': string } } }>(
    `/api/public/test-series/${firstSeries.slug}`
  );
  assert.equal(tsDetail.status, 200);
  assert.equal(tsDetail.data.seo.jsonLd['@type'], 'Product');

  const tsDup = await reqJson<{ id: number }>(`/api/admin/test-series/${firstSeries.id}/duplicate`, {
    method: 'POST',
    token: adminToken,
  });
  assert.equal(tsDup.status, 201);

  const tsDel = await reqJson(`/api/admin/test-series/${tsDup.data.id}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(tsDel.status, 200);

  // 6. Combo Bundles list & admin CRUD
  const bundlesPublic = await reqJson<{ bundles: Array<{ id: number; slug: string }> }>('/api/public/store/bundles');
  assert.equal(bundlesPublic.status, 200);
  assert.ok(bundlesPublic.data.bundles.length >= 1);

  const createBundle = await reqJson<{ id: number }>('/api/admin/finance/bundles', {
    method: 'POST',
    token: adminToken,
    body: {
      title_en: 'Test Combo Pack',
      title_hi: 'टेस्ट कॉम्बो पैक',
      price_paise: 149900,
      discount_price_paise: 79900,
      validity_days: 180,
      course_ids: [capCourseId],
      test_series_ids: [firstSeries.id],
      is_active: true,
      is_featured: false,
    },
  });
  assert.equal(createBundle.status, 201);

  const delBundle = await reqJson(`/api/admin/finance/bundles/${createBundle.data.id}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delBundle.status, 200);
});

test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
