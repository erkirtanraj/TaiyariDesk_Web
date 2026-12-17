import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-stories-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'stories-test.db');
delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
delete process.env.ADMIN_BOOTSTRAP_EMAIL;

const { getDb } = await import('./db.ts');
const { initializePhase3Schema } = await import('./phase3Db.ts');
const { createApiRouter } = await import('./routes.ts');

test('Student Success Stories: public bootstrap enrichment and Admin CMS CRUD + RBAC', async () => {
  const db = getDb();
  initializePhase3Schema(db);

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter());

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  async function reqJson(method: string, urlPath: string, opts?: { token?: string; body?: unknown }) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await fetch(`${base}${urlPath}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }

  try {
    // 1. Public bootstrap returns enriched seeded student stories with photo, score, state ranking, and course card
    const pubRes = await reqJson('GET', '/api/public/bootstrap');
    assert.equal(pubRes.status, 200);
    assert.ok(Array.isArray(pubRes.data.testimonials));
    assert.ok(pubRes.data.testimonials.length >= 4);
    const first = pubRes.data.testimonials[0];
    assert.ok(first.photo_url.includes('/src/assets/images/'));
    assert.ok(first.exam_score.length > 0);
    assert.ok(first.state_ranking.length > 0);
    assert.ok(first.course_slug.length > 0);
    assert.ok(first.course_title_en.length > 0);
    assert.ok(first.course_image_url.length > 0);

    // 2. Unauthenticated callers cannot access admin testimonials endpoints
    const anonList = await reqJson('GET', '/api/admin/testimonials');
    assert.equal(anonList.status, 401);

    // 3. Claim Super Admin and verify student role cannot manage testimonials
    const claim = await reqJson('POST', '/api/auth/setup-admin', {
      body: {
        name: 'CMS Admin',
        email: 'cms-admin@taiyaridesk.in',
        password: 'CmsAdminPass@2027!',
      },
    });
    assert.equal(claim.status, 201);
    const adminToken = claim.data.token as string;

    const studentReg = await reqJson('POST', '/api/auth/register', {
      body: {
        name: 'Regular Learner',
        email: 'learner-story@taiyaridesk.in',
        password: 'LearnerPass@2027!',
      },
    });
    assert.equal(studentReg.status, 201);
    const studentToken = studentReg.data.token as string;

    const studentPost = await reqJson('POST', '/api/admin/testimonials', {
      token: studentToken,
      body: { student_name: 'Bad Actor', exam_cleared: 'SSC CGL', quote_en: 'Blocked' },
    });
    assert.equal(studentPost.status, 403);

    // 4. Admin creates a new story linked to a course + blocks unsafe javascript: URL
    const listRes = await reqJson('GET', '/api/admin/testimonials', { token: adminToken });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.courses.length >= 1);
    const targetCourseSlug = listRes.data.courses[0].slug as string;

    const createRes = await reqJson('POST', '/api/admin/testimonials', {
      token: adminToken,
      body: {
        student_name: 'Meera Kumari',
        exam_cleared: 'SSC CGL 2026',
        rank_or_result: 'Selected — Inspector (CGST)',
        exam_score: '188.0 / 200 Marks',
        state_ranking: 'Jharkhand Rank #02',
        location: 'Hazaribagh, Jharkhand',
        photo_url: 'javascript:alert(1)',
        course_slug: targetCourseSlug,
        quote_en: 'Structured mocks and topic weights pushed my Tier II score past 188.',
      },
    });
    assert.equal(createRes.status, 201);
    const createdId = createRes.data.id as number;

    // 5. Verify unsafe photo_url was stripped and course title auto-populated from courses table
    const pubAfterCreate = await reqJson('GET', '/api/public/bootstrap');
    const meera = pubAfterCreate.data.testimonials.find((x: any) => x.id === createdId);
    assert.ok(meera);
    assert.equal(meera.photo_url, '');
    assert.equal(meera.course_slug, targetCourseSlug);
    assert.ok(meera.course_title_en.length > 0);

    // 6. Update course_image_url and toggle visibility off -> excluded from public bootstrap, then delete cleanly
    const updateImgRes = await reqJson('PUT', `/api/admin/testimonials/${createdId}`, {
      token: adminToken,
      body: { course_image_url: '/src/assets/images/exam_ssc_prep_1797252798240.jpg' },
    });
    assert.equal(updateImgRes.status, 200);

    const hideRes = await reqJson('PUT', `/api/admin/testimonials/${createdId}`, {
      token: adminToken,
      body: { is_active: 0 },
    });
    assert.equal(hideRes.status, 200);

    const pubAfterHide = await reqJson('GET', '/api/public/bootstrap');
    assert.equal(
      pubAfterHide.data.testimonials.some((x: any) => x.id === createdId),
      false
    );

    const delRes = await reqJson('DELETE', `/api/admin/testimonials/${createdId}`, {
      token: adminToken,
    });
    assert.equal(delRes.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
