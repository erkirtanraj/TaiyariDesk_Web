import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-phase5-test-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');
delete process.env.GEMINI_API_KEY;

const { getDb } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');
const { createPhase2Router } = await import('./phase2Routes.ts');
const { createPhase3Router } = await import('./phase3Routes.ts');
const { createPhase5Router } = await import('./phase5Routes.ts');

const app = express();
app.use(express.json({ limit: '18mb' }));
app.use('/api', createApiRouter());
app.use('/api', createPhase2Router());
app.use('/api', createPhase3Router());
app.use('/api', createPhase5Router());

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

test('Phase 5 API: current affairs quiz & streak, error notebook & bookmarks, live reminders, uploads, and honest missing-key AI status', async () => {
  const db = getDb();

  // Setup admin and student
  const adminSetup = await reqJson<{ token: string }>('/api/auth/setup-admin', {
    method: 'POST',
    body: { name: 'Phase 5 Admin', email: 'p5admin@taiyaridesk.in', password: 'AdminPassword123' },
  });
  assert.equal(adminSetup.status, 201);
  const adminToken = adminSetup.data.token;

  const studentReg = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: { name: 'Priya Kumari', email: 'priya.p5@example.com', password: 'StudentPass123' },
  });
  assert.equal(studentReg.status, 201);
  const studentToken = studentReg.data.token;

  // 1. Current Affairs feed, detail, and server-graded quiz incrementing streak
  const caList = await reqJson<{ articles: Array<{ id: number; slug: string; quiz_count: number }> }>(
    '/api/public/current-affairs'
  );
  assert.equal(caList.status, 200);
  assert.ok(caList.data.articles.length >= 5);

  const firstArticle = caList.data.articles[0];
  const caDetail = await reqJson<{ article: { id: number }; quizQuestions: Array<{ index: number }> }>(
    `/api/public/current-affairs/${encodeURIComponent(firstArticle.slug)}`
  );
  assert.equal(caDetail.status, 200);
  assert.ok(caDetail.data.quizQuestions.length > 0);

  const quizSubmit = await reqJson<{ score: number; total: number; solutions: unknown[] }>(
    `/api/student/current-affairs/${firstArticle.id}/quiz-submit`,
    { method: 'POST', token: studentToken, body: { answers: { '0': 'A' } } }
  );
  assert.equal(quizSubmit.status, 200);
  assert.equal(quizSubmit.data.total, caDetail.data.quizQuestions.length);

  // 2. Study Goal update + Retention Hub reflects streak >= 1
  const goalPut = await reqJson('/api/student/study-goal', {
    method: 'PUT',
    token: studentToken,
    body: { daily_minutes_goal: 90, daily_questions_goal: 40 },
  });
  assert.equal(goalPut.status, 200);

  const retHub = await reqJson<{
    streak: { currentStreak: number; activeToday: boolean };
    goal: { daily_minutes_goal: number; daily_questions_goal: number };
    today: { quizzes_completed: number };
  }>('/api/student/retention-hub', { token: studentToken });
  assert.equal(retHub.status, 200);
  assert.equal(retHub.data.streak.activeToday, true);
  assert.ok(retHub.data.streak.currentStreak >= 1);
  assert.equal(retHub.data.goal.daily_minutes_goal, 90);
  assert.equal(retHub.data.goal.daily_questions_goal, 40);
  assert.ok(retHub.data.today.quizzes_completed >= 1);

  // 3. Question bookmark + Error Notebook note/resolve/retry
  const anyQ = db.prepare('SELECT id, correct_answer FROM questions LIMIT 1').get() as {
    id: number;
    correct_answer: string;
  };
  assert.ok(anyQ?.id);

  const bmAdd = await reqJson(`/api/student/questions/${anyQ.id}/bookmark`, {
    method: 'POST',
    token: studentToken,
    body: { note: 'Revise formula' },
  });
  assert.equal(bmAdd.status, 201);

  const nbRes = await reqJson<{ bookmarks: Array<{ question_id: number }> }>(
    '/api/student/error-notebook?resolved=all',
    { token: studentToken }
  );
  assert.equal(nbRes.status, 200);
  assert.ok(nbRes.data.bookmarks.some((b) => Number(b.question_id) === anyQ.id));

  const retryRes = await reqJson<{ isCorrect: boolean; correct_answer: string }>(
    `/api/student/error-notebook/${anyQ.id}/retry`,
    { method: 'POST', token: studentToken, body: { answer: anyQ.correct_answer } }
  );
  assert.equal(retryRes.status, 200);
  assert.equal(retryRes.data.isCorrect, true);

  const noteRes = await reqJson(`/api/student/error-notebook/${anyQ.id}`, {
    method: 'PUT',
    token: studentToken,
    body: { resolved: false, note: 'Keep revisiting' },
  });
  assert.equal(noteRes.status, 200);

  const bmDel = await reqJson(`/api/student/questions/${anyQ.id}/bookmark`, {
    method: 'DELETE',
    token: studentToken,
  });
  assert.equal(bmDel.status, 200);

  // 4. Live class calendar reminder toggle
  const liveCal = await reqJson<{ classes: Array<{ id: number }>; reminderCount: number }>(
    '/api/student/live-calendar',
    { token: studentToken }
  );
  assert.equal(liveCal.status, 200);
  if (liveCal.data.classes.length > 0) {
    const lcId = liveCal.data.classes[0].id;
    const remPost = await reqJson(`/api/student/live-classes/${lcId}/reminder`, {
      method: 'POST',
      token: studentToken,
      body: { remind_minutes_before: 15 },
    });
    assert.equal(remPost.status, 201);

    const liveCal2 = await reqJson<{ reminderCount: number }>('/api/student/live-calendar', {
      token: studentToken,
    });
    assert.equal(liveCal2.data.reminderCount, 1);

    const remDel = await reqJson(`/api/student/live-classes/${lcId}/reminder`, {
      method: 'DELETE',
      token: studentToken,
    });
    assert.equal(remDel.status, 200);
  }

  // 5. Direct Uploads: block SVG spoof, accept real PNG & PDF, block student upload
  const svgBase64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const badSvg = await reqJson('/api/uploads/image', {
    method: 'POST',
    token: adminToken,
    body: { fileName: 'spoof.png', dataBase64: svgBase64 },
  });
  assert.equal(badSvg.status, 400);

  const studentUploadForbidden = await reqJson('/api/uploads/image', {
    method: 'POST',
    token: studentToken,
    body: { fileName: 'test.png', dataBase64: svgBase64 },
  });
  assert.equal(studentUploadForbidden.status, 403);

  const validPngBase64 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]).toString('base64');
  const goodPng = await reqJson<{ url: string; mime_type: string }>('/api/uploads/image', {
    method: 'POST',
    token: adminToken,
    body: { fileName: 'test-cover.png', dataBase64: validPngBase64 },
  });
  assert.equal(goodPng.status, 201);
  assert.match(goodPng.data.url, /^\/uploads\/images\/test-cover-[0-9a-f]+\.png$/);
  // Clean up test-uploaded image from data/public-uploads/images
  const uploadedImgPath = path.resolve(process.cwd(), 'data/public-uploads/images', path.basename(goodPng.data.url));
  if (fs.existsSync(uploadedImgPath)) fs.unlinkSync(uploadedImgPath);

  const validPdfBase64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF').toString('base64');
  const goodPdf = await reqJson<{ storage_key: string; mime_type: string }>('/api/uploads/pdf', {
    method: 'POST',
    token: adminToken,
    body: { fileName: 'notes-pack.pdf', dataBase64: validPdfBase64 },
  });
  assert.equal(goodPdf.status, 201);
  assert.match(goodPdf.data.storage_key, /^materials\/notes-pack-[0-9a-f]+\.pdf$/);
  const { PRIVATE_MATERIALS_DIR } = await import('./phase3Db.ts');
  const uploadedPdfPath = path.resolve(PRIVATE_MATERIALS_DIR, path.basename(goodPdf.data.storage_key));
  if (fs.existsSync(uploadedPdfPath)) fs.unlinkSync(uploadedPdfPath);

  // 6. Admin AI endpoints: RBAC + honest missing-key response
  const studentAi = await reqJson('/api/admin/ai/status', { token: studentToken });
  assert.equal(studentAi.status, 403);

  const aiStatus = await reqJson<{ configured: boolean; model: string }>('/api/admin/ai/status', {
    token: adminToken,
  });
  assert.equal(aiStatus.status, 200);
  assert.equal(aiStatus.data.configured, false);

  const aiDraftMissing = await reqJson<{ error: string }>('/api/admin/ai/draft-questions', {
    method: 'POST',
    token: adminToken,
    body: { topic: 'Percentage tricks', examName: 'SSC CGL', difficulty: 'Medium', count: 2 },
  });
  assert.equal(aiDraftMissing.status, 503);
  assert.match(aiDraftMissing.data.error, /GEMINI_API_KEY/i);

  // 7. Student AI Current Affairs Quiz Generator: auth, validation, article context, honest missing-key 503, streak completion
  const aiCaUnauth = await reqJson('/api/student/current-affairs/ai-quiz-generate', {
    method: 'POST',
    body: { topic: 'Union Budget 2026' },
  });
  assert.equal(aiCaUnauth.status, 401);

  const aiCaBadReq = await reqJson('/api/student/current-affairs/ai-quiz-generate', {
    method: 'POST',
    token: studentToken,
    body: { topic: 'ab' },
  });
  assert.equal(aiCaBadReq.status, 400);

  const aiCaNotFound = await reqJson('/api/student/current-affairs/ai-quiz-generate', {
    method: 'POST',
    token: studentToken,
    body: { article_id: 999999 },
  });
  assert.equal(aiCaNotFound.status, 404);

  const aiCaMissingKey = await reqJson<{ error: string }>('/api/student/current-affairs/ai-quiz-generate', {
    method: 'POST',
    token: studentToken,
    body: { topic: 'India Digital Public Infrastructure 2026', category: 'science', count: 3, difficulty: 'Medium' },
  });
  assert.equal(aiCaMissingKey.status, 503);
  assert.match(aiCaMissingKey.data.error, /GEMINI_API_KEY/i);

  const aiCaArticleMissingKey = await reqJson<{ error: string }>('/api/student/current-affairs/ai-quiz-generate', {
    method: 'POST',
    token: studentToken,
    body: { article_id: firstArticle.id, count: 3 },
  });
  assert.equal(aiCaArticleMissingKey.status, 503);
  assert.match(aiCaArticleMissingKey.data.error, /GEMINI_API_KEY/i);

  const prevQuizzes = retHub.data.today.quizzes_completed;
  const aiCaComplete = await reqJson<{ ok: boolean; recordedMinutes: number; recordedQuestions: number }>(
    '/api/student/current-affairs/ai-quiz-complete',
    {
      method: 'POST',
      token: studentToken,
      body: { questionCount: 3 },
    }
  );
  assert.equal(aiCaComplete.status, 200);
  assert.equal(aiCaComplete.data.ok, true);
  assert.equal(aiCaComplete.data.recordedMinutes, 6);
  assert.equal(aiCaComplete.data.recordedQuestions, 3);

  const retHubAfter = await reqJson<{ today: { quizzes_completed: number; questions_practiced: number } }>(
    '/api/student/retention-hub',
    { token: studentToken }
  );
  assert.equal(retHubAfter.status, 200);
  assert.equal(retHubAfter.data.today.quizzes_completed, prevQuizzes + 1);
  assert.ok(retHubAfter.data.today.questions_practiced >= 3);
});

test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
