import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { getDb } from './db.ts';
import { createApiRouter } from './routes.ts';
import { createPhase2Router } from './phase2Routes.ts';
import { createPhase3Router } from './phase3Routes.ts';
import { createPhase4Router } from './phase4Routes.ts';
import { createPhase6Router } from './phase6Routes.ts';
import { createPhase7Router } from './phase7Routes.ts';

async function startTempServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdk-p7-'));
  process.env.DATABASE_PATH = path.join(tmpDir, 'test.db');
  process.env.ADMIN_BOOTSTRAP_EMAIL = 'admin-p7@taiyaridesk.in';
  process.env.ADMIN_BOOTSTRAP_PASSWORD = 'AdminPassword123!';

  getDb();

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', createApiRouter());
  app.use('/api', createPhase2Router());
  app.use('/api', createPhase3Router());
  app.use('/api', createPhase4Router());
  app.use('/api', createPhase6Router());
  app.use('/api', createPhase7Router());

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  return { server, base: `http://127.0.0.1:${addr.port}`, tmpDir };
}

async function reqJson<T = Record<string, unknown>>(
  base: string,
  method: string,
  url: string,
  opts: { token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

test('Phase 7 APIs: Exam Arena, Rank Predictor, Leaderboards, AI Validation, and Instructor Payouts', async () => {
  const { server, base, tmpDir } = await startTempServer();
  try {
    // 1. Sign in bootstrap Admin
    const adminLogin = await reqJson<{ token: string }>(base, 'POST', '/api/auth/login', {
      body: { email: 'admin-p7@taiyaridesk.in', password: 'AdminPassword123!' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.data.token;

    // 2. Register Student
    const stuReg = await reqJson<{ token: string; user: { id: number } }>(base, 'POST', '/api/auth/register', {
      body: {
        name: 'Aarav Ranchi',
        email: 'aarav-p7@example.com',
        password: 'StudentPassword123!',
      },
    });
    assert.equal(stuReg.status, 201);
    const stuToken = stuReg.data.token;

    // 3. Public Arena battles list includes seeded battles
    const battlesRes = await reqJson<{ battles: Array<{ id: number; test_id: number; ends_at: string; phase: string; access_tier: string; question_count: number; max_participants: number; remaining_slots: number }> }>(
      base,
      'GET',
      '/api/public/arena/battles',
      { token: stuToken }
    );
    assert.equal(battlesRes.status, 200);
    assert.ok(battlesRes.data.battles.length >= 3);

    const liveFree = battlesRes.data.battles.find((b) => b.phase === 'live' && b.access_tier === 'free_weekly');
    assert.ok(liveFree, 'Expected a free live battle');

    // 4. Register & start free live battle
    const regFree = await reqJson(base, 'POST', `/api/student/arena/battles/${liveFree.id}/register`, {
      token: stuToken,
    });
    assert.equal(regFree.status, 200);

    const db = getDb();
    db.prepare('UPDATE live_battles SET max_participants = 1 WHERE id = ?').run(liveFree.id);
    const duplicateRegistration = await reqJson(base, 'POST', `/api/student/arena/battles/${liveFree.id}/register`, {
      token: stuToken,
    });
    assert.equal(duplicateRegistration.status, 200);

    const secondStudent = await reqJson<{ token: string }> (base, 'POST', '/api/auth/register', {
      body: { name: 'Second Student', email: 'second-p7@example.com', password: 'StudentPassword123!' },
    });
    assert.equal(secondStudent.status, 201);
    const fullBattleRegistration = await reqJson<{ code: string }>(
      base, 'POST', `/api/student/arena/battles/${liveFree.id}/register`, { token: secondStudent.data.token }
    );
    assert.equal(fullBattleRegistration.status, 409);
    assert.equal(fullBattleRegistration.data.code, 'BATTLE_FULL');

    const startFree = await reqJson<{ attemptId: number; deadline: string }>(base, 'POST', `/api/student/arena/battles/${liveFree.id}/start`, {
      token: stuToken,
    });
    assert.equal(startFree.status, 201);
    assert.ok(startFree.data.attemptId > 0);
    assert.ok(Date.parse(startFree.data.deadline) <= Date.parse(liveFree.ends_at));

    const resumedFree = await reqJson<{ attemptId: number; resumed?: boolean }>(
      base, 'POST', `/api/student/arena/battles/${liveFree.id}/start`, { token: stuToken }
    );
    assert.equal(resumedFree.status, 200);
    assert.equal(resumedFree.data.resumed, true);
    assert.equal(resumedFree.data.attemptId, startFree.data.attemptId);

    const invalidCapacity = await reqJson<{ error: string }>(base, 'POST', '/api/admin/arena/battles', {
      token: adminToken,
      body: {
        test_id: liveFree.test_id,
        title_en: 'Invalid capacity battle',
        starts_at: new Date(Date.now() - 60_000).toISOString(),
        ends_at: new Date(Date.now() + 600_000).toISOString(),
        max_participants: 1,
      },
    });
    assert.equal(invalidCapacity.status, 400);

    const secondBattle = await reqJson<{ id: number }>(base, 'POST', '/api/admin/arena/battles', {
      token: adminToken,
      body: {
        test_id: liveFree.test_id,
        title_en: 'Independent battle attempt',
        starts_at: new Date(Date.now() - 60_000).toISOString(),
        ends_at: new Date(Date.now() + 600_000).toISOString(),
        max_participants: 10,
      },
    });
    assert.equal(secondBattle.status, 201);
    const secondBattleStart = await reqJson<{ attemptId: number }>(
      base, 'POST', `/api/student/arena/battles/${secondBattle.data.id}/start`, { token: stuToken }
    );
    assert.equal(secondBattleStart.status, 201);
    assert.notEqual(secondBattleStart.data.attemptId, startFree.data.attemptId);

    db.prepare("UPDATE live_battles SET ends_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 1_000).toISOString(), secondBattle.data.id);
    const endedBattleStart = await reqJson<{ code: string }>(
      base, 'POST', `/api/student/arena/battles/${secondBattle.data.id}/start`, { token: stuToken }
    );
    assert.equal(endedBattleStart.status, 409);
    assert.equal(endedBattleStart.data.code, 'BATTLE_ENDED');

    const endedBattleRegister = await reqJson(
      base, 'POST', `/api/student/arena/battles/${secondBattle.data.id}/register`, { token: secondStudent.data.token }
    );
    assert.equal(endedBattleRegister.status, 409);

    // 5. Paid series battle blocks unenrolled student
    const paidBattle = battlesRes.data.battles.find((b) => b.access_tier === 'paid_series');
    if (paidBattle) {
      const blocked = await reqJson<{ code?: string }>(base, 'POST', `/api/student/arena/battles/${paidBattle.id}/start`, {
        token: stuToken,
      });
      assert.equal(blocked.status, 403);
      assert.equal(blocked.data.code, 'SERIES_ACCESS_REQUIRED');
    }

    // 6. Rank Predictor endpoint
    const predRes = await reqJson<{ prediction: { percentile: number; estimatedAir: number; curve: unknown[] } }>(
      base,
      'GET',
      `/api/public/arena/battles/${liveFree.id}/rank-predictor?score=16`
    );
    assert.equal(predRes.status, 200);
    assert.ok(predRes.data.prediction.percentile > 0);
    assert.equal(predRes.data.prediction.curve.length, 11);

    // 7. All-India & State Leaderboards + My XP
    const lbIndia = await reqJson<{ entries: Array<{ user_id: number; rank: number }> }>(
      base,
      'GET',
      '/api/public/arena/leaderboard?scope=india'
    );
    assert.equal(lbIndia.status, 200);
    assert.ok(lbIndia.data.entries.some((e) => e.user_id === stuReg.data.user.id));

    const myXp = await reqJson<{ totalXp: number; level: number; badges: unknown[] }>(
      base,
      'GET',
      '/api/student/arena/my-xp',
      { token: stuToken }
    );
    assert.equal(myXp.status, 200);
    assert.ok(myXp.data.totalXp >= 100); // Joined 1 live battle = 100 XP
    assert.equal(myXp.data.badges.length, 7);

    // 8. Admin AI PDF validation rejects fake PDF magic bytes & RBAC blocks student
    const stuBlocked = await reqJson(base, 'POST', '/api/admin/ai/extract-pdf-assets', {
      token: stuToken,
      body: { source_text: 'x'.repeat(80) },
    });
    assert.equal(stuBlocked.status, 403);

    const badPdf = await reqJson<{ error: string }>(base, 'POST', '/api/admin/ai/extract-pdf-assets', {
      token: adminToken,
      body: { pdf_base64: Buffer.from('not a pdf').toString('base64') },
    });
    assert.equal(badPdf.status, 400);
    assert.ok(badPdf.data.error.toLowerCase().includes('pdf'));

    // 9. Admin saves extracted flashcards + questions cleanly
    const decksRes = await reqJson<{ decks: Array<{ id: number }> }>(base, 'GET', '/api/public/flashcards/decks');
    const saveCards = await reqJson<{ saved: number }>(base, 'POST', '/api/admin/ai/save-extracted-flashcards', {
      token: adminToken,
      body: {
        deck_id: decksRes.data.decks[0]?.id,
        new_deck_title: decksRes.data.decks[0] ? undefined : 'Test Deck',
        flashcards: [{ front_en: 'SI unit of force?', front_hi: 'बल का SI मात्रक?', back_en: 'Newton', back_hi: 'न्यूटन', tag: 'Physics' }],
      },
    });
    assert.equal(saveCards.status, 201);
    assert.equal(saveCards.data.saved, 1);

    // 10. Instructor Payouts RBAC, share update, CSV export safety
    const stuPayoutBlocked = await reqJson(base, 'GET', '/api/instructor/payouts', { token: stuToken });
    assert.equal(stuPayoutBlocked.status, 403);

    const adminPayouts = await reqJson<{ instructors: Array<{ profile: { user_id: number } }> }>(
      base,
      'GET',
      '/api/admin/finance/instructor-payouts',
      { token: adminToken }
    );
    assert.equal(adminPayouts.status, 200);

    const shareRes = await reqJson<{ revenue_share_percent: number }>(
      base,
      'PATCH',
      `/api/admin/finance/instructor-payouts/${adminLogin ? 1 : 1}/share`,
      { token: adminToken, body: { revenue_share_percent: 65 } }
    );
    assert.equal(shareRes.status, 200);
    assert.equal(shareRes.data.revenue_share_percent, 65);

    const csvRes = await fetch(`${base}/api/admin/finance/instructor-payouts/export.csv`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.startsWith('ID,Instructor,Email,'));
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
