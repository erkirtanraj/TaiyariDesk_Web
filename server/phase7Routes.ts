import crypto from 'node:crypto';
import express from 'express';
import { getDb, logAudit, sqliteRateLimitStore } from './db.ts';
import { createPersistentRateLimiter } from './security.ts';
import { computeQuestionContentHash } from './examEngine.ts';
import { extractStudyAssetsFromContentWithAi } from './geminiService.ts';
import { generateReferralCode } from './paymentEngine.ts';
import {
  computeInstructorShareSplit,
  computeRankPrediction,
  computeXpAndBadges,
  getBattlePhase,
  sanitizeCsvCell,
} from './phase7Engine.ts';
import {
  getClientIp,
  requireAuth,
  requirePermission,
  resolveBearerUser,
  type AuthedRequest,
} from './routes.ts';

function isGlobalAdmin(user: AuthedRequest['user']): boolean {
  if (!user) return false;
  return (
    user.roles.includes('super_admin') ||
    user.roles.includes('admin') ||
    (user.permissions.includes('dashboard.view') && !user.roles.includes('instructor'))
  );
}

function isInstructorOrAdmin(user: AuthedRequest['user']): boolean {
  if (!user) return false;
  return isGlobalAdmin(user) || user.roles.includes('instructor') || user.permissions.includes('lms.instructor');
}

function hasPaidSeriesAccess(
  db: ReturnType<typeof getDb>,
  userId: number,
  testSeriesId: number | null
): boolean {
  if (!testSeriesId) return true;
  const nowIso = new Date().toISOString();
  const ent = db
    .prepare(
      `SELECT id FROM user_product_entitlements
       WHERE user_id = ? AND product_type = 'test_series' AND product_id = ?
         AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)
       LIMIT 1`
    )
    .get(userId, testSeriesId, nowIso);
  if (ent) return true;

  const subs = db
    .prepare(
      `SELECT p.includes_all_test_series, p.included_test_series_ids_json
       FROM subscriptions s
       INNER JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active' AND s.expires_at > ?`
    )
    .all(userId, nowIso) as Array<{ includes_all_test_series: number; included_test_series_ids_json: string }>;

  for (const sub of subs) {
    if (sub.includes_all_test_series === 1) return true;
    try {
      const ids = JSON.parse(sub.included_test_series_ids_json || '[]') as number[];
      if (ids.map(Number).includes(testSeriesId)) return true;
    } catch {
      // ignore malformed JSON
    }
  }
  return false;
}

function computeStreakDays(db: ReturnType<typeof getDb>, userId: number): number {
  const rows = db
    .prepare(
      `SELECT activity_date FROM student_study_activity
       WHERE user_id = ? AND (minutes_studied > 0 OR questions_practiced > 0 OR quizzes_completed > 0 OR lessons_completed > 0)
       ORDER BY activity_date DESC LIMIT 60`
    )
    .all(userId) as Array<{ activity_date: string }>;
  if (rows.length === 0) return 0;

  const dateSet = new Set(rows.map((r) => String(r.activity_date)));
  const cursor = new Date();
  let streak = 0;
  for (let i = 0; i < 60; i++) {
    const key = cursor.toISOString().slice(0, 10);
    if (dateSet.has(key)) {
      streak++;
    } else if (i === 0) {
      // Allow today to not be logged yet if yesterday was active
    } else {
      break;
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

function computeUserXpSnapshot(db: ReturnType<typeof getDb>, userId: number) {
  const resAgg = db
    .prepare(
      `SELECT COUNT(*) as attempts,
              SUM(CASE WHEN passed = 1 THEN 1 ELSE 0 END) as passed_attempts,
              MAX(accuracy) as best_accuracy,
              AVG(accuracy) as avg_accuracy
       FROM test_results WHERE user_id = ?`
    )
    .get(userId) as { attempts: number; passed_attempts: number | null; best_accuracy: number | null; avg_accuracy: number | null };

  const battlesJoined = (
    db
      .prepare('SELECT COUNT(DISTINCT battle_id) as c FROM live_battle_registrations WHERE user_id = ?')
      .get(userId) as { c: number }
  ).c;

  const doubtAgg = db
    .prepare(
      `SELECT COUNT(*) as answered,
              SUM(CASE WHEN is_instructor_verified = 1 OR is_accepted = 1 THEN 1 ELSE 0 END) as verified
       FROM community_doubt_answers WHERE author_id = ?`
    )
    .get(userId) as { answered: number; verified: number | null };

  const flashcardsReviewed = (
    db.prepare('SELECT COUNT(*) as c FROM flashcard_progress WHERE user_id = ?').get(userId) as { c: number }
  ).c;

  const streakDays = computeStreakDays(db, userId);

  const summary = computeXpAndBadges({
    attempts: Number(resAgg.attempts || 0),
    passedAttempts: Number(resAgg.passed_attempts || 0),
    bestAccuracy: Number(resAgg.best_accuracy || 0),
    battlesJoined: Number(battlesJoined || 0),
    streakDays,
    doubtsAnswered: Number(doubtAgg.answered || 0),
    verifiedAnswers: Number(doubtAgg.verified || 0),
    flashcardsReviewed: Number(flashcardsReviewed || 0),
  });

  return {
    ...summary,
    attempts: Number(resAgg.attempts || 0),
    battlesJoined: Number(battlesJoined || 0),
    streakDays,
    avgAccuracy: Number((resAgg.avg_accuracy || 0).toFixed(1)),
  };
}

function computeInstructorEarningsSummary(db: ReturnType<typeof getDb>, instructorUserId: number) {
  const profileRow = db
    .prepare(
      `SELECT u.id as user_id, u.name, u.email,
              COALESCE(p.revenue_share_percent, 60) as revenue_share_percent,
              COALESCE(p.payout_method, 'upi') as payout_method,
              COALESCE(p.payout_handle, '') as payout_handle,
              COALESCE(p.account_holder_name, u.name) as account_holder_name
       FROM users u
       LEFT JOIN instructor_payout_profiles p ON p.user_id = u.id
       WHERE u.id = ?`
    )
    .get(instructorUserId) as {
    user_id: number;
    name: string;
    email: string;
    revenue_share_percent: number;
    payout_method: string;
    payout_handle: string;
    account_holder_name: string;
  } | undefined;

  if (!profileRow) return null;

  const courses = db
    .prepare(
      `SELECT c.id, c.slug, c.title_en, c.title_hi,
              (SELECT COUNT(*) FROM course_enrollments e WHERE e.course_id = c.id AND e.status = 'active') as enrolled_count,
              COALESCE(SUM(CASE WHEN o.status IN ('paid', 'partially_refunded', 'refunded') THEN oi.final_paise ELSE 0 END), 0) as gross_paise,
              COALESCE(SUM(CASE WHEN o.status IN ('partially_refunded', 'refunded') THEN MIN(oi.final_paise, o.refunded_paise) ELSE 0 END), 0) as refunded_paise,
              COUNT(DISTINCT CASE WHEN o.status IN ('paid', 'partially_refunded') THEN o.id END) as paid_orders
       FROM courses c
       LEFT JOIN order_items oi ON oi.product_type = 'course' AND oi.product_id = c.id
       LEFT JOIN orders o ON o.id = oi.order_id
       WHERE c.instructor_user_id = ?
       GROUP BY c.id
       ORDER BY gross_paise DESC, enrolled_count DESC`
    )
    .all(instructorUserId) as Array<{
    id: number;
    slug: string;
    title_en: string;
    title_hi: string;
    enrolled_count: number;
    gross_paise: number;
    refunded_paise: number;
    paid_orders: number;
  }>;

  let grossTotal = 0;
  let refundedTotal = 0;
  const courseBreakdown = courses.map((c) => {
    const split = computeInstructorShareSplit({
      grossPaise: Number(c.gross_paise || 0),
      refundedPaise: Number(c.refunded_paise || 0),
      sharePercent: Number(profileRow.revenue_share_percent || 60),
    });
    grossTotal += split.grossPaise;
    refundedTotal += split.refundedPaise;
    return {
      ...c,
      ...split,
    };
  });

  const totals = computeInstructorShareSplit({
    grossPaise: grossTotal,
    refundedPaise: refundedTotal,
    sharePercent: Number(profileRow.revenue_share_percent || 60),
  });

  const payouts = db
    .prepare(
      `SELECT id, period_label, gross_revenue_paise, net_revenue_paise, share_percent, requested_paise,
              status, payout_method, payout_handle, reference_note, requested_at, paid_at
       FROM instructor_payouts
       WHERE instructor_user_id = ?
       ORDER BY requested_at DESC, id DESC`
    )
    .all(instructorUserId) as Array<{
    id: number;
    period_label: string;
    gross_revenue_paise: number;
    net_revenue_paise: number;
    share_percent: number;
    requested_paise: number;
    status: string;
    payout_method: string;
    payout_handle: string;
    reference_note: string;
    requested_at: string;
    paid_at: string | null;
  }>;

  const paidOutPaise = payouts
    .filter((p) => p.status === 'paid')
    .reduce((acc, p) => acc + Number(p.requested_paise || 0), 0);
  const pendingReservedPaise = payouts
    .filter((p) => p.status === 'pending' || p.status === 'approved')
    .reduce((acc, p) => acc + Number(p.requested_paise || 0), 0);

  const availablePaise = Math.max(0, totals.instructorSharePaise - paidOutPaise - pendingReservedPaise);

  return {
    profile: profileRow,
    totals: {
      ...totals,
      paidOutPaise,
      pendingReservedPaise,
      availablePaise,
      totalEnrollments: courses.reduce((acc, c) => acc + Number(c.enrolled_count || 0), 0),
    },
    courseBreakdown,
    payouts,
  };
}

export function createPhase7Router() {
  const router = express.Router();

  // ===========================================================================
  // 1. EXAM ARENA: SCHEDULED LIVE MOCK BATTLES & RANK PREDICTOR
  // ===========================================================================

  router.get('/public/arena/battles', (req, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const examIdFilter = req.query.exam_id ? Number(req.query.exam_id) : 0;

    const whereSql = examIdFilter > 0 ? 'WHERE lb.exam_id = ?' : '';
    const args = examIdFilter > 0 ? [examIdFilter] : [];

    const rows = db
      .prepare(
        `SELECT lb.*,
                t.duration_seconds, t.total_marks, t.passing_marks, t.slug as test_slug,
                ts.slug as series_slug, ts.title_en as series_title_en, ts.title_hi as series_title_hi,
                e.name_en as exam_name_en, e.name_hi as exam_name_hi,
                (SELECT COUNT(*) FROM test_questions tq WHERE tq.test_id = lb.test_id) as question_count,
                (SELECT COUNT(*) FROM live_battle_registrations lbr WHERE lbr.battle_id = lb.id) as registered_count,
                (SELECT COUNT(*) FROM test_results tr WHERE tr.test_id = lb.test_id) as attempt_count
         FROM live_battles lb
         INNER JOIN tests t ON t.id = lb.test_id
         LEFT JOIN test_series ts ON ts.id = lb.test_series_id
         LEFT JOIN exams e ON e.id = lb.exam_id
         ${whereSql}
         ORDER BY lb.is_featured DESC, lb.starts_at ASC`
      )
      .all(...args) as Array<Record<string, unknown>>;

    const battles = rows.map((row) => {
      const battleId = Number(row.id);
      const timing = getBattlePhase(String(row.starts_at), String(row.ends_at));
      const isFreeWeekly = String(row.access_tier) === 'free_weekly';
      const seriesId = row.test_series_id ? Number(row.test_series_id) : null;

      let isRegistered = false;
      let hasAccess = isFreeWeekly;
      let myAttemptId: number | null = null;
      let myResult: { final_score: number; max_marks: number; accuracy: number; attempt_id: number } | null = null;

      if (user) {
        const reg = db
          .prepare('SELECT attempt_id FROM live_battle_registrations WHERE battle_id = ? AND user_id = ?')
          .get(battleId, user.id) as { attempt_id: number | null } | undefined;
        if (reg) {
          isRegistered = true;
          myAttemptId = reg.attempt_id ? Number(reg.attempt_id) : null;
        }
        hasAccess = isFreeWeekly || isGlobalAdmin(user) || hasPaidSeriesAccess(db, user.id, seriesId);

        const lastRes = db
          .prepare(
            `SELECT attempt_id, final_score, max_marks, accuracy
             FROM test_results WHERE user_id = ? AND test_id = ?
             ORDER BY created_at DESC LIMIT 1`
          )
          .get(user.id, Number(row.test_id)) as
          | { attempt_id: number; final_score: number; max_marks: number; accuracy: number }
          | undefined;
        if (lastRes) myResult = lastRes;
      }

      return {
        ...row,
        phase: timing.phase,
        secondsUntilStart: timing.secondsUntilStart,
        secondsUntilEnd: timing.secondsUntilEnd,
        total_display_participants: Number(row.estimated_participants || 0) + Number(row.registered_count || 0),
        remaining_slots: Math.max(0, Number(row.max_participants || 500) - Number(row.registered_count || 0)),
        is_registered: isRegistered,
        has_access: hasAccess,
        my_attempt_id: myAttemptId,
        my_result: myResult,
      };
    });

    const exams = db
      .prepare('SELECT id, name_en, name_hi FROM exams WHERE is_active = 1 ORDER BY is_popular DESC, name_en ASC LIMIT 20')
      .all();

    return res.json({ battles, exams });
  });

  router.post('/student/arena/battles/:id/register', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const battleId = Number(req.params.id);
    if (!Number.isSafeInteger(battleId) || battleId <= 0) return res.status(400).json({ error: 'Invalid battle id.' });
    const battle = db
      .prepare('SELECT id, title_en, access_tier, test_series_id, starts_at, ends_at, max_participants FROM live_battles WHERE id = ?')
      .get(battleId) as {
        id: number; title_en: string; access_tier: string; test_series_id: number | null;
        starts_at: string; ends_at: string; max_participants: number;
      } | undefined;
    if (!battle) return res.status(404).json({ error: 'Live battle not found.' });
    if (getBattlePhase(battle.starts_at, battle.ends_at).phase === 'ended') {
      return res.status(409).json({ error: 'Registration for this battle has closed.' });
    }

    const isFreeWeekly = battle.access_tier === 'free_weekly';
    if (!isFreeWeekly && !isGlobalAdmin(req.user) && !hasPaidSeriesAccess(db, req.user!.id, battle.test_series_id)) {
      return res.status(403).json({
        error: 'This championship battle requires enrollment in the linked Test Series or an All-Access Pass.',
        code: 'SERIES_ACCESS_REQUIRED',
      });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = db.prepare('SELECT id FROM live_battle_registrations WHERE battle_id = ? AND user_id = ?')
        .get(battleId, req.user!.id);
      if (existing) {
        db.exec('COMMIT');
        return res.json({ ok: true, registered: true, already_registered: true });
      }
      const registeredCount = (db.prepare('SELECT COUNT(*) AS count FROM live_battle_registrations WHERE battle_id = ?')
        .get(battleId) as { count: number }).count;
      const capacity = Math.max(1, Number(battle.max_participants) || 500);
      if (registeredCount >= capacity) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'This live battle has reached its participant limit.', code: 'BATTLE_FULL', capacity });
      }
      db.prepare(
        `INSERT INTO live_battle_registrations (battle_id, user_id, reminder_enabled)
         VALUES (?, ?, 1)`
      ).run(battleId, req.user!.id);
      db.exec('COMMIT');
      return res.json({ ok: true, registered: true, already_registered: false, remaining_slots: Math.max(0, capacity - registeredCount - 1) });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw err;
    }
  });

  router.post('/student/arena/battles/:id/start', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const battleId = Number(req.params.id);
    if (!Number.isSafeInteger(battleId) || battleId <= 0) return res.status(400).json({ error: 'Invalid battle id.' });
    const battle = db
      .prepare(
        `SELECT lb.*, t.duration_seconds, t.scoring_rule_version_id
         FROM live_battles lb
         INNER JOIN tests t ON t.id = lb.test_id
         WHERE lb.id = ?`
      )
      .get(battleId) as {
        id: number; test_id: number; test_series_id: number | null; access_tier: string;
        starts_at: string; ends_at: string; duration_seconds: number; scoring_rule_version_id: number;
        max_participants: number;
      } | undefined;
    if (!battle) return res.status(404).json({ error: 'Live battle not found.' });

    const timing = getBattlePhase(battle.starts_at, battle.ends_at);
    if (timing.phase !== 'live') {
      return res.status(409).json({
        error: timing.phase === 'upcoming' ? 'This live battle has not started yet.' : 'This live battle has ended.',
        code: timing.phase === 'upcoming' ? 'BATTLE_NOT_STARTED' : 'BATTLE_ENDED',
      });
    }

    const isFreeWeekly = battle.access_tier === 'free_weekly';
    if (!isFreeWeekly && !isGlobalAdmin(req.user) && !hasPaidSeriesAccess(db, req.user!.id, battle.test_series_id)) {
      return res.status(403).json({
        error: 'Unlock the linked Test Series or All-Access Pass to enter this championship round.',
        code: 'SERIES_ACCESS_REQUIRED',
      });
    }

    const qRows = db
      .prepare('SELECT question_id FROM test_questions WHERE test_id = ? ORDER BY sort_order ASC, id ASC')
      .all(battle.test_id) as Array<{ question_id: number }>;
    if (qRows.length === 0) return res.status(400).json({ error: 'This live battle has no published questions configured yet.' });

    db.exec('BEGIN IMMEDIATE');
    try {
      let registration = db.prepare(
        'SELECT id, attempt_id FROM live_battle_registrations WHERE battle_id = ? AND user_id = ?'
      ).get(battleId, req.user!.id) as { id: number; attempt_id: number | null } | undefined;
      if (!registration) {
        const registeredCount = (db.prepare('SELECT COUNT(*) AS count FROM live_battle_registrations WHERE battle_id = ?')
          .get(battleId) as { count: number }).count;
        const capacity = Math.max(1, Number(battle.max_participants) || 500);
        if (registeredCount >= capacity) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'This live battle has reached its participant limit.', code: 'BATTLE_FULL', capacity });
        }
        const inserted = db.prepare(
          'INSERT INTO live_battle_registrations (battle_id, user_id, reminder_enabled) VALUES (?, ?, 1)'
        ).run(battleId, req.user!.id);
        registration = { id: Number(inserted.lastInsertRowid), attempt_id: null };
      }

      if (registration.attempt_id) {
        const prior = db.prepare('SELECT id, status FROM test_attempts WHERE id = ? AND user_id = ? AND test_id = ?')
          .get(registration.attempt_id, req.user!.id, battle.test_id) as { id: number; status: string } | undefined;
        if (prior?.status === 'in_progress') {
          db.exec('COMMIT');
          return res.status(200).json({ attemptId: prior.id, testId: battle.test_id, resumed: true });
        }
        if (prior) {
          db.exec('ROLLBACK');
          return res.status(409).json({ error: 'You have already completed or expired this battle attempt.', code: 'BATTLE_ATTEMPT_USED' });
        }
      }

      const attemptCount = (
        db.prepare('SELECT COUNT(*) AS c FROM test_attempts WHERE test_id = ? AND user_id = ?')
          .get(battle.test_id, req.user!.id) as { c: number }
      ).c;
      const now = new Date();
      const battleEndMs = Date.parse(battle.ends_at);
      const remainingBattleSeconds = Math.max(1, Math.floor((battleEndMs - now.getTime()) / 1000));
      const durationSeconds = Math.max(1, Math.min(Number(battle.duration_seconds) || 1800, remainingBattleSeconds));
      const deadline = new Date(now.getTime() + durationSeconds * 1000);
      const qOrder = JSON.stringify(qRows.map((q) => q.question_id));
      const key = `battle-${battleId}-${req.user!.id}-${crypto.randomBytes(16).toString('hex')}`;
      const ins = db.prepare(
        `INSERT INTO test_attempts (
           test_id, user_id, scoring_rule_version_id, attempt_number,
           started_at, server_deadline_at, status, question_order_json, idempotency_key
         ) VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?)`
      ).run(
        battle.test_id, req.user!.id, Number(battle.scoring_rule_version_id || 1),
        attemptCount + 1, now.toISOString(), deadline.toISOString(), qOrder, key
      );
      const attemptId = Number(ins.lastInsertRowid);
      db.prepare('UPDATE live_battle_registrations SET attempt_id = ? WHERE id = ?')
        .run(attemptId, registration.id);
      db.exec('COMMIT');
      return res.status(201).json({ attemptId, testId: battle.test_id, deadline: deadline.toISOString() });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw err;
    }
  });

  router.get('/public/arena/battles/:id/rank-predictor', (req, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const battleId = Number(req.params.id);
    const battle = db
      .prepare(
        `SELECT lb.id, lb.title_en, lb.title_hi, lb.test_id, lb.difficulty, lb.estimated_participants,
                t.total_marks
         FROM live_battles lb
         INNER JOIN tests t ON t.id = lb.test_id
         WHERE lb.id = ?`
      )
      .get(battleId) as {
      id: number;
      title_en: string;
      title_hi: string;
      test_id: number;
      difficulty: string;
      estimated_participants: number;
      total_marks: number;
    } | undefined;
    if (!battle) return res.status(404).json({ error: 'Live battle not found.' });

    const scoreRows = db
      .prepare(
        `SELECT tr.final_score, tr.accuracy, tr.time_taken_seconds, tr.user_id,
                u.name as student_name, COALESCE(sp.state, '') as state
         FROM test_results tr
         INNER JOIN users u ON u.id = tr.user_id
         LEFT JOIN student_profiles sp ON sp.user_id = tr.user_id
         WHERE tr.test_id = ?
         ORDER BY tr.final_score DESC, tr.time_taken_seconds ASC
         LIMIT 50`
      )
      .all(battle.test_id) as Array<{
      final_score: number;
      accuracy: number;
      time_taken_seconds: number;
      user_id: number;
      student_name: string;
      state: string;
    }>;

    const maxMarks = Math.max(1, Number(battle.total_marks || 100));
    const myBest = user ? scoreRows.find((r) => r.user_id === user.id) : undefined;
    const requestedScore =
      req.query.score !== undefined && req.query.score !== ''
        ? Number(req.query.score)
        : myBest
        ? Number(myBest.final_score)
        : Number((maxMarks * 0.65).toFixed(1));

    const prediction = computeRankPrediction({
      score: Number.isFinite(requestedScore) ? requestedScore : maxMarks * 0.65,
      maxMarks,
      actualScores: scoreRows.map((r) => Number(r.final_score)),
      totalParticipants: Math.max(scoreRows.length, Number(battle.estimated_participants || 240)),
      difficulty: battle.difficulty,
    });

    const topFinishers = scoreRows.slice(0, 10).map((r, i) => ({
      rank: i + 1,
      student_name: r.student_name,
      state: r.state || 'India',
      score: Number(r.final_score),
      accuracy: Number(r.accuracy),
      time_taken_seconds: Number(r.time_taken_seconds),
      is_me: user ? r.user_id === user.id : false,
    }));

    return res.json({
      battle: {
        id: battle.id,
        title_en: battle.title_en,
        title_hi: battle.title_hi,
        max_marks: maxMarks,
        difficulty: battle.difficulty,
      },
      prediction,
      topFinishers,
    });
  });

  // ===========================================================================
  // 2. ALL-INDIA & STATE-WISE LEADERBOARDS + XP & BADGES
  // ===========================================================================

  router.get('/public/arena/leaderboard', (req, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const scope = String(req.query.scope || 'india').toLowerCase() === 'state' ? 'state' : 'india';
    const stateFilter = String(req.query.state || '').trim();
    const examFilter = req.query.exam_id ? Number(req.query.exam_id) : 0;
    const period = String(req.query.period || 'all').toLowerCase();

    const dateClause =
      period === 'week'
        ? "AND datetime(tr.created_at) >= datetime('now', '-7 days')"
        : period === 'month'
        ? "AND datetime(tr.created_at) >= datetime('now', '-30 days')"
        : '';

    const students = db
      .prepare(
        `SELECT u.id, u.name,
                COALESCE(NULLIF(TRIM(sp.state), ''), 'Jharkhand') as state,
                sp.target_exam_id,
                e.name_en as target_exam_name
         FROM users u
         INNER JOIN user_roles ur ON ur.user_id = u.id
         INNER JOIN roles r ON r.id = ur.role_id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         LEFT JOIN exams e ON e.id = sp.target_exam_id
         WHERE r.slug = 'student' AND u.status = 'active'
         GROUP BY u.id
         LIMIT 250`
      )
      .all() as Array<{
      id: number;
      name: string;
      state: string;
      target_exam_id: number | null;
      target_exam_name: string | null;
    }>;

    const statesSet = new Set<string>(['Jharkhand', 'Bihar', 'Uttar Pradesh', 'Madhya Pradesh', 'Delhi', 'Rajasthan']);
    for (const s of students) {
      if (s.state) statesSet.add(s.state);
    }

    let myState = '';
    if (user) {
      const sp = db.prepare('SELECT state FROM student_profiles WHERE user_id = ?').get(user.id) as
        | { state: string }
        | undefined;
      myState = (sp?.state || '').trim();
    }
    const effectiveState = stateFilter || myState || 'Jharkhand';

    const filteredStudents = students.filter((s) => {
      if (scope === 'state' && s.state.toLowerCase() !== effectiveState.toLowerCase()) return false;
      if (examFilter > 0 && Number(s.target_exam_id) !== examFilter) return false;
      return true;
    });

    // Constant-query bulk aggregation (eliminates N+1 per-student queries)
    const testAggRows = db
      .prepare(
        `SELECT user_id,
                COUNT(*) as attempts,
                SUM(CASE WHEN passed = 1 THEN 1 ELSE 0 END) as passed_attempts,
                MAX(accuracy) as best_accuracy,
                AVG(accuracy) as avg_accuracy
         FROM test_results
         GROUP BY user_id`
      )
      .all() as Array<{
      user_id: number;
      attempts: number;
      passed_attempts: number | null;
      best_accuracy: number | null;
      avg_accuracy: number | null;
    }>;
    const testAggMap = new Map(testAggRows.map((r) => [Number(r.user_id), r]));

    const periodAggRows = dateClause
      ? (db
          .prepare(
            `SELECT tr.user_id, COUNT(*) as c, AVG(tr.accuracy) as acc
             FROM test_results tr
             WHERE 1=1 ${dateClause}
             GROUP BY tr.user_id`
          )
          .all() as Array<{ user_id: number; c: number; acc: number | null }>)
      : [];
    const periodAggMap = new Map(periodAggRows.map((r) => [Number(r.user_id), r]));

    const battleRows = db
      .prepare('SELECT user_id, COUNT(DISTINCT battle_id) as c FROM live_battle_registrations GROUP BY user_id')
      .all() as Array<{ user_id: number; c: number }>;
    const battleMap = new Map(battleRows.map((r) => [Number(r.user_id), Number(r.c || 0)]));

    const doubtRows = db
      .prepare(
        `SELECT author_id as user_id,
                COUNT(*) as answered,
                SUM(CASE WHEN is_instructor_verified = 1 OR is_accepted = 1 THEN 1 ELSE 0 END) as verified
         FROM community_doubt_answers
         GROUP BY author_id`
      )
      .all() as Array<{ user_id: number; answered: number; verified: number | null }>;
    const doubtMap = new Map(doubtRows.map((r) => [Number(r.user_id), r]));

    const cardRows = db
      .prepare('SELECT user_id, COUNT(*) as c FROM flashcard_progress GROUP BY user_id')
      .all() as Array<{ user_id: number; c: number }>;
    const cardMap = new Map(cardRows.map((r) => [Number(r.user_id), Number(r.c || 0)]));

    const recentActivityRows = db
      .prepare(
        `SELECT user_id, activity_date FROM student_study_activity
         WHERE activity_date >= date('now', '-60 days')
           AND (minutes_studied > 0 OR questions_practiced > 0 OR quizzes_completed > 0 OR lessons_completed > 0)
         ORDER BY user_id ASC, activity_date DESC`
      )
      .all() as Array<{ user_id: number; activity_date: string }>;
    const activityDatesByUser = new Map<number, Set<string>>();
    for (const ar of recentActivityRows) {
      const uid = Number(ar.user_id);
      let set = activityDatesByUser.get(uid);
      if (!set) {
        set = new Set<string>();
        activityDatesByUser.set(uid, set);
      }
      set.add(String(ar.activity_date));
    }
    const computeStreakFromSet = (dateSet?: Set<string>): number => {
      if (!dateSet || dateSet.size === 0) return 0;
      const cursor = new Date();
      let streak = 0;
      for (let i = 0; i < 60; i++) {
        const key = cursor.toISOString().slice(0, 10);
        if (dateSet.has(key)) {
          streak++;
        } else if (i === 0) {
          // Allow today to not be logged yet if yesterday was active
        } else {
          break;
        }
        cursor.setUTCDate(cursor.getUTCDate() - 1);
      }
      return streak;
    };

    const rankedAll = filteredStudents
      .map((s) => {
        const t = testAggMap.get(s.id);
        const d = doubtMap.get(s.id);
        const battlesJoined = battleMap.get(s.id) || 0;
        const flashcardsReviewed = cardMap.get(s.id) || 0;
        const streakDays = computeStreakFromSet(activityDatesByUser.get(s.id));
        const attempts = Number(t?.attempts || 0);
        const avgAccuracy = Number((t?.avg_accuracy || 0).toFixed(1));
        const snap = computeXpAndBadges({
          attempts,
          passedAttempts: Number(t?.passed_attempts || 0),
          bestAccuracy: Number(t?.best_accuracy || 0),
          battlesJoined,
          streakDays,
          doubtsAnswered: Number(d?.answered || 0),
          verifiedAnswers: Number(d?.verified || 0),
          flashcardsReviewed,
        });
        const periodStats = periodAggMap.get(s.id);
        const periodXp = periodStats ? Number(periodStats.c || 0) * 65 : 0;
        return {
          user_id: s.id,
          name: s.name,
          state: s.state,
          target_exam_name: s.target_exam_name || 'Competitive Exams',
          xp: period === 'all' ? snap.totalXp : periodXp,
          level: snap.level,
          attempts,
          battles_joined: battlesJoined,
          streak_days: streakDays,
          avg_accuracy: periodStats && periodStats.acc !== null ? Number(periodStats.acc.toFixed(1)) : avgAccuracy,
          badges_earned: snap.badges.filter((b) => b.earned).length,
          is_me: user ? s.id === user.id : false,
        };
      })
      .sort((a, b) => b.xp - a.xp || b.avg_accuracy - a.avg_accuracy || b.streak_days - a.streak_days)
      .map((entry, idx) => ({ ...entry, rank: idx + 1 }));

    const myStanding = user ? rankedAll.find((r) => r.user_id === user.id) || null : null;

    return res.json({
      scope,
      activeState: scope === 'state' ? effectiveState : null,
      period,
      states: Array.from(statesSet).sort(),
      entries: rankedAll.slice(0, 50),
      myStanding,
      totalRanked: rankedAll.length,
    });
  });

  router.get('/student/arena/my-xp', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const xp = computeUserXpSnapshot(db, userId);

    const wallet = db.prepare('SELECT balance_paise FROM wallets WHERE user_id = ?').get(userId) as
      | { balance_paise: number }
      | undefined;
    const walletEnabled =
      ((db.prepare("SELECT setting_value FROM settings WHERE setting_key = 'wallet_enabled'").get() as { setting_value: string } | undefined)
        ?.setting_value || '0') === '1';
    const refRewardPaise = Number(
      (db.prepare("SELECT setting_value FROM settings WHERE setting_key = 'referral_reward_paise'").get() as { setting_value: string } | undefined)
        ?.setting_value || 10000
    );
    const refCode = generateReferralCode(req.user!.name, userId);
    const referralCount = (
      db.prepare('SELECT COUNT(*) as c FROM referrals WHERE referrer_user_id = ?').get(userId) as { c: number }
    ).c;

    return res.json({
      ...xp,
      wallet: {
        enabled: walletEnabled,
        balance_paise: Number(wallet?.balance_paise || 0),
      },
      referral: {
        code: refCode,
        reward_paise: refRewardPaise,
        total_referrals: Number(referralCount || 0),
      },
    });
  });

  // ===========================================================================
  // 3. ADMIN LIVE BATTLE SCHEDULER
  // ===========================================================================

  router.get('/admin/arena/battles', requirePermission(['tests.manage', 'dashboard.view']), (_req, res) => {
    const db = getDb();
    const battles = db
      .prepare(
        `SELECT lb.*, t.title_en as test_title_en, e.name_en as exam_name_en, ts.title_en as series_title_en,
                (SELECT COUNT(*) FROM live_battle_registrations lbr WHERE lbr.battle_id = lb.id) as registered_count
         FROM live_battles lb
         INNER JOIN tests t ON t.id = lb.test_id
         LEFT JOIN exams e ON e.id = lb.exam_id
         LEFT JOIN test_series ts ON ts.id = lb.test_series_id
         ORDER BY lb.starts_at DESC`
      )
      .all();
    const tests = db
      .prepare(
        `SELECT id, title_en, exam_id, test_series_id FROM tests
         WHERE is_published = 1 AND test_type != 'custom_drill'
         ORDER BY id DESC LIMIT 100`
      )
      .all();
    return res.json({ battles, tests });
  });

  router.post('/admin/arena/battles', requirePermission(['tests.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    const testId = Number(req.body?.test_id);
    const titleEn = String(req.body?.title_en || '').trim().slice(0, 140);
    const titleHi = String(req.body?.title_hi || titleEn).trim().slice(0, 140);
    const descEn = String(req.body?.description_en || '').trim().slice(0, 500);
    const descHi = String(req.body?.description_hi || descEn).trim().slice(0, 500);
    const accessTier = req.body?.access_tier === 'paid_series' ? 'paid_series' : 'free_weekly';
    const difficulty = ['Easy', 'Medium', 'Hard'].includes(String(req.body?.difficulty))
      ? String(req.body.difficulty)
      : 'Medium';
    const prizeXp = Math.max(50, Math.min(1000, Number(req.body?.prize_xp) || 150));
    const startsAt = String(req.body?.starts_at || '').trim();
    const endsAt = String(req.body?.ends_at || '').trim();
    const startsAtMs = Date.parse(startsAt);
    const endsAtMs = Date.parse(endsAt);
    const maxParticipants = req.body?.max_participants === undefined ? 500 : Number(req.body.max_participants);

    if (!testId || titleEn.length < 3 || !startsAt || !endsAt) {
      return res.status(400).json({ error: 'Test, title, start time, and end time are required.' });
    }
    if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs) || endsAtMs <= startsAtMs) {
      return res.status(400).json({ error: 'Battle end time must be a valid date after its start time.' });
    }
    if (!Number.isSafeInteger(maxParticipants) || maxParticipants < 2 || maxParticipants > 100000) {
      return res.status(400).json({ error: 'Participant limit must be a whole number between 2 and 100000.' });
    }
    const testRow = db.prepare('SELECT id, exam_id, test_series_id FROM tests WHERE id = ?').get(testId) as
      | { id: number; exam_id: number; test_series_id: number | null }
      | undefined;
    if (!testRow) return res.status(404).json({ error: 'Selected test not found.' });

    const slug = `${titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}-${Date.now().toString(36)}`;
    const info = db
      .prepare(
        `INSERT INTO live_battles (
           test_id, test_series_id, exam_id, slug, title_en, title_hi,
           description_en, description_hi, access_tier, difficulty, prize_xp, max_participants,
           starts_at, ends_at, is_featured, status, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`
      )
      .run(
        testRow.id,
        testRow.test_series_id,
        testRow.exam_id,
        slug,
        titleEn,
        titleHi,
        descEn,
        descHi,
        accessTier,
        difficulty,
        prizeXp,
        maxParticipants,
        new Date(startsAt).toISOString(),
        new Date(endsAt).toISOString(),
        req.body?.is_featured ? 1 : 0,
        req.user!.id
      );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'arena.battle.create',
      entityType: 'live_battle',
      entityId: Number(info.lastInsertRowid),
      details: JSON.stringify({ titleEn, accessTier }),
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ id: Number(info.lastInsertRowid), slug });
  });

  router.delete('/admin/arena/battles/:id', requirePermission(['tests.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    db.prepare('DELETE FROM live_battles WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'arena.battle.delete',
      entityType: 'live_battle',
      entityId: id,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  // ===========================================================================
  // 4. ADMIN AI PDF / NOTES -> BILINGUAL MCQs & FLASHCARDS EXTRACTOR
  // ===========================================================================

  const aiExtractRateLimit = createPersistentRateLimiter(sqliteRateLimitStore, {
    prefix: 'ai_pdf_extract',
    windowMs: 5 * 60 * 1000,
    maxRequests: 10,
    keyFn: (req) => String((req as AuthedRequest).user?.id || req.ip || 'anon'),
    message: 'AI PDF extraction rate limit reached. Please wait a couple of minutes.',
  });

  router.post('/admin/ai/extract-pdf-assets', requirePermission(['questions.manage', 'dashboard.view']), aiExtractRateLimit, async (req, res) => {
    const sourceText = String(req.body?.source_text || '').trim();
    const rawPdf = String(req.body?.pdf_base64 || '').trim();
    const examName = String(req.body?.exam_name || 'SSC CGL').trim().slice(0, 80);
    const difficulty = String(req.body?.difficulty || 'Medium');
    const mcqCount = Number(req.body?.mcq_count ?? 3);
    const flashcardCount = Number(req.body?.flashcard_count ?? 4);

    if (!rawPdf && sourceText.length < 40) {
      return res.status(400).json({ error: 'Upload a PDF file or paste at least 40 characters of study notes.' });
    }

    let cleanedBase64 = '';
    if (rawPdf) {
      cleanedBase64 = rawPdf.replace(/^data:application\/pdf;base64,/i, '').replace(/\s+/g, '');
      const buf = Buffer.from(cleanedBase64, 'base64');
      if (buf.length > 6 * 1024 * 1024) {
        return res.status(400).json({ error: 'PDF file exceeds the 6 MB upload limit.' });
      }
      if (buf.length < 5 || buf.subarray(0, 5).toString('ascii') !== '%PDF-') {
        return res.status(400).json({ error: 'Uploaded file is not a valid PDF document.' });
      }
    }

    try {
      const assets = await extractStudyAssetsFromContentWithAi({
        sourceText,
        pdfBase64: cleanedBase64 || undefined,
        examName,
        difficulty,
        mcqCount,
        flashcardCount,
      });
      return res.json(assets);
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode || 502;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'PDF extraction failed.' });
    }
  });

  router.post('/admin/ai/save-extracted-questions', requirePermission(['questions.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    const subjectId = Number(req.body?.subject_id);
    const items = Array.isArray(req.body?.questions) ? req.body.questions : [];
    // AI-generated questions always enter 'review' status unless explicitly approved
    const approveImmediately = req.body?.approve_immediately === true;

    const subj = db
      .prepare(
        `SELECT s.id, s.exam_id, e.category_id
         FROM subjects s INNER JOIN exams e ON e.id = s.exam_id WHERE s.id = ?`
      )
      .get(subjectId) as { id: number; exam_id: number; category_id: number } | undefined;
    if (!subj) return res.status(400).json({ error: 'Please select a valid target subject.' });
    if (items.length === 0) return res.status(400).json({ error: 'No questions supplied to save.' });

    const ins = db.prepare(`
      INSERT OR IGNORE INTO questions (
        category_id, exam_id, subject_id, question_type, question_en, question_hi,
        option_a_en, option_a_hi, option_b_en, option_b_hi, option_c_en, option_c_hi, option_d_en, option_d_hi,
        correct_answer, explanation_en, explanation_hi, difficulty, marks, negative_marks,
        language, tags, status, content_hash, created_by
      ) VALUES (?, ?, ?, 'single_mcq', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 2, 0.5, 'bilingual', 'ai-pdf-extract', ?, ?, ?)
    `);

    let saved = 0;
    let skipped = 0;
    for (const q of items.slice(0, 20)) {
      const qEn = String(q?.question_en || '').trim();
      if (qEn.length < 5) {
        skipped++;
        continue;
      }
      const correct = ['A', 'B', 'C', 'D'].includes(String(q?.correct_answer).toUpperCase())
        ? String(q.correct_answer).toUpperCase()
        : 'A';
      const diff = ['Easy', 'Medium', 'Hard'].includes(String(q?.difficulty)) ? String(q.difficulty) : 'Medium';
      const hash = computeQuestionContentHash(qEn, subj.id);
      const result = ins.run(
        subj.category_id,
        subj.exam_id,
        subj.id,
        qEn,
        String(q?.question_hi || qEn).trim(),
        String(q?.option_a_en || 'Option A').trim(),
        String(q?.option_a_hi || q?.option_a_en || 'विकल्प A').trim(),
        String(q?.option_b_en || 'Option B').trim(),
        String(q?.option_b_hi || q?.option_b_en || 'विकल्प B').trim(),
        String(q?.option_c_en || 'Option C').trim(),
        String(q?.option_c_hi || q?.option_c_en || 'विकल्प C').trim(),
        String(q?.option_d_en || 'Option D').trim(),
        String(q?.option_d_hi || q?.option_d_en || 'विकल्प D').trim(),
        correct,
        String(q?.explanation_en || '').trim(),
        String(q?.explanation_hi || q?.explanation_en || '').trim(),
        diff,
        approveImmediately ? 'approved' : 'review',
        hash,
        req.user!.id
      );
      if (Number(result.changes || 0) > 0) saved++;
      else skipped++;
    }

    return res.status(201).json({ saved, skipped });
  });

  router.post('/admin/ai/save-extracted-flashcards', requirePermission(['questions.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    let deckId = req.body?.deck_id ? Number(req.body.deck_id) : 0;
    const newDeckTitle = String(req.body?.new_deck_title || '').trim().slice(0, 120);
    const cards = Array.isArray(req.body?.flashcards) ? req.body.flashcards : [];

    if (cards.length === 0) return res.status(400).json({ error: 'No flashcards supplied to save.' });

    if (!deckId && newDeckTitle) {
      const slug = `${newDeckTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}-${Date.now().toString(36)}`;
      const insDeck = db
        .prepare(
          `INSERT INTO flashcard_decks (slug, title_en, title_hi, description_en, description_hi, category, is_public, created_by)
           VALUES (?, ?, ?, 'Extracted from PDF / notes with AI', 'AI द्वारा PDF / नोट्स से तैयार', 'AI Extracted', 1, ?)`
        )
        .run(slug, newDeckTitle, newDeckTitle, req.user!.id);
      deckId = Number(insDeck.lastInsertRowid);
    }

    const deck = db.prepare('SELECT id FROM flashcard_decks WHERE id = ?').get(deckId);
    if (!deck) return res.status(400).json({ error: 'Select an existing flashcard deck or enter a new deck title.' });

    const insCard = db.prepare(
      `INSERT INTO flashcards (deck_id, front_en, front_hi, back_en, back_hi, tag, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    let saved = 0;
    cards.slice(0, 30).forEach((c: Record<string, unknown>, idx: number) => {
      const frontEn = String(c?.front_en || '').trim().slice(0, 500);
      const backEn = String(c?.back_en || '').trim().slice(0, 1000);
      if (frontEn.length < 2 || backEn.length < 1) return;
      insCard.run(
        deckId,
        frontEn,
        String(c?.front_hi || frontEn).trim().slice(0, 500),
        backEn,
        String(c?.back_hi || backEn).trim().slice(0, 1000),
        String(c?.tag || 'PDF Extract').trim().slice(0, 40),
        idx + 1
      );
      saved++;
    });

    return res.status(201).json({ deckId, saved });
  });

  // ===========================================================================
  // 5. INSTRUCTOR PAYOUT TRACKING & REVENUE BREAKDOWN
  // ===========================================================================

  router.get('/instructor/payouts', requireAuth, (req: AuthedRequest, res) => {
    if (!isInstructorOrAdmin(req.user)) {
      return res.status(403).json({ error: 'Instructor access required.' });
    }
    const db = getDb();
    const summary = computeInstructorEarningsSummary(db, req.user!.id);
    if (!summary) return res.status(404).json({ error: 'Instructor profile not found.' });
    return res.json(summary);
  });

  router.put('/instructor/payout-profile', requireAuth, (req: AuthedRequest, res) => {
    if (!isInstructorOrAdmin(req.user)) {
      return res.status(403).json({ error: 'Instructor access required.' });
    }
    const db = getDb();
    const method = req.body?.payout_method === 'bank_transfer' ? 'bank_transfer' : 'upi';
    const handle = String(req.body?.payout_handle || '').trim().slice(0, 120);
    const holder = String(req.body?.account_holder_name || req.user!.name).trim().slice(0, 120);
    if (handle.length < 4) {
      return res.status(400).json({ error: 'Enter a valid UPI ID or bank account reference.' });
    }

    db.prepare(
      `INSERT INTO instructor_payout_profiles (user_id, revenue_share_percent, payout_method, payout_handle, account_holder_name, updated_at)
       VALUES (?, 60, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         payout_method = excluded.payout_method,
         payout_handle = excluded.payout_handle,
         account_holder_name = excluded.account_holder_name,
         updated_at = datetime('now')`
    ).run(req.user!.id, method, handle, holder);

    return res.json({ ok: true });
  });

  router.post('/instructor/payout-requests', requireAuth, (req: AuthedRequest, res) => {
    if (!isInstructorOrAdmin(req.user)) {
      return res.status(403).json({ error: 'Instructor access required.' });
    }
    const db = getDb();
    const summary = computeInstructorEarningsSummary(db, req.user!.id);
    if (!summary) return res.status(404).json({ error: 'Instructor profile not found.' });

    const requestedPaise = Math.round(Number(req.body?.amount_paise) || summary.totals.availablePaise);
    const periodLabel = String(req.body?.period_label || new Date().toISOString().slice(0, 7)).trim().slice(0, 40);

    if (requestedPaise < 10000) {
      return res.status(400).json({ error: 'Minimum payout request is ₹100.' });
    }
    if (requestedPaise > summary.totals.availablePaise) {
      return res.status(400).json({ error: 'Requested amount exceeds your available earned balance.' });
    }

    const info = db
      .prepare(
        `INSERT INTO instructor_payouts (
           instructor_user_id, period_label, gross_revenue_paise, net_revenue_paise,
           share_percent, requested_paise, status, payout_method, payout_handle
         ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      )
      .run(
        req.user!.id,
        periodLabel,
        summary.totals.grossPaise,
        summary.totals.netRevenuePaise,
        summary.totals.sharePercent,
        requestedPaise,
        summary.profile.payout_method,
        summary.profile.payout_handle
      );

    return res.status(201).json({ id: Number(info.lastInsertRowid), status: 'pending' });
  });

  router.get('/admin/finance/instructor-payouts', requirePermission(['payments.manage', 'dashboard.view']), (_req, res) => {
    const db = getDb();
    const instructors = db
      .prepare(
        `SELECT DISTINCT u.id
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         LEFT JOIN courses c ON c.instructor_user_id = u.id
         WHERE r.slug = 'instructor' OR c.id IS NOT NULL
         ORDER BY u.id ASC`
      )
      .all() as Array<{ id: number }>;

    const summaries = instructors
      .map((row) => computeInstructorEarningsSummary(db, row.id))
      .filter((s): s is NonNullable<ReturnType<typeof computeInstructorEarningsSummary>> => Boolean(s));

    const recentPayouts = db
      .prepare(
        `SELECT ip.*, u.name as instructor_name, u.email as instructor_email
         FROM instructor_payouts ip
         INNER JOIN users u ON u.id = ip.instructor_user_id
         ORDER BY ip.requested_at DESC, ip.id DESC
         LIMIT 50`
      )
      .all();

    return res.json({
      instructors: summaries,
      recentPayouts,
    });
  });

  router.patch('/admin/finance/instructor-payouts/:userId/share', requirePermission(['payments.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    const targetUserId = Number(req.params.userId);
    const sharePercent = Math.max(0, Math.min(90, Math.round(Number(req.body?.revenue_share_percent))));
    if (!Number.isFinite(sharePercent)) {
      return res.status(400).json({ error: 'Provide a valid revenue share percentage (0–90).' });
    }
    const u = db.prepare('SELECT id, name FROM users WHERE id = ?').get(targetUserId) as { id: number; name: string } | undefined;
    if (!u) return res.status(404).json({ error: 'Instructor user not found.' });

    db.prepare(
      `INSERT INTO instructor_payout_profiles (user_id, revenue_share_percent, account_holder_name, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET revenue_share_percent = excluded.revenue_share_percent, updated_at = datetime('now')`
    ).run(targetUserId, sharePercent, u.name);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'finance.instructor_share.update',
      entityType: 'user',
      entityId: targetUserId,
      details: JSON.stringify({ revenue_share_percent: sharePercent }),
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true, revenue_share_percent: sharePercent });
  });

  router.post('/admin/finance/instructor-payouts/:id/process', requirePermission(['payments.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    const payoutId = Number(req.params.id);
    const action = String(req.body?.action || '').toLowerCase();
    const referenceNote = String(req.body?.reference_note || '').trim().slice(0, 200);

    if (!['approve', 'paid', 'reject'].includes(action)) {
      return res.status(400).json({ error: 'Action must be approve, paid, or reject.' });
    }

    const row = db.prepare('SELECT id, status FROM instructor_payouts WHERE id = ?').get(payoutId) as
      | { id: number; status: string }
      | undefined;
    if (!row) return res.status(404).json({ error: 'Payout request not found.' });

    const nextStatus = action === 'approve' ? 'approved' : action === 'paid' ? 'paid' : 'rejected';
    db.prepare(
      `UPDATE instructor_payouts
       SET status = ?, reference_note = ?, processed_by = ?,
           paid_at = CASE WHEN ? = 'paid' THEN datetime('now') ELSE paid_at END
       WHERE id = ?`
    ).run(nextStatus, referenceNote, req.user!.id, nextStatus, payoutId);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: `finance.instructor_payout.${nextStatus}`,
      entityType: 'instructor_payout',
      entityId: payoutId,
      details: JSON.stringify({ reference_note: referenceNote }),
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true, status: nextStatus });
  });

  router.get('/admin/finance/instructor-payouts/export.csv', requirePermission(['payments.manage', 'dashboard.view']), (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT ip.id, u.name, u.email, ip.period_label, ip.gross_revenue_paise, ip.net_revenue_paise,
                ip.share_percent, ip.requested_paise, ip.status, ip.payout_method, ip.payout_handle,
                ip.reference_note, ip.requested_at, ip.paid_at
         FROM instructor_payouts ip
         INNER JOIN users u ON u.id = ip.instructor_user_id
         ORDER BY ip.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const header = 'ID,Instructor,Email,Period,GrossINR,NetINR,SharePercent,PayoutINR,Status,Method,Handle,Reference,RequestedAt,PaidAt';
    const body = rows.map((r) =>
      [
        r.id,
        r.name,
        r.email,
        r.period_label,
        (Number(r.gross_revenue_paise || 0) / 100).toFixed(2),
        (Number(r.net_revenue_paise || 0) / 100).toFixed(2),
        r.share_percent,
        (Number(r.requested_paise || 0) / 100).toFixed(2),
        r.status,
        r.payout_method,
        r.payout_handle,
        r.reference_note,
        r.requested_at,
        r.paid_at || '',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="taiyaridesk_instructor_payouts.csv"');
    return res.send([header, ...body].join('\n'));
  });

  return router;
}
