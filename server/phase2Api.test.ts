import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';

// Use a completely isolated temporary SQLite database before importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-p2-test-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');

const { getDb } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');
const { createPhase2Router } = await import('./phase2Routes.ts');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/api', createApiRouter());
app.use('/api', createPhase2Router());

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

test('Phase 2 End-to-End API Integration: RBAC, Question Bank, CSV Import, CBT Security, Scoring & Leaderboard', async (t) => {
  t.after(() => {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Bootstrap Super Admin and Register two Students
  const adminSetup = await reqJson<{ token: string }>('/api/auth/setup-admin', {
    method: 'POST',
    body: { name: 'Super Admin', email: 'admin@test.in', password: 'AdminPassword123!' },
  });
  assert.equal(adminSetup.status, 201);
  const adminToken = adminSetup.data.token;

  const student1 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: { name: 'Riya Sharma', email: 'riya@test.in', password: 'StudentPassword123!' },
  });
  assert.equal(student1.status, 201);
  const s1Token = student1.data.token;

  const student2 = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: { name: 'Vikram Singh', email: 'vikram@test.in', password: 'StudentPassword123!' },
  });
  assert.equal(student2.status, 201);
  const s2Token = student2.data.token;

  // 2. Verify RBAC blocks unauthenticated & student users from Admin Question Bank
  const unauthQ = await reqJson('/api/admin/questions');
  assert.equal(unauthQ.status, 401);
  const studentQ = await reqJson('/api/admin/questions', { token: s1Token });
  assert.equal(studentQ.status, 403);

  // 3. Admin creates question, checks duplicate rejection, approves question
  const academics = await reqJson<{ exams: Array<{ id: number }>; subjects: Array<{ id: number; exam_id: number }> }>(
    '/api/admin/academics',
    { token: adminToken }
  );
  const firstSubject = academics.data.subjects[0];
  const examId = firstSubject.exam_id;
  const subjectId = firstSubject.id;

  const qCreate = await reqJson<{ id: number; status: string }>('/api/admin/questions', {
    method: 'POST',
    token: adminToken,
    body: {
      exam_id: examId,
      subject_id: subjectId,
      question_type: 'single_mcq',
      question_en: 'Which planet is known as the Red Planet?',
      question_hi: 'कौन सा ग्रह लाल ग्रह कहलाता है?',
      option_a_en: 'Venus',
      option_b_en: 'Mars',
      option_c_en: 'Jupiter',
      option_d_en: 'Saturn',
      correct_answer: 'B',
      explanation_en: 'Iron oxide gives Mars its reddish color.',
      marks: 2,
      negative_marks: 0.5,
      status: 'review',
    },
  });
  assert.equal(qCreate.status, 201);

  // Duplicate detection must return 409
  const qDup = await reqJson('/api/admin/questions', {
    method: 'POST',
    token: adminToken,
    body: {
      exam_id: examId,
      subject_id: subjectId,
      question_type: 'single_mcq',
      question_en: 'Which planet is known as the Red Planet?',
      correct_answer: 'B',
    },
  });
  assert.equal(qDup.status, 409);

  const qApprove = await reqJson<{ status: string }>(`/api/admin/questions/${qCreate.data.id}/status`, {
    method: 'POST',
    token: adminToken,
    body: { status: 'approved' },
  });
  assert.equal(qApprove.status, 200);
  assert.equal(qApprove.data.status, 'approved');

  // 4. Bulk CSV Import preview + transactional commit
  const csvSample = [
    'question_en,question_hi,option_a,option_b,option_c,option_d,correct_answer,explanation_en,subject,difficulty,question_type,marks,negative_marks',
    '"What is 25 * 4?","25 * 4 क्या है?","80","90","100","110","C","25*4=100","Quantitative Aptitude","Easy","single_mcq","2","0.5"',
    '"Bad Row","","A","B","C","D","","","NonExistentSubject","Easy","single_mcq","2","0.5"',
  ].join('\n');

  const csvPrev = await reqJson<{ validRows: unknown[]; errors: Array<{ rowNumber: number }> }>(
    '/api/admin/questions/import-preview',
    { method: 'POST', token: adminToken, body: { csvText: csvSample } }
  );
  assert.equal(csvPrev.status, 200);
  assert.equal(csvPrev.data.validRows.length, 1);
  assert.ok(csvPrev.data.errors.length >= 1);

  const csvCommit = await reqJson<{ batchId: number; imported: number; failed: number }>(
    '/api/admin/questions/import-commit',
    { method: 'POST', token: adminToken, body: { csvText: csvSample, fileName: 'qa.csv', approveImmediately: true } }
  );
  assert.equal(csvCommit.status, 201);
  assert.equal(csvCommit.data.imported, 1);

  // 5. Publish validation: cannot publish a test without approved questions
  const badTest = await reqJson('/api/admin/tests', {
    method: 'POST',
    token: adminToken,
    body: {
      exam_id: examId,
      title_en: 'Empty Unpublishable Test',
      duration_seconds: 600,
      is_published: true,
      question_ids: [],
    },
  });
  assert.equal(badTest.status, 400);

  // 6. Student 1 starts seeded Free CBT Mock Test
  const pubCatalog = await reqJson<{ freeTests: Array<{ id: number }> }>('/api/public/test-series');
  assert.equal(pubCatalog.status, 200);
  assert.ok(pubCatalog.data.freeTests.length >= 1);
  const mockTestId = pubCatalog.data.freeTests[0].id;

  const start1 = await reqJson<{ attemptId: number }>(`/api/cbt/tests/${mockTestId}/start`, {
    method: 'POST',
    token: s1Token,
  });
  assert.equal(start1.status, 201);
  const attemptId1 = start1.data.attemptId;

  // 7. CRITICAL SECURITY CHECK: Active CBT payload must NEVER leak correct_answer or explanations
  const load1 = await reqJson<{
    questions: Array<Record<string, unknown>>;
    attempt: { remaining_seconds: number };
  }>(`/api/cbt/attempts/${attemptId1}`, { token: s1Token });
  assert.equal(load1.status, 200);
  assert.ok(load1.data.questions.length > 0);
  assert.ok(load1.data.attempt.remaining_seconds > 0);
  for (const q of load1.data.questions) {
    assert.equal('correct_answer' in q, false, 'SECURITY VIOLATION: correct_answer leaked to active attempt!');
    assert.equal('explanation_en' in q, false, 'SECURITY VIOLATION: explanation_en leaked to active attempt!');
  }

  // 8. Attempt ownership: Student 2 MUST receive 403 accessing Student 1's attempt
  const hijack = await reqJson(`/api/cbt/attempts/${attemptId1}`, { token: s2Token });
  assert.equal(hijack.status, 403);

  // 9. Incremental auto-save & concurrent/idempotent submission
  const firstQId = Number(load1.data.questions[0].id);
  const saveRes = await reqJson('/api/cbt/attempts/' + attemptId1 + '/answer', {
    method: 'PUT',
    token: s1Token,
    body: { question_id: firstQId, selected_answer: 'B', palette_status: 'answered', time_spent_seconds: 15 },
  });
  assert.equal(saveRes.status, 200);

  // Submit twice concurrently -> must be idempotent and produce identical resultId
  const [subA, subB] = await Promise.all([
    reqJson<{ resultId: number }>(`/api/cbt/attempts/${attemptId1}/submit`, { method: 'POST', token: s1Token }),
    reqJson<{ resultId: number }>(`/api/cbt/attempts/${attemptId1}/submit`, { method: 'POST', token: s1Token }),
  ]);
  assert.equal(subA.status, 200);
  assert.equal(subB.status, 200);
  assert.equal(subA.data.resultId, subB.data.resultId);

  // 10. Post-submission result, solutions & leaderboard
  const resultRes = await reqJson<{
    answerKeyReleased: boolean;
    result: { final_score: number; max_marks: number };
    ranking: { rank_position: number; status: string };
    solutions: Array<{ correct_answer: string }>;
  }>(`/api/cbt/attempts/${attemptId1}/result`, { token: s1Token });
  assert.equal(resultRes.status, 200);
  assert.equal(resultRes.data.answerKeyReleased, true);
  assert.equal(resultRes.data.ranking.rank_position, 1);
  assert.equal(resultRes.data.ranking.status, 'Preliminary');
  assert.ok(resultRes.data.solutions.length > 0 && Boolean(resultRes.data.solutions[0].correct_answer));

  // 11. Server-authoritative timer expiration auto-submits and blocks further writes
  const start2 = await reqJson<{ attemptId: number }>(`/api/cbt/tests/${mockTestId}/start`, {
    method: 'POST',
    token: s2Token,
  });
  const attemptId2 = start2.data.attemptId;
  // Force server_deadline_at into the past directly in isolated test DB
  getDb()
    .prepare(`UPDATE test_attempts SET server_deadline_at = ? WHERE id = ?`)
    .run(new Date(Date.now() - 10_000).toISOString(), attemptId2);

  const expiredWrite = await reqJson<{ expired?: boolean }>(`/api/cbt/attempts/${attemptId2}/answer`, {
    method: 'PUT',
    token: s2Token,
    body: { question_id: firstQId, selected_answer: 'A', palette_status: 'answered', time_spent_seconds: 5 },
  });
  assert.equal(expiredWrite.status, 409);
  assert.equal(expiredWrite.data.expired, true);
});
