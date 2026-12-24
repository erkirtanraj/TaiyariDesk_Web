import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-phase6-test-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');
delete process.env.MAIL_HOST;
delete process.env.MAIL_PORT;
delete process.env.MAIL_USERNAME;
delete process.env.MAIL_PASSWORD;

const { getDb } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');
const { createPhase2Router } = await import('./phase2Routes.ts');
const { createPhase5Router } = await import('./phase5Routes.ts');
const { createPhase6Router } = await import('./phase6Routes.ts');
const { sendSmtpEmail } = await import('./smtpService.ts');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use('/api', createApiRouter());
app.use('/api', createPhase2Router());
app.use('/api', createPhase5Router());
app.use('/api', createPhase6Router());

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
  return { status: res.status, data: (await res.json()) as T };
}

test('Phase 6 API: community doubts, flashcards SM-2, custom CBT drill + topper pace, and real SMTP mock delivery', async () => {
  getDb();

  // Setup admin & student
  const adminSetup = await reqJson<{ token: string }>('/api/auth/setup-admin', {
    method: 'POST',
    body: { name: 'P6 Admin', email: 'p6admin@taiyaridesk.in', password: 'AdminPassword123' },
  });
  assert.equal(adminSetup.status, 201);
  const adminToken = adminSetup.data.token;

  const studentReg = await reqJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: { name: 'Rohit Sharma', email: 'rohit.p6@example.com', password: 'StudentPass123' },
  });
  assert.equal(studentReg.status, 201);
  const studentToken = studentReg.data.token;

  // 1. Community Doubts: free preview, post, verified faculty reply, upvote, accept
  const doubtList = await reqJson<{ doubts: Array<{ id: number }>; stats: { total: number } }>('/api/public/doubts');
  assert.equal(doubtList.status, 200);
  assert.ok(doubtList.data.stats.total >= 4);

  const unauthPost = await reqJson('/api/student/doubts', {
    method: 'POST',
    body: { title: 'Test doubt title', body: 'Test doubt detailed body content.' },
  });
  assert.equal(unauthPost.status, 401);

  const createdDoubt = await reqJson<{ id: number }>('/api/student/doubts', {
    method: 'POST',
    token: studentToken,
    body: {
      title: 'How to solve average speed with 3 equal segments?',
      body: 'What is the shortcut when speeds are 20, 30, and 60 km/h?',
      tags: 'SSC CGL,Quant',
    },
  });
  assert.equal(createdDoubt.status, 201);

  const adminReply = await reqJson<{ id: number; is_instructor_verified: number }>(
    `/api/student/doubts/${createdDoubt.data.id}/answers`,
    {
      method: 'POST',
      token: adminToken,
      body: { body: 'Use LCM distance = 60 km. Times: 3+2+1=6h. Avg speed = 180/6 = 30 km/h!' },
    }
  );
  assert.equal(adminReply.status, 201);
  assert.equal(adminReply.data.is_instructor_verified, 1);

  const voteRes = await reqJson<{ voted: boolean; upvotes: number }>(
    `/api/student/doubts/${createdDoubt.data.id}/vote`,
    { method: 'POST', token: studentToken, body: { target_type: 'answer', target_id: adminReply.data.id } }
  );
  assert.equal(voteRes.status, 200);
  assert.equal(voteRes.data.voted, true);

  const duplicateVote = await reqJson<{ voted: boolean; upvotes: number }>(
    `/api/student/doubts/${createdDoubt.data.id}/vote`,
    { method: 'POST', token: studentToken, body: { target_type: 'answer', target_id: adminReply.data.id } }
  );
  assert.equal(duplicateVote.status, 200);
  assert.equal(duplicateVote.data.voted, false);
  assert.equal(duplicateVote.data.upvotes, voteRes.data.upvotes - 1);

  const selfVote = await reqJson<{ error: string }>(
    `/api/student/doubts/${createdDoubt.data.id}/vote`,
    { method: 'POST', token: studentToken }
  );
  assert.equal(selfVote.status, 403);

  const otherDoubt = await reqJson<{ id: number }>('/api/student/doubts', {
    method: 'POST',
    token: studentToken,
    body: { title: 'Another separate doubt title', body: 'This is another detailed doubt body.' },
  });
  assert.equal(otherDoubt.status, 201);
  const otherAnswer = await reqJson<{ id: number }>(`/api/student/doubts/${otherDoubt.data.id}/answers`, {
    method: 'POST', token: adminToken, body: { body: 'A separate answer for another doubt.' },
  });
  assert.equal(otherAnswer.status, 201);
  const crossDoubtAccept = await reqJson(`/api/student/doubts/${createdDoubt.data.id}/accept/${otherAnswer.data.id}`, {
    method: 'POST', token: studentToken,
  });
  assert.equal(crossDoubtAccept.status, 404);

  const studentModerationBlocked = await reqJson(`/api/admin/doubts/${createdDoubt.data.id}/pin`, {
    method: 'POST', token: studentToken,
  });
  assert.equal(studentModerationBlocked.status, 403);

  const closedDoubt = await reqJson<{ id: number }>('/api/student/doubts', {
    method: 'POST',
    token: studentToken,
    body: { title: 'Closed discussion test title', body: 'This discussion will be closed for testing.' },
  });
  assert.equal(closedDoubt.status, 201);
  getDb().prepare("UPDATE community_doubts SET status = 'closed' WHERE id = ?").run(closedDoubt.data.id);
  const closedAnswer = await reqJson(`/api/student/doubts/${closedDoubt.data.id}/answers`, {
    method: 'POST', token: adminToken, body: { body: 'This answer should not be accepted.' },
  });
  assert.equal(closedAnswer.status, 409);

  const acceptRes = await reqJson<{ status: string }>(
    `/api/student/doubts/${createdDoubt.data.id}/accept/${adminReply.data.id}`,
    { method: 'POST', token: studentToken }
  );
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.data.status, 'solved');

  // 2. Spaced-Repetition Flashcards: public decks + SM-2 progress save + custom card
  const decksRes = await reqJson<{ decks: Array<{ id: number; card_count: number; due_count: number }> }>(
    '/api/public/flashcards/decks',
    { token: studentToken }
  );
  assert.equal(decksRes.status, 200);
  assert.ok(decksRes.data.decks.length >= 3);

  const deckId = decksRes.data.decks[0].id;
  const deckDetail = await reqJson<{ cards: Array<{ id: number }> }>(`/api/public/flashcards/decks/${deckId}`);
  assert.equal(deckDetail.status, 200);
  assert.ok(deckDetail.data.cards.length >= 5);

  const reviewRes = await reqJson<{ interval_days: number; repetitions: number }>(
    `/api/student/flashcards/${deckDetail.data.cards[0].id}/review`,
    { method: 'POST', token: studentToken, body: { quality: 2 } }
  );
  assert.equal(reviewRes.status, 200);
  assert.equal(reviewRes.data.interval_days, 1);
  assert.equal(reviewRes.data.repetitions, 1);

  const studentAddBlocked = await reqJson<{ error: string }>(`/api/student/flashcards/decks/${deckId}/cards`, {
    method: 'POST',
    token: studentToken,
    body: { front_en: 'Capital of Jharkhand?', back_en: 'Ranchi', tag: 'Static GK' },
  });
  assert.equal(studentAddBlocked.status, 403);

  const addCardRes = await reqJson<{ id: number }>(`/api/student/flashcards/decks/${deckId}/cards`, {
    method: 'POST',
    token: adminToken,
    body: { front_en: 'Capital of Jharkhand?', back_en: 'Ranchi', tag: 'Static GK' },
  });
  assert.equal(addCardRes.status, 201);

  // 3. Custom CBT Drill Builder -> Launches real attempt -> Submit -> Topper Pace Analytics returned!
  const drillOpts = await reqJson<{ subjects: Array<{ id: number; question_count: number }> }>(
    '/api/student/custom-drill/options',
    { token: studentToken }
  );
  assert.equal(drillOpts.status, 200);
  assert.ok(drillOpts.data.subjects.length > 0);

  const drillStart = await reqJson<{ attemptId: number; questionCount: number }>(
    '/api/student/custom-drill/start',
    {
      method: 'POST',
      token: studentToken,
      body: { subject_ids: [drillOpts.data.subjects[0].id], question_count: 5, duration_minutes: 5 },
    }
  );
  assert.equal(drillStart.status, 201);
  assert.ok(drillStart.data.attemptId > 0);

  const submitRes = await reqJson(`/api/cbt/attempts/${drillStart.data.attemptId}/submit`, {
    method: 'POST',
    token: studentToken,
    body: { answers: {} },
  });
  assert.equal(submitRes.status, 200);

  const resultRes = await reqJson<{ paceAnalytics?: { target_per_q: number; student_time_seconds: number } }>(
    `/api/cbt/attempts/${drillStart.data.attemptId}/result`,
    { token: studentToken }
  );
  assert.equal(resultRes.status, 200);
  assert.ok(resultRes.data.paceAnalytics);
  assert.ok(resultRes.data.paceAnalytics!.target_per_q > 0);

  // 4. Real SMTP Client end-to-end against local loopback mock SMTP server + Admin Email Logs
  const receivedCommands: string[] = [];
  let receivedData = '';
  const mockSmtp = net.createServer((socket) => {
    socket.write('220 mock.taiyaridesk.local ESMTP ready\r\n');
    let inData = false;
    let buf = '';
    socket.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      if (inData) {
        if (buf.includes('\r\n.\r\n')) {
          receivedData = buf;
          inData = false;
          buf = '';
          socket.write('250 2.0.0 Message accepted\r\n');
        }
        return;
      }
      let idx = buf.indexOf('\r\n');
      while (idx !== -1) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        receivedCommands.push(line);
        if (line.startsWith('EHLO')) {
          socket.write('250-mock.taiyaridesk.local\r\n250 AUTH PLAIN LOGIN\r\n');
        } else if (line.startsWith('AUTH PLAIN')) {
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 OK\r\n');
        } else if (line === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          break;
        } else if (line === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
        idx = buf.indexOf('\r\n');
      }
    });
  });

  await new Promise<void>((resolve) => mockSmtp.listen(0, '127.0.0.1', () => resolve()));
  const smtpPort = (mockSmtp.address() as AddressInfo).port;

  try {
    const mailRes = await sendSmtpEmail(
      {
        to: 'student@example.com',
        category: 'unit_test',
        subject: 'TaiyariDesk हिन्दी टेस्ट',
        text: 'Namaste from SMTP test!',
      },
      {
        host: '127.0.0.1',
        port: smtpPort,
        username: 'mailer@taiyaridesk.in',
        password: 'secret-password',
        fromAddress: 'noreply@taiyaridesk.in',
        fromName: 'TaiyariDesk',
        configured: true,
        source: 'database',
      }
    );
    assert.equal(mailRes.ok, true);
    assert.equal(mailRes.status, 'sent');
    assert.ok(receivedCommands.some((c) => c.startsWith('AUTH PLAIN')));
    assert.ok(receivedData.includes('=?UTF-8?B?'));

    const logsRes = await reqJson<{ logs: Array<{ status: string; category: string }> }>('/api/admin/email-logs', {
      token: adminToken,
    });
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.data.logs.some((l) => l.status === 'sent' && l.category === 'unit_test'));

    const studentForbidden = await reqJson('/api/admin/email-logs', { token: studentToken });
    assert.equal(studentForbidden.status, 403);
  } finally {
    mockSmtp.close();
  }
});

test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
