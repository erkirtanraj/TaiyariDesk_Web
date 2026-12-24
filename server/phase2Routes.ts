import express from 'express';
import { getDb, logAudit, sqliteRateLimitStore } from './db.ts';
import { withAuthTransaction } from './database/authTransaction.ts';
import type { DatabaseExecutor } from './database/types.ts';
import {
  computeLeaderboard,
  computeQuestionContentHash,
  computeRemainingSeconds,
  evaluateAttempt,
  isAttemptExpired,
  normalizeAnswerString,
  validateQuestionCsv,
  type QuestionType,
  type ScorableQuestion,
  type SubmittedAnswer,
} from './examEngine.ts';
import { computeTopperPaceAnalytics } from './phase6Engine.ts';
import { sanitizeCsvCell } from './phase7Engine.ts';
import {
  getClientIp,
  requireAuth,
  requirePermission,
  resolveBearerUser,
  type AuthedRequest,
} from './routes.ts';
import { buildTestSeriesJsonLd } from './lmsEngine.ts';
import { createPersistentRateLimiter, generateOpaqueToken, sanitizeSlug, sanitizeUrl } from './security.ts';
import { checkPaidTestEntitlement } from './phase4Routes.ts';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function maskStudentName(fullName: string): string {
  const parts = String(fullName || 'Student').trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

async function recomputeTestLeaderboard(
  transaction: DatabaseExecutor,
  testId: number
): Promise<void> {
  const testRow = (await transaction.query<{ id: number; leaderboard_finalized: number }>(
    'SELECT id, leaderboard_finalized FROM tests WHERE id = ?', [testId]
  ))[0];
  if (!testRow) return;

  const rows = await transaction.query<{
    attempt_id: number; user_id: number; final_score: number; accuracy: number;
    time_taken_seconds: number; submitted_at: string;
  }>(
    `SELECT r.attempt_id, r.user_id, r.final_score, r.accuracy, r.time_taken_seconds, a.submitted_at
     FROM test_results r
     INNER JOIN test_attempts a ON a.id = r.attempt_id
     WHERE r.test_id = ?
     ORDER BY r.final_score DESC, r.accuracy DESC, r.time_taken_seconds ASC, a.submitted_at ASC, r.attempt_id ASC`,
    [testId]
  );

  const bestByUser = new Map<number, (typeof rows)[number]>();
  for (const row of rows) if (!bestByUser.has(row.user_id)) bestByUser.set(row.user_id, row);
  const ranked = computeLeaderboard(Array.from(bestByUser.values()));

  await transaction.execute('DELETE FROM leaderboard_entries WHERE test_id = ?', [testId]);
  const now = new Date().toISOString();
  for (const entry of ranked) {
    await transaction.execute(
      `INSERT INTO leaderboard_entries (
        test_id, attempt_id, user_id, final_score, accuracy, time_taken_seconds,
        rank_position, percentile, is_final, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        testId, entry.attempt_id, entry.user_id, entry.final_score, entry.accuracy,
        entry.time_taken_seconds, entry.rank_position, entry.percentile,
        testRow.leaderboard_finalized ? 1 : 0, now,
      ]
    );
  }
}

export async function finalizeAttemptSubmission(
  attemptId: number,
  mode: 'submitted' | 'auto_submitted',
  actorEmail = 'system',
  ipAddress = '127.0.0.1'
): Promise<Record<string, unknown>> {
  return withAuthTransaction(async (transaction) => {
    const existing = (await transaction.query<Record<string, unknown>>(
      'SELECT * FROM test_results WHERE attempt_id = ?', [attemptId]
    ))[0];
    if (existing) return existing;

    const attempt = (await transaction.query<{
      id: number; test_id: number; user_id: number; scoring_rule_version_id: number;
      started_at: string; server_deadline_at: string; status: string;
    }>('SELECT * FROM test_attempts WHERE id = ?', [attemptId]))[0];
    if (!attempt) throw new Error('Attempt not found.');
    if (attempt.status !== 'in_progress') throw new Error('Attempt is not available for finalization.');

    const testRow = (await transaction.query<{
      id: number; passing_marks: number; negative_marking: number; duration_seconds: number;
    }>(
      'SELECT id, passing_marks, negative_marking, duration_seconds FROM tests WHERE id = ?',
      [attempt.test_id]
    ))[0];
    if (!testRow) throw new Error('Test configuration not found.');

    const questions = await transaction.query<Record<string, unknown>>(
      `SELECT q.id, q.question_type, q.correct_answer, q.marks, q.negative_marks,
              q.subject_id, s.name_en as subject_name_en, s.name_hi as subject_name_hi,
              tq.section_id, COALESCE(ts.name_en, 'General') as section_name_en
       FROM test_questions tq
       INNER JOIN questions q ON q.id = tq.question_id
       INNER JOIN subjects s ON s.id = q.subject_id
       LEFT JOIN test_sections ts ON ts.id = tq.section_id
       WHERE tq.test_id = ?
       ORDER BY tq.sort_order ASC`,
      [attempt.test_id]
    );
    const answers = await transaction.query<Record<string, unknown>>(
      'SELECT question_id, selected_answer, time_spent_seconds FROM test_attempt_answers WHERE attempt_id = ?',
      [attemptId]
    );
    const evaluation = evaluateAttempt({
      questions: questions as unknown as ScorableQuestion[],
      answers: answers as unknown as SubmittedAnswer[],
      passingMarks: testRow.passing_marks,
      negativeMarkingEnabled: Boolean(testRow.negative_marking),
    });

    const nowIso = new Date().toISOString();
    const startedMs = new Date(attempt.started_at).getTime();
    const deadlineMs = new Date(attempt.server_deadline_at).getTime();
    const effectiveEndMs = Math.min(Date.now(), deadlineMs);
    const timeTaken = Math.max(
      1,
      Math.min(testRow.duration_seconds, Math.round((effectiveEndMs - startedMs) / 1000))
    );

    const update = await transaction.execute(
      `UPDATE test_attempts SET status = ?, submitted_at = ?, time_taken_seconds = ?
       WHERE id = ? AND status = 'in_progress'`,
      [mode, nowIso, timeTaken, attemptId]
    );
    if (update.affectedRows !== 1) {
      const racedResult = (await transaction.query<Record<string, unknown>>(
        'SELECT * FROM test_results WHERE attempt_id = ?', [attemptId]
      ))[0];
      if (racedResult) return racedResult;
      throw new Error('Attempt state changed during finalization.');
    }

    await transaction.execute(
      `INSERT INTO test_results (
        attempt_id, test_id, user_id, scoring_rule_version_id,
        total_questions, attempted_questions, correct_answers, incorrect_answers, unattempted_questions,
        positive_marks, negative_marks, final_score, max_marks, accuracy, time_taken_seconds, passed,
        subject_breakdown_json, section_breakdown_json, strong_subjects_json, weak_subjects_json, question_results_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        attemptId, attempt.test_id, attempt.user_id, attempt.scoring_rule_version_id,
        evaluation.total_questions, evaluation.attempted_questions, evaluation.correct_answers,
        evaluation.incorrect_answers, evaluation.unattempted_questions, evaluation.positive_marks,
        evaluation.negative_marks, evaluation.final_score, evaluation.max_marks, evaluation.accuracy,
        timeTaken, evaluation.passed ? 1 : 0,
        JSON.stringify(evaluation.subject_breakdown), JSON.stringify(evaluation.section_breakdown),
        JSON.stringify(evaluation.strong_subjects), JSON.stringify(evaluation.weak_subjects),
        JSON.stringify(evaluation.question_results),
      ]
    );

    await recomputeTestLeaderboard(transaction, attempt.test_id);
    await transaction.execute(
      `INSERT INTO audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        attempt.user_id, actorEmail,
        mode === 'auto_submitted' ? 'cbt.attempt_auto_submitted' : 'cbt.attempt_submitted',
        'test_attempt', String(attemptId),
        `Score: ${evaluation.final_score}/${evaluation.max_marks} (${evaluation.accuracy}%)`,
        ipAddress,
      ]
    );

    const result = (await transaction.query<Record<string, unknown>>(
      'SELECT * FROM test_results WHERE attempt_id = ?', [attemptId]
    ))[0];
    if (!result) throw new Error('Finalized result could not be loaded.');
    return result;
  });
}

export function createPhase2Router() {
  const router = express.Router();
  const cbtSaveRateLimit = createPersistentRateLimiter(sqliteRateLimitStore, {
    prefix: 'cbt_save',
    windowMs: 60_000,
    maxRequests: 180,
  });

  // ---------------------------------------------------------------------------
  // 1. PUBLIC TEST SERIES CATALOG & SAFE LEADERBOARD
  // ---------------------------------------------------------------------------
  router.get('/public/test-series', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const categorySlug = String(req.query.category || '').trim().toLowerCase();
    const examSlug = String(req.query.exam || '').trim().toLowerCase();
    const subjectSlug = String(req.query.subject || '').trim().toLowerCase();
    const typeFilter = String(req.query.type || '').trim().toLowerCase();
    const isPaidParam = String(req.query.is_paid ?? '').trim().toLowerCase();
    const difficulty = String(req.query.difficulty || '').trim();
    const language = String(req.query.language || '').trim().toLowerCase();
    const priceMinRaw = req.query.price_min !== undefined && req.query.price_min !== '' ? Number(req.query.price_min) : null;
    const priceMaxRaw = req.query.price_max !== undefined && req.query.price_max !== '' ? Number(req.query.price_max) : null;
    const sortParam = String(req.query.sort || 'order').trim().toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    const where = ["ts.status = 'published'"];
    const params: (string | number)[] = [];
    if (categorySlug && categorySlug !== 'all') {
      where.push('c.slug = ?');
      params.push(categorySlug);
    }
    if (examSlug && examSlug !== 'all') {
      where.push('e.slug = ?');
      params.push(examSlug);
    }
    if (subjectSlug && subjectSlug !== 'all') {
      where.push('(LOWER(s.slug) = ? OR CAST(ts.subject_id AS TEXT) = ?)');
      params.push(subjectSlug, subjectSlug);
    }
    if (typeFilter && typeFilter !== 'all') {
      if (typeFilter === 'free') {
        where.push('ts.is_paid = 0');
      } else if (typeFilter === 'paid') {
        where.push('ts.is_paid = 1');
      } else {
        where.push('LOWER(ts.series_type) = ?');
        params.push(typeFilter);
      }
    }
    if (isPaidParam === '1' || isPaidParam === 'true') {
      where.push('ts.is_paid = 1');
    } else if (isPaidParam === '0' || isPaidParam === 'false') {
      where.push('ts.is_paid = 0');
    }
    if (difficulty && difficulty.toLowerCase() !== 'all') {
      where.push('LOWER(ts.difficulty) = ?');
      params.push(difficulty.toLowerCase());
    }
    if (language && language !== 'all') {
      where.push('LOWER(ts.language) LIKE ?');
      params.push(`%${language}%`);
    }
    if (priceMinRaw !== null && Number.isFinite(priceMinRaw)) {
      where.push('(CASE WHEN ts.is_paid = 0 THEN 0 WHEN ts.discount_price_inr > 0 AND ts.discount_price_inr < ts.price_inr THEN ts.discount_price_inr ELSE ts.price_inr END) >= ?');
      params.push(priceMinRaw);
    }
    if (priceMaxRaw !== null && Number.isFinite(priceMaxRaw)) {
      where.push('(CASE WHEN ts.is_paid = 0 THEN 0 WHEN ts.discount_price_inr > 0 AND ts.discount_price_inr < ts.price_inr THEN ts.discount_price_inr ELSE ts.price_inr END) <= ?');
      params.push(priceMaxRaw);
    }
    if (q) {
      where.push(
        '(LOWER(ts.title_en) LIKE ? OR LOWER(ts.title_hi) LIKE ? OR LOWER(e.name_en) LIKE ? OR LOWER(COALESCE(ts.series_code, \'\')) LIKE ? OR LOWER(COALESCE(s.name_en, \'\')) LIKE ?)'
      );
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }

    let orderBy = 'ts.sort_order ASC, ts.id DESC';
    if (sortParam === 'popular') {
      orderBy = 'attempt_count DESC, ts.id DESC';
    } else if (sortParam === 'newest') {
      orderBy = 'ts.id DESC';
    } else if (sortParam === 'price_asc') {
      orderBy = '(CASE WHEN ts.is_paid = 0 THEN 0 WHEN ts.discount_price_inr > 0 AND ts.discount_price_inr < ts.price_inr THEN ts.discount_price_inr ELSE ts.price_inr END) ASC, ts.id DESC';
    } else if (sortParam === 'price_desc') {
      orderBy = '(CASE WHEN ts.is_paid = 0 THEN 0 WHEN ts.discount_price_inr > 0 AND ts.discount_price_inr < ts.price_inr THEN ts.discount_price_inr ELSE ts.price_inr END) DESC, ts.id DESC';
    }

    const series = db
      .prepare(
        `SELECT ts.*, e.slug as exam_slug, e.name_en as exam_name_en, e.name_hi as exam_name_hi,
                c.slug as category_slug, c.name_en as category_name_en, c.name_hi as category_name_hi,
                s.slug as subject_slug, s.name_en as subject_name_en, s.name_hi as subject_name_hi,
                (SELECT COUNT(*) FROM tests t WHERE t.test_series_id = ts.id AND t.is_published = 1) as test_count,
                (SELECT COUNT(*) FROM test_attempts ta INNER JOIN tests t2 ON t2.id = ta.test_id WHERE t2.test_series_id = ts.id) as attempt_count
         FROM test_series ts
         INNER JOIN exams e ON e.id = ts.exam_id
         INNER JOIN exam_categories c ON c.id = ts.category_id
         LEFT JOIN subjects s ON s.id = ts.subject_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderBy}`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const getTests = db.prepare(
      `SELECT t.id, t.test_series_id, t.exam_id, t.slug, t.title_en, t.title_hi, t.test_type,
              t.duration_seconds, t.total_marks, t.passing_marks, t.negative_marking,
              t.is_free, t.attempt_limit, t.leaderboard_public, t.starts_at, t.ends_at,
              (SELECT COUNT(*) FROM test_questions tq WHERE tq.test_id = t.id) as question_count,
              (SELECT COUNT(*) FROM test_results tr WHERE tr.test_id = t.id) as submission_count
       FROM tests t
       WHERE t.test_series_id = ? AND t.is_published = 1
       ORDER BY t.sort_order ASC, t.id ASC`
    );

    const enriched = series.map((s) => {
      const sTests = getTests.all(s.id as number) as Array<Record<string, unknown>>;
      const hasAccess = Number(s.is_paid) === 0
        ? true
        : user
          ? checkPaidTestEntitlement(user, 0, Number(s.id)).allowed
          : false;
      return {
        ...s,
        has_access: hasAccess,
        test_count: sTests.length,
        tests: sTests,
      };
    });

    const freeTests = db
      .prepare(
        `SELECT t.id, t.test_series_id, t.exam_id, t.slug, t.title_en, t.title_hi, t.test_type,
                t.duration_seconds, t.total_marks, t.passing_marks, t.negative_marking,
                t.is_free, t.attempt_limit, e.name_en as exam_name_en, e.name_hi as exam_name_hi,
                (SELECT COUNT(*) FROM test_questions tq WHERE tq.test_id = t.id) as question_count,
                (SELECT COUNT(*) FROM test_results tr WHERE tr.test_id = t.id) as submission_count
         FROM tests t
         INNER JOIN exams e ON e.id = t.exam_id
         WHERE t.is_published = 1 AND t.is_free = 1
         ORDER BY t.id ASC`
      )
      .all();

    res.json({ series: enriched, freeTests });
  });

  router.get('/public/test-series/:slug', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const slug = String(req.params.slug || '').trim();

    const series = db
      .prepare(
        `SELECT ts.*, e.slug as exam_slug, e.name_en as exam_name_en, e.name_hi as exam_name_hi,
                c.slug as category_slug, c.name_en as category_name_en, c.name_hi as category_name_hi,
                s.slug as subject_slug, s.name_en as subject_name_en, s.name_hi as subject_name_hi,
                (SELECT COUNT(*) FROM test_attempts ta INNER JOIN tests t2 ON t2.id = ta.test_id WHERE t2.test_series_id = ts.id) as attempt_count
         FROM test_series ts
         INNER JOIN exams e ON e.id = ts.exam_id
         INNER JOIN exam_categories c ON c.id = ts.category_id
         LEFT JOIN subjects s ON s.id = ts.subject_id
         WHERE ts.slug = ? AND ts.status = 'published'`
      )
      .get(slug) as Record<string, unknown> | undefined;

    if (!series) {
      return res.status(404).json({ error: 'Test series not found.' });
    }

    const seriesId = Number(series.id);
    const entitlement = Number(series.is_paid) === 0
      ? { allowed: true, bonusAttempts: 0 }
      : user
        ? checkPaidTestEntitlement(user, 0, seriesId)
        : { allowed: false, bonusAttempts: 0 };

    const rawTests = db
      .prepare(
        `SELECT t.id, t.test_series_id, t.exam_id, t.slug, t.title_en, t.title_hi, t.test_type,
                t.instructions_en, t.instructions_hi, t.duration_seconds, t.total_marks, t.passing_marks,
                t.negative_marking, t.is_free, t.attempt_limit, t.leaderboard_public,
                t.starts_at, t.ends_at, t.language_mode,
                (SELECT COUNT(*) FROM test_questions tq WHERE tq.test_id = t.id) as question_count,
                (SELECT COUNT(*) FROM test_results tr WHERE tr.test_id = t.id) as submission_count
         FROM tests t
         WHERE t.test_series_id = ? AND t.is_published = 1
         ORDER BY t.sort_order ASC, t.id ASC`
      )
      .all(seriesId) as Array<Record<string, unknown>>;

    const tests = rawTests.map((t) => {
      const testId = Number(t.id);
      const isFree = Number(t.is_free) === 1;
      const testAccess = isFree
        ? { allowed: true, bonusAttempts: 0 }
        : user
          ? checkPaidTestEntitlement(user, testId, seriesId)
          : { allowed: false, bonusAttempts: 0 };
      let attemptsUsed = 0;
      let bestScore: number | null = null;
      let bestAccuracy: number | null = null;
      let activeAttemptId: number | null = null;
      if (user) {
        attemptsUsed = (
          db.prepare('SELECT COUNT(*) as c FROM test_attempts WHERE test_id = ? AND user_id = ?').get(testId, user.id) as { c: number }
        ).c;
        const best = db
          .prepare('SELECT final_score, accuracy FROM test_results WHERE test_id = ? AND user_id = ? ORDER BY final_score DESC LIMIT 1')
          .get(testId, user.id) as { final_score: number; accuracy: number } | undefined;
        if (best) {
          bestScore = best.final_score;
          bestAccuracy = best.accuracy;
        }
        const active = db
          .prepare("SELECT id FROM test_attempts WHERE test_id = ? AND user_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1")
          .get(testId, user.id) as { id: number } | undefined;
        activeAttemptId = active?.id ?? null;
      }
      const maxAttempts = Number(t.attempt_limit || 5) + testAccess.bonusAttempts;
      return {
        ...t,
        has_access: testAccess.allowed,
        attempts_used: attemptsUsed,
        max_attempts: maxAttempts,
        remaining_attempts: Math.max(0, maxAttempts - attemptsUsed),
        best_score: bestScore,
        best_accuracy: bestAccuracy,
        active_attempt_id: activeAttemptId,
      };
    });

    const offers = db
      .prepare(
        `SELECT code, title_en, title_hi, discount_type, discount_value, min_order_paise, max_discount_paise, expires_at
         FROM coupons
         WHERE is_active = 1
           AND (expires_at IS NULL OR expires_at >= datetime('now'))
           AND applicable_product_type IN ('all', 'test_series')
           AND code NOT LIKE 'REF%'
         ORDER BY id DESC LIMIT 4`
      )
      .all();

    const effectivePrice = Number(series.is_paid) === 0
      ? 0
      : Number(series.discount_price_inr) > 0 && Number(series.discount_price_inr) < Number(series.price_inr)
        ? Number(series.discount_price_inr)
        : Number(series.price_inr || 0);

    const seoTitle = `${String(series.title_en)} | ${String(series.exam_name_en)} Test Series — TaiyariDesk`;
    const seoDesc = String(series.description_en || `Practice ${tests.length} bilingual mock tests for ${String(series.exam_name_en)}.`).slice(0, 160);
    const canonical = `https://taiyaridesk.in/test-series/${String(series.slug)}`;

    return res.json({
      series: {
        ...series,
        has_access: entitlement.allowed,
        test_count: tests.length,
        effective_price_inr: effectivePrice,
      },
      tests,
      offers,
      seo: {
        title: seoTitle,
        description: seoDesc,
        canonical,
        jsonLd: buildTestSeriesJsonLd({
          title: String(series.title_en),
          description: seoDesc,
          slug: String(series.slug),
          priceInr: effectivePrice,
          isPaid: Boolean(series.is_paid),
          examName: String(series.exam_name_en),
          testCount: tests.length,
        }),
      },
    });
  });

  router.get('/public/leaderboard/:testId', (req, res) => {
    const db = getDb();
    const testId = Number(req.params.testId);
    const testRow = db
      .prepare(
        `SELECT t.id, t.title_en, t.title_hi, t.total_marks, t.leaderboard_public, t.leaderboard_finalized,
                e.name_en as exam_name_en
         FROM tests t INNER JOIN exams e ON e.id = t.exam_id
         WHERE t.id = ? AND t.is_published = 1`
      )
      .get(testId) as Record<string, unknown> | undefined;

    if (!testRow) {
      return res.status(404).json({ error: 'Test not found.' });
    }
    if (!testRow.leaderboard_public) {
      return res.status(403).json({ error: 'Leaderboard is private for this examination.' });
    }

    const entries = db
      .prepare(
        `SELECT le.rank_position, le.percentile, le.final_score, le.accuracy, le.time_taken_seconds,
                le.is_final, le.updated_at, u.name as student_name
         FROM leaderboard_entries le
         INNER JOIN users u ON u.id = le.user_id
         WHERE le.test_id = ?
         ORDER BY le.rank_position ASC
         LIMIT 50`
      )
      .all(testId) as Array<Record<string, unknown>>;
    const totalParticipants = (
      db.prepare('SELECT COUNT(*) as c FROM leaderboard_entries WHERE test_id = ?').get(testId) as { c: number }
    ).c;

    res.json({
      test: testRow,
      rankingStatus: testRow.leaderboard_finalized ? 'Final' : 'Preliminary',
      totalParticipants,
      entries: entries.map((e) => ({
        rank_position: e.rank_position,
        percentile: e.percentile,
        final_score: e.final_score,
        accuracy: e.accuracy,
        time_taken_seconds: e.time_taken_seconds,
        display_name: maskStudentName(String(e.student_name)),
      })),
    });
  });

  // ---------------------------------------------------------------------------
  // 2. CBT EXAMINATION ENGINE (AUTHENTICATED, SERVER-AUTHORITATIVE)
  // ---------------------------------------------------------------------------
  router.post('/cbt/tests/:testId/start', requireAuth, async (req: AuthedRequest, res) => {
    const testId = Number(req.params.testId);
    const userId = req.user!.id;
    if (!Number.isSafeInteger(testId) || testId <= 0) return res.status(400).json({ error: 'Invalid test ID.' });

    const db = getDb();
    const testRow = db.prepare('SELECT * FROM tests WHERE id = ? AND is_published = 1').get(testId) as Record<string, unknown> | undefined;
    if (!testRow) return res.status(404).json({ error: 'Published examination not found.' });

    const nowMs = Date.now();
    if (testRow.starts_at && new Date(String(testRow.starts_at)).getTime() > nowMs) {
      return res.status(403).json({ error: 'This scheduled examination has not started yet.' });
    }
    if (testRow.ends_at && new Date(String(testRow.ends_at)).getTime() < nowMs) {
      return res.status(403).json({ error: 'The window for this examination has closed.' });
    }

    let bonusAttempts = 0;
    if (Number(testRow.is_free) === 0) {
      const entitlement = checkPaidTestEntitlement(
        req.user!, testId, testRow.test_series_id ? Number(testRow.test_series_id) : null
      );
      if (!entitlement.allowed) {
        return res.status(402).json({
          error: entitlement.reason || 'Paid test access is required.',
          paymentRequired: true, testId,
          testSeriesId: testRow.test_series_id ? Number(testRow.test_series_id) : null,
        });
      }
      bonusAttempts = entitlement.bonusAttempts;
    }

    const createOrResume = async () => withAuthTransaction(async (tx) => {
      const active = (await tx.query<{ id: number; server_deadline_at: string }>(
        `SELECT id, server_deadline_at FROM test_attempts
         WHERE test_id = ? AND user_id = ? AND status = 'in_progress'
         ORDER BY id DESC LIMIT 1`,
        [testId, userId]
      ))[0];
      if (active) {
        if (isAttemptExpired(active.server_deadline_at)) return { kind: 'expired' as const, attemptId: active.id };
        return { kind: 'resumed' as const, attemptId: active.id };
      }

      const countRows = await tx.query<{ c: number }>(
        'SELECT COUNT(*) as c FROM test_attempts WHERE test_id = ? AND user_id = ?', [testId, userId]
      );
      const completedCount = Number(countRows[0]?.c || 0);
      if (completedCount >= Number(testRow.attempt_limit || 5) + bonusAttempts) {
        return { kind: 'limit' as const };
      }
      const qRows = await tx.query<{ question_id: number }>(
        'SELECT question_id FROM test_questions WHERE test_id = ? ORDER BY sort_order ASC', [testId]
      );
      if (!qRows.length) return { kind: 'empty' as const };

      let orderedIds = qRows.map((row) => row.question_id);
      if (testRow.randomize_questions) orderedIds = shuffleArray(orderedIds);
      const durationSec = Number(testRow.duration_seconds || 900);
      const startedAt = new Date().toISOString();
      const deadlineAt = new Date(Date.now() + durationSec * 1000).toISOString();
      const idempotencyKey = generateOpaqueToken(16);
      const inserted = await tx.execute(
        `INSERT INTO test_attempts (
          test_id, user_id, scoring_rule_version_id, attempt_number,
          started_at, server_deadline_at, status, question_order_json, idempotency_key
        ) VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?)`,
        [
          testId, userId, Number(testRow.scoring_rule_version_id || 1), completedCount + 1,
          startedAt, deadlineAt, JSON.stringify(orderedIds), idempotencyKey,
        ]
      );
      const attemptId = inserted.insertId;
      await tx.execute(
        `INSERT INTO audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          userId, req.user!.email, 'cbt.attempt_started', 'test_attempt', String(attemptId),
          `Started test #${testId} (Attempt #${completedCount + 1})`, getClientIp(req),
        ]
      );
      return { kind: 'created' as const, attemptId };
    });

    let outcome = await createOrResume();
    if (outcome.kind === 'expired') {
      await finalizeAttemptSubmission(outcome.attemptId, 'auto_submitted', req.user!.email, getClientIp(req));
      outcome = await createOrResume();
    }
    if (outcome.kind === 'limit') return res.status(403).json({ error: 'Maximum attempt limit reached for this examination.' });
    if (outcome.kind === 'empty') return res.status(400).json({ error: 'This test has no questions configured yet.' });
    return res.status(outcome.kind === 'created' ? 201 : 200).json({
      attemptId: outcome.attemptId, resumed: outcome.kind === 'resumed',
    });
  });

  // Load Active CBT Attempt (STRICTLY STRIPS correct_answer & explanations!)
  router.get('/cbt/attempts/:attemptId', requireAuth, async (req: AuthedRequest, res) => {
    const db = getDb();
    const attemptId = Number(req.params.attemptId);
    const attempt = db
      .prepare('SELECT * FROM test_attempts WHERE id = ?')
      .get(attemptId) as Record<string, unknown> | undefined;

    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
    if (attempt.user_id !== req.user!.id) {
      return res.status(403).json({ error: 'Unauthorized attempt access.' });
    }

    // Auto-submit immediately if deadline has passed on the server
    if (attempt.status === 'in_progress' && isAttemptExpired(String(attempt.server_deadline_at))) {
      await finalizeAttemptSubmission(attemptId, 'auto_submitted', req.user!.email, getClientIp(req));
      return res.json({ expired: true, status: 'auto_submitted', attemptId });
    }

    if (attempt.status !== 'in_progress') {
      return res.json({ expired: false, status: attempt.status, attemptId });
    }

    const testRow = db
      .prepare(
        `SELECT id, title_en, title_hi, instructions_en, instructions_hi, duration_seconds,
                total_marks, negative_marking, randomize_options, language_mode
         FROM tests WHERE id = ?`
      )
      .get(attempt.test_id as number);

    const sections = db
      .prepare('SELECT id, name_en, name_hi, section_duration_seconds, sort_order FROM test_sections WHERE test_id = ? ORDER BY sort_order ASC')
      .all(attempt.test_id as number);

    // IMPORTANT: Never select correct_answer or explanation columns here!
    const rawQuestions = db
      .prepare(
        `SELECT q.id, q.question_type, q.question_en, q.question_hi, q.passage_en, q.passage_hi,
                q.question_image_url, q.option_a_en, q.option_a_hi, q.option_b_en, q.option_b_hi,
                q.option_c_en, q.option_c_hi, q.option_d_en, q.option_d_hi,
                q.marks, q.negative_marks, q.difficulty, q.subject_id,
                s.name_en as subject_name_en, s.name_hi as subject_name_hi,
                tq.section_id, tq.sort_order
         FROM test_questions tq
         INNER JOIN questions q ON q.id = tq.question_id
         INNER JOIN subjects s ON s.id = q.subject_id
         WHERE tq.test_id = ?
         ORDER BY tq.sort_order ASC`
      )
      .all(attempt.test_id as number) as Array<Record<string, unknown>>;

    const orderIds: number[] = JSON.parse(String(attempt.question_order_json || '[]'));
    const byId = new Map(rawQuestions.map((q) => [q.id as number, q]));
    const orderedQuestions =
      orderIds.length > 0
        ? orderIds.map((id) => byId.get(id)).filter(Boolean)
        : rawQuestions;

    const savedAnswers = db
      .prepare(
        'SELECT question_id, selected_answer, palette_status, time_spent_seconds FROM test_attempt_answers WHERE attempt_id = ?'
      )
      .all(attemptId);

    return res.json({
      attempt: {
        id: attempt.id,
        test_id: attempt.test_id,
        status: attempt.status,
        started_at: attempt.started_at,
        server_deadline_at: attempt.server_deadline_at,
        server_now: new Date().toISOString(),
        remaining_seconds: computeRemainingSeconds(String(attempt.server_deadline_at)),
      },
      test: testRow,
      sections,
      questions: orderedQuestions,
      savedAnswers,
    });
  });

  // Incremental Answer Auto-Save (Server Timing & Ownership Verified)
  router.put('/cbt/attempts/:attemptId/answer', requireAuth, cbtSaveRateLimit, async (req: AuthedRequest, res) => {
    const attemptId = Number(req.params.attemptId);
    const questionId = Number(req.body?.question_id);
    const selectedAnswer =
      req.body?.selected_answer === null || req.body?.selected_answer === undefined
        ? null : String(req.body.selected_answer).slice(0, 200);
    const paletteStatus = ['not_answered', 'answered', 'marked_review', 'answered_marked'].includes(req.body?.palette_status)
      ? req.body.palette_status : selectedAnswer ? 'answered' : 'not_answered';
    const requestedTimeSpent = Number(req.body?.time_spent_seconds ?? 0);
    const timeSpent = Number.isFinite(requestedTimeSpent) ? Math.max(0, Math.min(7200, requestedTimeSpent)) : 0;

    if (!Number.isSafeInteger(attemptId) || attemptId <= 0 || !Number.isSafeInteger(questionId) || questionId <= 0) {
      return res.status(400).json({ error: 'A valid attempt and question ID are required.' });
    }

    const outcome = await withAuthTransaction(async (tx) => {
      const attempt = (await tx.query<{
        id: number; test_id: number; user_id: number; status: string; server_deadline_at: string;
      }>(
        'SELECT id, test_id, user_id, status, server_deadline_at FROM test_attempts WHERE id = ?', [attemptId]
      ))[0];
      if (!attempt) return { kind: 'missing' as const };
      if (attempt.user_id !== req.user!.id) return { kind: 'forbidden' as const };
      if (attempt.status !== 'in_progress') return { kind: 'submitted' as const, status: attempt.status };
      if (isAttemptExpired(attempt.server_deadline_at)) return { kind: 'expired' as const };
      const validQuestion = (await tx.query<{ id: number }>(
        'SELECT id FROM test_questions WHERE test_id = ? AND question_id = ?', [attempt.test_id, questionId]
      ))[0];
      if (!validQuestion) return { kind: 'invalid_question' as const };

      const updatedAt = new Date().toISOString();
      await tx.execute(
        `INSERT INTO test_attempt_answers
          (attempt_id, question_id, selected_answer, palette_status, time_spent_seconds, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(attempt_id, question_id) DO UPDATE SET
          selected_answer = excluded.selected_answer,
          palette_status = excluded.palette_status,
          time_spent_seconds = excluded.time_spent_seconds,
          updated_at = excluded.updated_at`,
        [attemptId, questionId, selectedAnswer, paletteStatus, timeSpent, updatedAt]
      );
      return { kind: 'saved' as const, deadline: attempt.server_deadline_at };
    });

    if (outcome.kind === 'missing') return res.status(404).json({ error: 'Attempt not found.' });
    if (outcome.kind === 'forbidden') return res.status(403).json({ error: 'Unauthorized attempt modification.' });
    if (outcome.kind === 'submitted') return res.status(409).json({ error: 'Attempt is already submitted.', status: outcome.status });
    if (outcome.kind === 'invalid_question') return res.status(400).json({ error: 'Question does not belong to this examination.' });
    if (outcome.kind === 'expired') {
      await finalizeAttemptSubmission(attemptId, 'auto_submitted', req.user!.email, getClientIp(req));
      return res.status(409).json({
        error: 'Time expired. Your examination has been automatically submitted.', expired: true,
      });
    }
    return res.json({
      ok: true, server_now: new Date().toISOString(),
      remaining_seconds: computeRemainingSeconds(outcome.deadline),
    });
  });

  // Idempotent Transactional Exam Submission
  router.post('/cbt/attempts/:attemptId/submit', requireAuth, async (req: AuthedRequest, res) => {
    const db = getDb();
    const attemptId = Number(req.params.attemptId);
    const attempt = db
      .prepare('SELECT id, user_id, status, server_deadline_at FROM test_attempts WHERE id = ?')
      .get(attemptId) as
      | { id: number; user_id: number; status: string; server_deadline_at: string }
      | undefined;

    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
    if (attempt.user_id !== req.user!.id) {
      return res.status(403).json({ error: 'Unauthorized submission.' });
    }

    const mode = isAttemptExpired(attempt.server_deadline_at) ? 'auto_submitted' : 'submitted';
    const result = await finalizeAttemptSubmission(attemptId, mode, req.user!.email, getClientIp(req));
    return res.json({ ok: true, attemptId, status: mode, resultId: result.id });
  });

  // Result, Authorized Answer Key, Bilingual Explanations & Leaderboard
  router.get('/cbt/attempts/:attemptId/result', requireAuth, async (req: AuthedRequest, res) => {
    const db = getDb();
    const attemptId = Number(req.params.attemptId);
    const attempt = db
      .prepare('SELECT * FROM test_attempts WHERE id = ?')
      .get(attemptId) as Record<string, unknown> | undefined;

    if (!attempt) return res.status(404).json({ error: 'Attempt not found.' });
    const isAdmin =
      req.user!.roles.includes('super_admin') || req.user!.permissions.includes('tests.manage');
    if (attempt.user_id !== req.user!.id && !isAdmin) {
      return res.status(403).json({ error: 'Unauthorized result access.' });
    }

    if (attempt.status === 'in_progress') {
      if (isAttemptExpired(String(attempt.server_deadline_at))) {
        await finalizeAttemptSubmission(attemptId, 'auto_submitted', req.user!.email, getClientIp(req));
      } else {
        return res.status(400).json({ error: 'Result is not available until the examination is submitted.' });
      }
    }

    const resultRow = db
      .prepare('SELECT * FROM test_results WHERE attempt_id = ?')
      .get(attemptId) as Record<string, unknown> | undefined;
    if (!resultRow) return res.status(404).json({ error: 'Result record not found.' });

    const testRow = db
      .prepare(
        `SELECT t.*, e.name_en as exam_name_en, e.name_hi as exam_name_hi
         FROM tests t INNER JOIN exams e ON e.id = t.exam_id WHERE t.id = ?`
      )
      .get(attempt.test_id as number) as Record<string, unknown>;

    const nowMs = Date.now();
    const resultReleased =
      !testRow.result_release_at || new Date(String(testRow.result_release_at)).getTime() <= nowMs;
    const answerKeyReleased =
      Boolean(testRow.show_explanations) &&
      (!testRow.answer_key_release_at || new Date(String(testRow.answer_key_release_at)).getTime() <= nowMs);

    if (!resultReleased && !isAdmin) {
      return res.json({
        pendingRelease: true,
        releaseAt: testRow.result_release_at,
        test: { id: testRow.id, title_en: testRow.title_en, title_hi: testRow.title_hi },
      });
    }

    const leaderboardMe = db
      .prepare('SELECT rank_position, percentile, is_final FROM leaderboard_entries WHERE test_id = ? AND user_id = ?')
      .get(attempt.test_id as number, attempt.user_id as number) as
      | { rank_position: number; percentile: number; is_final: number }
      | undefined;

    const totalParticipants = (
      db
        .prepare('SELECT COUNT(*) as c FROM leaderboard_entries WHERE test_id = ?')
        .get(attempt.test_id as number) as { c: number }
    ).c;

    const topLeaderboard = testRow.leaderboard_public
      ? (
          db
            .prepare(
              `SELECT le.rank_position, le.percentile, le.final_score, le.accuracy, le.time_taken_seconds,
                      le.user_id, u.name as student_name
               FROM leaderboard_entries le
               INNER JOIN users u ON u.id = le.user_id
               WHERE le.test_id = ?
               ORDER BY le.rank_position ASC LIMIT 20`
            )
            .all(attempt.test_id as number) as Array<Record<string, unknown>>
        ).map((e) => ({
          rank_position: e.rank_position,
          percentile: e.percentile,
          final_score: e.final_score,
          accuracy: e.accuracy,
          time_taken_seconds: e.time_taken_seconds,
          display_name: maskStudentName(String(e.student_name)),
          is_current_user: e.user_id === attempt.user_id,
        }))
      : [];

    // Build detailed question solutions ONLY if answer key is authorized for release
    let solutions: Array<Record<string, unknown>> = [];
    if (answerKeyReleased || isAdmin) {
      const qResults: Array<{
        question_id: number;
        status: string;
        marks_awarded: number;
        selected_answer: string | null;
        correct_answer: string;
      }> = JSON.parse(String(resultRow.question_results_json || '[]'));

      const qDetails = db
        .prepare(
          `SELECT q.id, q.question_type, q.question_en, q.question_hi, q.passage_en, q.passage_hi,
                  q.option_a_en, q.option_a_hi, q.option_b_en, q.option_b_hi,
                  q.option_c_en, q.option_c_hi, q.option_d_en, q.option_d_hi,
                  q.correct_answer, q.explanation_en, q.explanation_hi, q.marks, q.negative_marks,
                  s.name_en as subject_name_en, s.name_hi as subject_name_hi
           FROM test_questions tq
           INNER JOIN questions q ON q.id = tq.question_id
           INNER JOIN subjects s ON s.id = q.subject_id
           WHERE tq.test_id = ?
           ORDER BY tq.sort_order ASC`
        )
        .all(attempt.test_id as number) as Array<Record<string, unknown>>;

      const answerTimes = db
        .prepare('SELECT question_id, time_spent_seconds FROM test_attempt_answers WHERE attempt_id = ?')
        .all(attemptId) as Array<{ question_id: number; time_spent_seconds: number }>;
      const timeMap = new Map(answerTimes.map((t) => [Number(t.question_id), Number(t.time_spent_seconds || 0)]));

      const resMap = new Map(qResults.map((r) => [r.question_id, r]));
      solutions = qDetails.map((q) => {
        const evalRow = resMap.get(q.id as number);
        return {
          ...q,
          selected_answer: evalRow?.selected_answer ?? null,
          status: evalRow?.status ?? 'unattempted',
          marks_awarded: evalRow?.marks_awarded ?? 0,
          time_spent_seconds: timeMap.get(Number(q.id)) ?? 0,
        };
      });
    }

    const previousAttempts = db
      .prepare(
        `SELECT r.attempt_id, a.attempt_number, r.final_score, r.max_marks, r.accuracy, r.time_taken_seconds, r.created_at
         FROM test_results r
         INNER JOIN test_attempts a ON a.id = r.attempt_id
         WHERE r.test_id = ? AND r.user_id = ?
         ORDER BY a.attempt_number ASC`
      )
      .all(attempt.test_id as number, attempt.user_id as number);

    const qResultsForPace: Array<{ question_id: number; status: string }> = JSON.parse(
      String(resultRow.question_results_json || '[]')
    );
    const attemptTimesForPace = db
      .prepare('SELECT question_id, time_spent_seconds FROM test_attempt_answers WHERE attempt_id = ?')
      .all(attemptId) as Array<{ question_id: number; time_spent_seconds: number }>;
    const paceTimeMap = new Map(attemptTimesForPace.map((t) => [Number(t.question_id), Number(t.time_spent_seconds || 0)]));
    const cohortRows = db
      .prepare('SELECT time_taken_seconds, final_score FROM test_results WHERE test_id = ? ORDER BY final_score DESC, time_taken_seconds ASC LIMIT 50')
      .all(attempt.test_id as number) as Array<{ time_taken_seconds: number; final_score: number }>;
    const topperTime = cohortRows.length > 0 ? Number(cohortRows[0].time_taken_seconds || 0) : null;
    const paceAnalytics = computeTopperPaceAnalytics({
      studentTimeSeconds: Number(resultRow.time_taken_seconds || 0),
      durationMinutes: Math.max(1, Math.round(Number(testRow.duration_seconds || 1800) / 60)),
      totalQuestions: Number(resultRow.total_questions || qResultsForPace.length || 1),
      cohortTimesSeconds: cohortRows.map((c) => Number(c.time_taken_seconds || 0)),
      topperTimeSeconds: topperTime,
      questionBreakdown: qResultsForPace.map((qr) => ({
        question_id: Number(qr.question_id),
        status: qr.status,
        time_spent_seconds: paceTimeMap.get(Number(qr.question_id)) ?? 0,
      })),
    });
    const paceTagMap = new Map(paceAnalytics.question_times.map((pt) => [pt.question_id, pt.pace_tag]));
    solutions = solutions.map((s) => ({
      ...s,
      pace_tag: paceTagMap.get(Number(s.id)) ?? 'skipped',
    }));

    return res.json({
      pendingRelease: false,
      answerKeyReleased: answerKeyReleased || isAdmin,
      test: {
        id: testRow.id,
        title_en: testRow.title_en,
        title_hi: testRow.title_hi,
        exam_name_en: testRow.exam_name_en,
        exam_name_hi: testRow.exam_name_hi,
        passing_marks: testRow.passing_marks,
        leaderboard_finalized: Boolean(testRow.leaderboard_finalized),
      },
      result: {
        ...resultRow,
        subject_breakdown: JSON.parse(String(resultRow.subject_breakdown_json || '[]')),
        section_breakdown: JSON.parse(String(resultRow.section_breakdown_json || '[]')),
        strong_subjects: JSON.parse(String(resultRow.strong_subjects_json || '[]')),
        weak_subjects: JSON.parse(String(resultRow.weak_subjects_json || '[]')),
      },
      ranking: {
        rank_position: leaderboardMe?.rank_position ?? null,
        percentile: leaderboardMe?.percentile ?? null,
        total_participants: totalParticipants,
        status: testRow.leaderboard_finalized ? 'Final' : 'Preliminary',
      },
      paceAnalytics,
      leaderboard: topLeaderboard,
      previousAttempts,
      solutions,
    });
  });

  // ---------------------------------------------------------------------------
  // 3. STUDENT PHASE 2 HUB & PERFORMANCE ANALYTICS
  // ---------------------------------------------------------------------------
  router.get('/student/exams-hub', requireAuth, async (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    // Auto-submit any expired in-progress attempts for this user
    const openAttempts = db
      .prepare(`SELECT id, server_deadline_at FROM test_attempts WHERE user_id = ? AND status = 'in_progress'`)
      .all(userId) as Array<{ id: number; server_deadline_at: string }>;
    for (const oa of openAttempts) {
      if (isAttemptExpired(oa.server_deadline_at)) {
        await finalizeAttemptSubmission(oa.id, 'auto_submitted', req.user!.email, getClientIp(req));
      }
    }

    const ongoingAttempts = db
      .prepare(
        `SELECT a.id as attempt_id, a.test_id, a.server_deadline_at, a.started_at,
                t.title_en, t.title_hi, t.duration_seconds, t.total_marks
         FROM test_attempts a
         INNER JOIN tests t ON t.id = a.test_id
         WHERE a.user_id = ? AND a.status = 'in_progress'
         ORDER BY a.id DESC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    const completedAttempts = db
      .prepare(
        `SELECT r.attempt_id, r.test_id, r.final_score, r.max_marks, r.accuracy,
                r.correct_answers, r.incorrect_answers, r.unattempted_questions,
                r.time_taken_seconds, r.passed, r.subject_breakdown_json, r.created_at,
                t.title_en, t.title_hi, e.name_en as exam_name_en,
                le.rank_position, le.percentile
         FROM test_results r
         INNER JOIN tests t ON t.id = r.test_id
         INNER JOIN exams e ON e.id = t.exam_id
         LEFT JOIN leaderboard_entries le ON le.attempt_id = r.attempt_id
         WHERE r.user_id = ?
         ORDER BY r.id DESC
         LIMIT 30`
      )
      .all(userId) as Array<Record<string, unknown>>;

    // Aggregate real performance analytics across submitted attempts
    let totalCorrect = 0;
    let totalIncorrect = 0;
    let totalUnattempted = 0;
    let totalTimeSec = 0;
    const subjectAgg = new Map<
      string,
      { name_en: string; name_hi: string; correct: number; attempted: number; score: number; max_marks: number; time_sec: number }
    >();

    for (const row of completedAttempts) {
      totalCorrect += Number(row.correct_answers || 0);
      totalIncorrect += Number(row.incorrect_answers || 0);
      totalUnattempted += Number(row.unattempted_questions || 0);
      totalTimeSec += Number(row.time_taken_seconds || 0);

      const subjs: Array<{
        subject_name_en: string;
        subject_name_hi: string;
        correct: number;
        attempted: number;
        score: number;
        max_marks: number;
        time_spent_seconds: number;
      }> = JSON.parse(String(row.subject_breakdown_json || '[]'));

      for (const s of subjs) {
        const cur = subjectAgg.get(s.subject_name_en) || {
          name_en: s.subject_name_en,
          name_hi: s.subject_name_hi,
          correct: 0,
          attempted: 0,
          score: 0,
          max_marks: 0,
          time_sec: 0,
        };
        cur.correct += s.correct;
        cur.attempted += s.attempted;
        cur.score += s.score;
        cur.max_marks += s.max_marks;
        cur.time_sec += s.time_spent_seconds || 0;
        subjectAgg.set(s.subject_name_en, cur);
      }
    }

    const subjectPerformance = Array.from(subjectAgg.values()).map((s) => ({
      ...s,
      accuracy: s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(1)) : 0,
      score: Number(s.score.toFixed(2)),
    }));

    const strongSubjects = subjectPerformance.filter((s) => s.accuracy >= 70).map((s) => s.name_en);
    const weakSubjects = subjectPerformance.filter((s) => s.accuracy < 60).map((s) => s.name_en);

    const attemptTrend = [...completedAttempts]
      .reverse()
      .map((a, idx) => ({
        label: `#${idx + 1} ${String(a.title_en).slice(0, 18)}`,
        percentage:
          Number(a.max_marks) > 0
            ? Number(((Number(a.final_score) / Number(a.max_marks)) * 100).toFixed(1))
            : 0,
        accuracy: Number(a.accuracy || 0),
        time_taken_seconds: Number(a.time_taken_seconds || 0),
      }));

    // Build My Test Series list (purchased entitlements, subscription-unlocked, or attempted series)
    const seriesMap = new Map<number, { source: 'purchased' | 'subscription' | 'attempted'; status: string; expires_at: string | null }>();
    const directSeriesEnts = db
      .prepare(
        `SELECT product_id, status, expires_at FROM user_product_entitlements
         WHERE user_id = ? AND product_type = 'test_series'`
      )
      .all(userId) as Array<{ product_id: number; status: string; expires_at: string | null }>;
    for (const ent of directSeriesEnts) {
      const expired = ent.expires_at ? new Date(ent.expires_at).getTime() < Date.now() : false;
      seriesMap.set(ent.product_id, {
        source: 'purchased',
        status: ent.status === 'active' && !expired ? 'Active' : ent.status === 'refunded' ? 'Refunded' : 'Expired',
        expires_at: ent.expires_at,
      });
    }

    const activeSubs = db
      .prepare(
        `SELECT s.expires_at, p.includes_all_test_series, p.included_test_series_ids_json
         FROM subscriptions s
         INNER JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.user_id = ? AND s.status = 'active' AND s.expires_at > datetime('now')`
      )
      .all(userId) as Array<{ expires_at: string; includes_all_test_series: number; included_test_series_ids_json: string }>;
    for (const sub of activeSubs) {
      if (sub.includes_all_test_series === 1) {
        const allPublished = db.prepare("SELECT id FROM test_series WHERE status = 'published'").all() as Array<{ id: number }>;
        for (const s of allPublished) {
          if (!seriesMap.has(s.id)) {
            seriesMap.set(s.id, { source: 'subscription', status: 'Active', expires_at: sub.expires_at });
          }
        }
      } else {
        try {
          const ids = JSON.parse(sub.included_test_series_ids_json || '[]') as number[];
          for (const sid of ids) {
            if (!seriesMap.has(sid)) {
              seriesMap.set(sid, { source: 'subscription', status: 'Active', expires_at: sub.expires_at });
            }
          }
        } catch {
          // ignore
        }
      }
    }

    const attemptedSeriesRows = db
      .prepare(
        `SELECT DISTINCT t.test_series_id
         FROM test_attempts a
         INNER JOIN tests t ON t.id = a.test_id
         WHERE a.user_id = ? AND t.test_series_id IS NOT NULL`
      )
      .all(userId) as Array<{ test_series_id: number }>;
    for (const row of attemptedSeriesRows) {
      if (!seriesMap.has(row.test_series_id)) {
        seriesMap.set(row.test_series_id, { source: 'attempted', status: 'Active', expires_at: null });
      }
    }

    const myTestSeries: Array<Record<string, unknown>> = [];
    for (const [seriesId, meta] of seriesMap.entries()) {
      const s = db
        .prepare(
          `SELECT ts.id, ts.slug, ts.title_en, ts.title_hi, ts.series_type, ts.thumbnail_url, ts.is_paid,
                  ts.validity_days, e.name_en as exam_name_en, e.name_hi as exam_name_hi
           FROM test_series ts
           INNER JOIN exams e ON e.id = ts.exam_id
           WHERE ts.id = ?`
        )
        .get(seriesId) as Record<string, unknown> | undefined;
      if (!s) continue;
      const pubTests = db
        .prepare('SELECT id, attempt_limit FROM tests WHERE test_series_id = ? AND is_published = 1')
        .all(seriesId) as Array<{ id: number; attempt_limit: number }>;
      let completedTests = 0;
      let remainingAttemptsTotal = 0;
      for (const pt of pubTests) {
        const done = (
          db.prepare('SELECT COUNT(*) as c FROM test_results WHERE test_id = ? AND user_id = ?').get(pt.id, userId) as { c: number }
        ).c;
        const used = (
          db.prepare('SELECT COUNT(*) as c FROM test_attempts WHERE test_id = ? AND user_id = ?').get(pt.id, userId) as { c: number }
        ).c;
        if (done > 0) completedTests += 1;
        remainingAttemptsTotal += Math.max(0, Number(pt.attempt_limit || 5) - used);
      }
      myTestSeries.push({
        ...s,
        access_source: meta.source,
        access_status: meta.status,
        expires_at: meta.expires_at,
        total_tests: pubTests.length,
        completed_tests: completedTests,
        remaining_attempts_total: remainingAttemptsTotal,
      });
    }

    res.json({
      ongoingAttempts: ongoingAttempts.map((o) => ({
        ...o,
        remaining_seconds: computeRemainingSeconds(String(o.server_deadline_at)),
      })),
      completedAttempts: completedAttempts.map((c) => ({
        attempt_id: c.attempt_id,
        test_id: c.test_id,
        title_en: c.title_en,
        title_hi: c.title_hi,
        exam_name_en: c.exam_name_en,
        final_score: c.final_score,
        max_marks: c.max_marks,
        accuracy: c.accuracy,
        time_taken_seconds: c.time_taken_seconds,
        passed: Boolean(c.passed),
        rank_position: c.rank_position,
        percentile: c.percentile,
        created_at: c.created_at,
      })),
      myTestSeries,
      analytics: {
        totalAttempts: completedAttempts.length,
        overallAccuracy:
          totalCorrect + totalIncorrect > 0
            ? Number(((totalCorrect / (totalCorrect + totalIncorrect)) * 100).toFixed(1))
            : 0,
        totalCorrect,
        totalIncorrect,
        totalUnattempted,
        avgTimeSeconds: completedAttempts.length > 0 ? Math.round(totalTimeSec / completedAttempts.length) : 0,
        subjectPerformance,
        strongSubjects,
        weakSubjects,
        attemptTrend,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // 4. ADMIN QUESTION BANK, CSV BULK IMPORT, TEST SERIES & MONITORING
  // ---------------------------------------------------------------------------
  router.get('/admin/questions', requirePermission(['questions.manage', 'tests.manage', 'dashboard.view']), (req, res) => {
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || 'all').trim();
    const examId = Number(req.query.exam_id || 0);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
    const offset = (page - 1) * limit;

    const where = ['1=1'];
    const params: (string | number)[] = [];
    if (q) {
      where.push('(LOWER(qn.question_en) LIKE ? OR LOWER(qn.question_hi) LIKE ? OR LOWER(qn.tags) LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (status !== 'all') {
      where.push('qn.status = ?');
      params.push(status);
    }
    if (examId > 0) {
      where.push('qn.exam_id = ?');
      params.push(examId);
    }

    const whereSql = where.join(' AND ');
    const total = (db.prepare(`SELECT COUNT(*) as c FROM questions qn WHERE ${whereSql}`).get(...params) as { c: number }).c;

    const items = db
      .prepare(
        `SELECT qn.*, e.name_en as exam_name_en, s.name_en as subject_name_en, t.name_en as topic_name_en
         FROM questions qn
         INNER JOIN exams e ON e.id = qn.exam_id
         INNER JOIN subjects s ON s.id = qn.subject_id
         LEFT JOIN topics t ON t.id = qn.topic_id
         WHERE ${whereSql}
         ORDER BY qn.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  });

  router.post('/admin/questions', requirePermission('questions.manage'), (req: AuthedRequest, res) => {
    const b = req.body || {};
    const examId = Number(b.exam_id);
    const subjectId = Number(b.subject_id);
    const topicId = b.topic_id ? Number(b.topic_id) : null;
    const qType = (b.question_type || 'single_mcq') as QuestionType;
    const questionEn = String(b.question_en || '').trim();
    const questionHi = String(b.question_hi || questionEn).trim();
    const correctAnswer = normalizeAnswerString(qType, String(b.correct_answer || ''));
    const marks = Number(b.marks ?? 2);
    const negativeMarks = Number(b.negative_marks ?? 0.5);
    const difficulty = ['Easy', 'Medium', 'Hard'].includes(b.difficulty) ? b.difficulty : 'Medium';

    if (!examId || !subjectId || questionEn.length < 8 || !correctAnswer) {
      return res.status(400).json({ error: 'Exam, subject, question text (min 8 chars), and correct answer are required.' });
    }
    if (Number.isNaN(marks) || marks <= 0 || Number.isNaN(negativeMarks) || negativeMarks < 0) {
      return res.status(400).json({ error: 'Invalid marks or negative marks.' });
    }

    const db = getDb();
    const exam = db.prepare('SELECT id, category_id FROM exams WHERE id = ?').get(examId) as
      | { id: number; category_id: number }
      | undefined;
    if (!exam) return res.status(400).json({ error: 'Invalid examination selected.' });

    const hash = computeQuestionContentHash(questionEn, subjectId);
    const duplicate = db.prepare('SELECT id FROM questions WHERE content_hash = ?').get(hash) as
      | { id: number }
      | undefined;
    if (duplicate) {
      return res.status(409).json({
        error: `Duplicate question detected (matches existing Question #${duplicate.id}).`,
      });
    }

    const status = req.user!.roles.includes('super_admin') || req.user!.roles.includes('admin')
      ? String(b.status || 'approved')
      : 'review';

    const ins = db
      .prepare(
        `INSERT INTO questions (
          category_id, exam_id, subject_id, topic_id, chapter_name, question_type,
          question_en, question_hi, passage_en, passage_hi, question_image_url, solution_image_url,
          option_a_en, option_a_hi, option_b_en, option_b_hi, option_c_en, option_c_hi, option_d_en, option_d_hi,
          correct_answer, explanation_en, explanation_hi, difficulty, marks, negative_marks,
          language, tags, status, content_hash, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bilingual', ?, ?, ?, ?)`
      )
      .run(
        exam.category_id,
        examId,
        subjectId,
        topicId,
        String(b.chapter_name || '').trim(),
        qType,
        questionEn,
        questionHi,
        String(b.passage_en || '').trim(),
        String(b.passage_hi || '').trim(),
        sanitizeUrl(String(b.question_image_url || '')),
        sanitizeUrl(String(b.solution_image_url || '')),
        String(b.option_a_en || '').trim(),
        String(b.option_a_hi || b.option_a_en || '').trim(),
        String(b.option_b_en || '').trim(),
        String(b.option_b_hi || b.option_b_en || '').trim(),
        String(b.option_c_en || '').trim(),
        String(b.option_c_hi || b.option_c_en || '').trim(),
        String(b.option_d_en || '').trim(),
        String(b.option_d_hi || b.option_d_en || '').trim(),
        correctAnswer,
        String(b.explanation_en || '').trim(),
        String(b.explanation_hi || b.explanation_en || '').trim(),
        difficulty,
        marks,
        negativeMarks,
        String(b.tags || '').trim(),
        status,
        hash,
        req.user!.id
      );

    const qId = Number(ins.lastInsertRowid);
    db.prepare(
      `INSERT INTO question_versions (question_id, version_number, snapshot_json, changed_by_email, change_note)
       VALUES (?, 1, ?, ?, 'Initial creation')`
    ).run(qId, JSON.stringify({ question_en: questionEn, correct_answer: correctAnswer, marks }), req.user!.email);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'question.created',
      entityType: 'question',
      entityId: qId,
      details: `${qType} (${status})`,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ id: qId, status });
  });

  router.post('/admin/questions/:id/status', requirePermission('questions.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const nextStatus = String(req.body?.status || '').trim();
    if (!['draft', 'review', 'approved', 'rejected', 'archived'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }
    const db = getDb();
    const existing = db.prepare('SELECT id, version_number, question_en, correct_answer FROM questions WHERE id = ?').get(id) as
      | { id: number; version_number: number; question_en: string; correct_answer: string }
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Question not found.' });

    const nextVer = existing.version_number + 1;
    db.prepare(
      `UPDATE questions SET status = ?, version_number = ?, approved_by = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(nextStatus, nextVer, nextStatus === 'approved' ? req.user!.id : null, id);

    db.prepare(
      `INSERT INTO question_versions (question_id, version_number, snapshot_json, changed_by_email, change_note)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, nextVer, JSON.stringify({ status: nextStatus }), req.user!.email, `Status changed to ${nextStatus}`);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'question.status_changed',
      entityType: 'question',
      entityId: id,
      details: `-> ${nextStatus}`,
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true, status: nextStatus, version_number: nextVer });
  });

  router.delete('/admin/questions/:id', requirePermission('questions.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.prepare('DELETE FROM questions WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'question.deleted',
      entityType: 'question',
      entityId: id,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  // CSV Template & Export
  router.get('/admin/questions/template-csv', requirePermission(['questions.manage', 'dashboard.view']), (_req, res) => {
    const template = [
      'question_en,question_hi,option_a,option_b,option_c,option_d,correct_answer,explanation_en,explanation_hi,subject,topic,difficulty,question_type,marks,negative_marks,language,tags',
      '"What is 15% of 400?","400 का 15% कितना होता है?","45","60","75","90","B","15/100 * 400 = 60.","15/100 * 400 = 60.","Quantitative Aptitude","Percentage, Profit & Loss","Easy","single_mcq","2","0.5","bilingual","ssc-cgl,percentage"',
    ].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="taiyaridesk_question_template.csv"');
    return res.send(template);
  });

  router.get('/admin/questions/export-csv', requirePermission('questions.manage'), (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT q.id, q.question_en, q.question_hi, q.option_a_en, q.option_b_en, q.option_c_en, q.option_d_en,
                q.correct_answer, q.explanation_en, s.name_en as subject, q.difficulty, q.question_type, q.marks, q.negative_marks, q.status, q.tags
         FROM questions q INNER JOIN subjects s ON s.id = q.subject_id ORDER BY q.id DESC LIMIT 1000`
      )
      .all() as Array<Record<string, unknown>>;

    const header = 'id,question_en,question_hi,option_a,option_b,option_c,option_d,correct_answer,explanation_en,subject,difficulty,question_type,marks,negative_marks,status,tags';
    const body = rows.map((r) =>
      [
        r.id, r.question_en, r.question_hi, r.option_a_en, r.option_b_en, r.option_c_en, r.option_d_en,
        r.correct_answer, r.explanation_en, r.subject, r.difficulty, r.question_type, r.marks, r.negative_marks, r.status, r.tags,
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="taiyaridesk_questions_export.csv"');
    return res.send([header, ...body].join('\n'));
  });

  // CSV Bulk Import Preview & Batched Transactional Commit
  router.post('/admin/questions/import-preview', requirePermission('questions.manage'), (req, res) => {
    const csvText = String(req.body?.csvText || '');
    const db = getDb();
    const existingHashes = new Set(
      (db.prepare('SELECT content_hash FROM questions').all() as Array<{ content_hash: string }>).map(
        (r) => r.content_hash
      )
    );
    const subjects = db.prepare('SELECT id, LOWER(name_en) as name_lower, exam_id FROM subjects').all() as Array<{
      id: number;
      name_lower: string;
      exam_id: number;
    }>;
    const subjLookup = new Map(subjects.map((s) => [s.name_lower, s.id]));

    const report = validateQuestionCsv(csvText, existingHashes, (subjName) => {
      return subjLookup.get(subjName.toLowerCase()) ?? null;
    });

    return res.json(report);
  });

  router.post('/admin/questions/import-commit', requirePermission('questions.manage'), (req: AuthedRequest, res) => {
    const csvText = String(req.body?.csvText || '');
    const fileName = String(req.body?.fileName || 'bulk_upload.csv').slice(0, 120);
    const approveImmediately = Boolean(req.body?.approveImmediately);
    const db = getDb();

    const existingHashes = new Set(
      (db.prepare('SELECT content_hash FROM questions').all() as Array<{ content_hash: string }>).map(
        (r) => r.content_hash
      )
    );
    const subjects = db
      .prepare(
        `SELECT s.id, LOWER(s.name_en) as name_lower, s.exam_id, e.category_id
         FROM subjects s INNER JOIN exams e ON e.id = s.exam_id`
      )
      .all() as Array<{ id: number; name_lower: string; exam_id: number; category_id: number }>;
    const subjByLower = new Map(subjects.map((s) => [s.name_lower, s]));

    const report = validateQuestionCsv(csvText, existingHashes, (name) => subjByLower.get(name.toLowerCase())?.id ?? null);
    const totalRows = report.validRows.length + report.errors.length;
    if (totalRows === 0) {
      return res.status(400).json({ error: 'No rows found in CSV.' });
    }

    db.exec('BEGIN');
    try {
      const batchIns = db
        .prepare(
          `INSERT INTO question_import_batches (actor_user_id, actor_email, file_name, total_rows, imported_rows, failed_rows, duplicate_rows, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'completed')`
        )
        .run(
          req.user!.id,
          req.user!.email,
          fileName,
          totalRows,
          report.validRows.length,
          report.errors.length,
          report.duplicateRowNumbers.length
        );
      const batchId = Number(batchIns.lastInsertRowid);

      const insErr = db.prepare(
        'INSERT INTO question_import_errors (batch_id, row_number, field_name, error_message) VALUES (?, ?, ?, ?)'
      );
      for (const err of report.errors) {
        insErr.run(batchId, err.rowNumber, err.field, err.message);
      }

      const insQ = db.prepare(`
        INSERT INTO questions (
          category_id, exam_id, subject_id, question_type, question_en, question_hi,
          option_a_en, option_a_hi, option_b_en, option_b_hi, option_c_en, option_c_hi, option_d_en, option_d_hi,
          correct_answer, explanation_en, explanation_hi, difficulty, marks, negative_marks,
          language, tags, status, content_hash, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const status = approveImmediately ? 'approved' : 'review';
      for (const row of report.validRows) {
        const subj = subjByLower.get(row.subject.toLowerCase());
        if (!subj) continue;
        const hash = computeQuestionContentHash(row.question_en, subj.id);
        insQ.run(
          subj.category_id,
          subj.exam_id,
          subj.id,
          row.question_type,
          row.question_en,
          row.question_hi,
          row.option_a,
          row.option_a,
          row.option_b,
          row.option_b,
          row.option_c,
          row.option_c,
          row.option_d,
          row.option_d,
          row.correct_answer,
          row.explanation_en,
          row.explanation_hi,
          row.difficulty,
          row.marks,
          row.negative_marks,
          row.language,
          row.tags,
          status,
          hash,
          req.user!.id
        );
      }

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'question.bulk_imported',
        entityType: 'import_batch',
        entityId: batchId,
        details: `Imported ${report.validRows.length}/${totalRows} rows (${report.errors.length} rejected)`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
      return res.status(201).json({
        batchId,
        imported: report.validRows.length,
        failed: report.errors.length,
        duplicates: report.duplicateRowNumbers.length,
        errors: report.errors,
      });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Import batch failed and was rolled back.' });
    }
  });

  router.get('/admin/questions/import-batches', requirePermission(['questions.manage', 'dashboard.view']), (_req, res) => {
    const db = getDb();
    const batches = db.prepare('SELECT * FROM question_import_batches ORDER BY id DESC LIMIT 20').all();
    res.json({ batches });
  });

  // Admin Test Series & Tests Management
  router.get('/admin/test-series', requirePermission(['tests.manage', 'dashboard.view']), (_req, res) => {
    const db = getDb();
    const series = db
      .prepare(
        `SELECT ts.*, e.name_en as exam_name_en, c.name_en as category_name_en,
                (SELECT COUNT(*) FROM tests t WHERE t.test_series_id = ts.id) as test_count
         FROM test_series ts
         INNER JOIN exams e ON e.id = ts.exam_id
         INNER JOIN exam_categories c ON c.id = ts.category_id
         ORDER BY ts.id DESC`
      )
      .all();

    const tests = db
      .prepare(
        `SELECT t.*, e.name_en as exam_name_en, ts.title_en as series_title_en,
                (SELECT COUNT(*) FROM test_questions tq WHERE tq.test_id = t.id) as question_count,
                (SELECT COUNT(*) FROM test_attempts ta WHERE ta.test_id = t.id) as attempt_count
         FROM tests t
         INNER JOIN exams e ON e.id = t.exam_id
         LEFT JOIN test_series ts ON ts.id = t.test_series_id
         ORDER BY t.id DESC`
      )
      .all();

    res.json({ series, tests });
  });

  router.post('/admin/test-series', requirePermission('tests.manage'), (req: AuthedRequest, res) => {
    const b = req.body || {};
    const examId = Number(b.exam_id);
    const titleEn = String(b.title_en || '').trim();
    const titleHi = String(b.title_hi || titleEn).trim();
    const slug = sanitizeSlug(b.slug || titleEn);
    if (!examId || titleEn.length < 4 || !slug) {
      return res.status(400).json({ error: 'Examination and test series title are required.' });
    }

    const db = getDb();
    const exam = db.prepare('SELECT id, category_id FROM exams WHERE id = ?').get(examId) as
      | { id: number; category_id: number }
      | undefined;
    if (!exam) return res.status(400).json({ error: 'Invalid examination.' });
    if (db.prepare('SELECT id FROM test_series WHERE slug = ?').get(slug)) {
      return res.status(409).json({ error: 'Test series slug already exists.' });
    }

    const ins = db
      .prepare(
        `INSERT INTO test_series (
          category_id, exam_id, subject_id, slug, series_code, series_type,
          title_en, title_hi, description_en, description_hi,
          thumbnail_url, instructor_name, difficulty, passing_percentage, validity_days,
          language, is_paid, price_inr, discount_price_inr, status, sort_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .run(
        exam.category_id,
        examId,
        b.subject_id ? Number(b.subject_id) : null,
        slug,
        String(b.series_code || '').trim().toUpperCase().slice(0, 40),
        String(b.series_type || 'full_mock').trim(),
        titleEn,
        titleHi,
        String(b.description_en || '').trim(),
        String(b.description_hi || '').trim(),
        sanitizeUrl(String(b.thumbnail_url || '')),
        String(b.instructor_name || '').trim().slice(0, 120),
        ['Easy', 'Medium', 'Hard', 'Beginner', 'Intermediate', 'Advanced'].includes(String(b.difficulty)) ? String(b.difficulty) : 'Medium',
        Math.max(0, Math.min(100, Number(b.passing_percentage ?? 35))),
        Math.max(1, Number(b.validity_days || 365)),
        String(b.language || 'Bilingual (EN/HI)').trim(),
        b.is_paid ? 1 : 0,
        Math.max(0, Number(b.price_inr || 0)),
        Math.max(0, Number(b.discount_price_inr || 0)),
        ['draft', 'published', 'archived'].includes(String(b.status)) ? String(b.status) : 'published',
        Number(b.sort_order || 0)
      );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'test_series.created',
      entityType: 'test_series',
      entityId: Number(ins.lastInsertRowid),
      details: titleEn,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ id: Number(ins.lastInsertRowid), slug });
  });

  router.put('/admin/test-series/:id', requirePermission('tests.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM test_series WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Test series not found.' });

    const b = req.body || {};
    const examId = b.exam_id ? Number(b.exam_id) : Number(existing.exam_id);
    const exam = db.prepare('SELECT id, category_id FROM exams WHERE id = ?').get(examId) as
      | { id: number; category_id: number }
      | undefined;
    if (!exam) return res.status(400).json({ error: 'Invalid examination.' });

    const titleEn = String(b.title_en ?? existing.title_en).trim();
    const titleHi = String(b.title_hi ?? existing.title_hi).trim();
    const slug = b.slug ? sanitizeSlug(b.slug) : String(existing.slug);
    if (!titleEn || titleEn.length < 4 || !slug) {
      return res.status(400).json({ error: 'Valid test series title and slug are required.' });
    }
    const slugClash = db.prepare('SELECT id FROM test_series WHERE slug = ? AND id != ?').get(slug, id);
    if (slugClash) return res.status(409).json({ error: 'Another test series already uses this slug.' });

    db.prepare(
      `UPDATE test_series SET
        category_id = ?, exam_id = ?, subject_id = ?, slug = ?, series_code = ?, series_type = ?,
        title_en = ?, title_hi = ?, description_en = ?, description_hi = ?,
        thumbnail_url = ?, instructor_name = ?, difficulty = ?, passing_percentage = ?, validity_days = ?,
        language = ?, is_paid = ?, price_inr = ?, discount_price_inr = ?, status = ?, sort_order = ?,
        updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      exam.category_id,
      examId,
      b.subject_id !== undefined ? (b.subject_id ? Number(b.subject_id) : null) : (existing.subject_id as number | null),
      slug,
      String(b.series_code ?? existing.series_code ?? '').trim().toUpperCase().slice(0, 40),
      String(b.series_type ?? existing.series_type ?? 'full_mock').trim(),
      titleEn,
      titleHi,
      String(b.description_en ?? existing.description_en ?? '').trim(),
      String(b.description_hi ?? existing.description_hi ?? '').trim(),
      b.thumbnail_url !== undefined ? sanitizeUrl(String(b.thumbnail_url || '')) : String(existing.thumbnail_url || ''),
      String(b.instructor_name ?? existing.instructor_name ?? '').trim().slice(0, 120),
      String(b.difficulty ?? existing.difficulty ?? 'Medium'),
      Math.max(0, Math.min(100, Number(b.passing_percentage ?? existing.passing_percentage ?? 35))),
      Math.max(1, Number(b.validity_days ?? existing.validity_days ?? 365)),
      String(b.language ?? existing.language ?? 'Bilingual (EN/HI)').trim(),
      b.is_paid !== undefined ? (b.is_paid ? 1 : 0) : Number(existing.is_paid || 0),
      Math.max(0, Number(b.price_inr ?? existing.price_inr ?? 0)),
      Math.max(0, Number(b.discount_price_inr ?? existing.discount_price_inr ?? 0)),
      ['draft', 'published', 'archived'].includes(String(b.status)) ? String(b.status) : String(existing.status),
      Number(b.sort_order ?? existing.sort_order ?? 0),
      id
    );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'test_series.updated',
      entityType: 'test_series',
      entityId: id,
      details: titleEn,
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true, id, slug });
  });

  router.post('/admin/test-series/:id/duplicate', requirePermission('tests.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const src = db.prepare('SELECT * FROM test_series WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!src) return res.status(404).json({ error: 'Test series not found.' });

    const newSlug = `${String(src.slug)}-copy-${Date.now().toString().slice(-5)}`;
    const newCode = src.series_code ? `${String(src.series_code)}-COPY` : '';
    const ins = db
      .prepare(
        `INSERT INTO test_series (
          category_id, exam_id, subject_id, slug, series_code, series_type,
          title_en, title_hi, description_en, description_hi,
          thumbnail_url, instructor_name, difficulty, passing_percentage, validity_days,
          language, is_paid, price_inr, discount_price_inr, status, sort_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, datetime('now'))`
      )
      .run(
        Number(src.category_id),
        Number(src.exam_id),
        src.subject_id != null ? Number(src.subject_id) : null,
        newSlug,
        newCode,
        String(src.series_type || 'full_mock'),
        `${String(src.title_en)} (Copy)`,
        `${String(src.title_hi)} (प्रतिलिपि)`,
        String(src.description_en || ''),
        String(src.description_hi || ''),
        String(src.thumbnail_url || ''),
        String(src.instructor_name || ''),
        String(src.difficulty || 'Medium'),
        Number(src.passing_percentage ?? 35),
        Number(src.validity_days ?? 365),
        String(src.language || 'Bilingual (EN/HI)'),
        Number(src.is_paid ?? 0),
        Number(src.price_inr ?? 0),
        Number(src.discount_price_inr ?? 0),
        Number(src.sort_order ?? 0)
      );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'test_series.duplicated',
      entityType: 'test_series',
      entityId: Number(ins.lastInsertRowid),
      details: `Duplicated from #${id}`,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ id: Number(ins.lastInsertRowid), slug: newSlug });
  });

  router.delete('/admin/test-series/:id', requirePermission('tests.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT id, title_en FROM test_series WHERE id = ?').get(id) as
      | { id: number; title_en: string }
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Test series not found.' });

    const attemptCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM test_attempts ta
           INNER JOIN tests t ON t.id = ta.test_id
           WHERE t.test_series_id = ?`
        )
        .get(id) as { c: number }
    ).c;
    if (attemptCount > 0) {
      return res.status(409).json({
        error: `Cannot delete "${existing.title_en}" because ${attemptCount} student attempt(s) exist. Archive it instead.`,
      });
    }

    const activeEnts = (
      db
        .prepare("SELECT COUNT(*) as c FROM user_product_entitlements WHERE product_type = 'test_series' AND product_id = ? AND status = 'active'")
        .get(id) as { c: number }
    ).c;
    if (activeEnts > 0) {
      return res.status(409).json({
        error: `Cannot delete "${existing.title_en}" because ${activeEnts} active student purchase(s) exist. Archive it instead.`,
      });
    }

    db.prepare('DELETE FROM test_series WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'test_series.deleted',
      entityType: 'test_series',
      entityId: id,
      details: existing.title_en,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.post('/admin/tests', requirePermission('tests.manage'), (req: AuthedRequest, res) => {
    const b = req.body || {};
    const examId = Number(b.exam_id);
    const seriesId = b.test_series_id ? Number(b.test_series_id) : null;
    const titleEn = String(b.title_en || '').trim();
    const titleHi = String(b.title_hi || titleEn).trim();
    const durationSec = Number(b.duration_seconds || 900);
    const passingMarks = Number(b.passing_marks ?? 0);
    const questionIds: number[] = Array.isArray(b.question_ids) ? b.question_ids.map(Number).filter(Boolean) : [];
    const wantPublish = Boolean(b.is_published);
    const slug = sanitizeSlug(b.slug || `${titleEn}-${Date.now().toString().slice(-4)}`);

    if (!examId || titleEn.length < 4 || durationSec < 60) {
      return res.status(400).json({ error: 'Exam, test title (min 4 chars), and duration (>= 60s) are required.' });
    }

    const db = getDb();
    // Validate test configuration before publishing
    let approvedQuestions: Array<{ id: number; marks: number }> = [];
    if (questionIds.length > 0) {
      const placeholders = questionIds.map(() => '?').join(',');
      approvedQuestions = db
        .prepare(`SELECT id, marks FROM questions WHERE id IN (${placeholders}) AND status = 'approved'`)
        .all(...questionIds) as Array<{ id: number; marks: number }>;
    }

    if (wantPublish && approvedQuestions.length === 0) {
      return res.status(400).json({
        error: 'Cannot publish a test without at least one approved question attached.',
      });
    }

    const computedTotalMarks = approvedQuestions.reduce((acc, q) => acc + Number(q.marks), 0);

    db.exec('BEGIN');
    try {
      const ins = db
        .prepare(
          `INSERT INTO tests (
            test_series_id, exam_id, slug, title_en, title_hi, test_type,
            duration_seconds, total_marks, passing_marks, negative_marking,
            randomize_questions, randomize_options, attempt_limit, is_free, is_published, leaderboard_public
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(
          seriesId,
          examId,
          slug,
          titleEn,
          titleHi,
          String(b.test_type || 'full_mock'),
          durationSec,
          computedTotalMarks > 0 ? computedTotalMarks : Number(b.total_marks || 10),
          passingMarks,
          b.negative_marking === false ? 0 : 1,
          b.randomize_questions ? 1 : 0,
          b.randomize_options ? 1 : 0,
          Math.max(1, Number(b.attempt_limit || 5)),
          b.is_free === false ? 0 : 1,
          wantPublish ? 1 : 0
        );
      const testId = Number(ins.lastInsertRowid);

      const secIns = db
        .prepare('INSERT INTO test_sections (test_id, name_en, name_hi, sort_order) VALUES (?, ?, ?, 1)')
        .run(testId, String(b.section_name_en || 'Main Section'), String(b.section_name_hi || 'मुख्य खंड'));
      const secId = Number(secIns.lastInsertRowid);

      const insTq = db.prepare(
        'INSERT OR IGNORE INTO test_questions (test_id, section_id, question_id, sort_order) VALUES (?, ?, ?, ?)'
      );
      approvedQuestions.forEach((q, idx) => insTq.run(testId, secId, q.id, idx + 1));

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'test.created',
        entityType: 'test',
        entityId: testId,
        details: `${titleEn} (${approvedQuestions.length} Qs, published=${wantPublish})`,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.status(201).json({ id: testId, question_count: approvedQuestions.length });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Failed to create examination.' });
    }
  });

  router.put('/admin/tests/:id', requirePermission('tests.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM tests WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Test not found.' });

    const b = req.body || {};
    const titleEn = String(b.title_en ?? existing.title_en).trim();
    const titleHi = String(b.title_hi ?? existing.title_hi).trim();
    const durationSec = Math.max(60, Number(b.duration_seconds ?? existing.duration_seconds ?? 900));
    const passingMarks = Number(b.passing_marks ?? existing.passing_marks ?? 0);
    const wantPublish = b.is_published !== undefined ? Boolean(b.is_published) : Boolean(existing.is_published);
    const questionCount = (
      db.prepare('SELECT COUNT(*) as c FROM test_questions WHERE test_id = ?').get(id) as { c: number }
    ).c;

    if (wantPublish && questionCount === 0 && (!Array.isArray(b.question_ids) || b.question_ids.length === 0)) {
      return res.status(400).json({ error: 'Cannot publish a test without at least one approved question attached.' });
    }

    db.exec('BEGIN');
    try {
      let computedTotalMarks = Number(b.total_marks ?? existing.total_marks ?? 10);
      if (Array.isArray(b.question_ids)) {
        const qIds: number[] = b.question_ids.map(Number).filter(Boolean);
        let approvedQuestions: Array<{ id: number; marks: number }> = [];
        if (qIds.length > 0) {
          const placeholders = qIds.map(() => '?').join(',');
          approvedQuestions = db
            .prepare(`SELECT id, marks FROM questions WHERE id IN (${placeholders}) AND status = 'approved'`)
            .all(...qIds) as Array<{ id: number; marks: number }>;
        }
        let secRow = db.prepare('SELECT id FROM test_sections WHERE test_id = ? ORDER BY sort_order ASC LIMIT 1').get(id) as
          | { id: number }
          | undefined;
        if (!secRow) {
          const secIns = db
            .prepare("INSERT INTO test_sections (test_id, name_en, name_hi, sort_order) VALUES (?, 'Main Section', 'मुख्य खंड', 1)")
            .run(id);
          secRow = { id: Number(secIns.lastInsertRowid) };
        }
        db.prepare('DELETE FROM test_questions WHERE test_id = ?').run(id);
        const insTq = db.prepare('INSERT OR IGNORE INTO test_questions (test_id, section_id, question_id, sort_order) VALUES (?, ?, ?, ?)');
        approvedQuestions.forEach((q, idx) => insTq.run(id, secRow!.id, q.id, idx + 1));
        if (approvedQuestions.length > 0) {
          computedTotalMarks = approvedQuestions.reduce((acc, q) => acc + Number(q.marks), 0);
        }
      }

      db.prepare(
        `UPDATE tests SET
          test_series_id = ?, exam_id = ?, title_en = ?, title_hi = ?, test_type = ?,
          instructions_en = ?, instructions_hi = ?, duration_seconds = ?, total_marks = ?, passing_marks = ?,
          negative_marking = ?, randomize_questions = ?, randomize_options = ?, attempt_limit = ?,
          is_free = ?, is_published = ?, starts_at = ?, ends_at = ?, language_mode = ?
         WHERE id = ?`
      ).run(
        b.test_series_id !== undefined ? (b.test_series_id ? Number(b.test_series_id) : null) : (existing.test_series_id as number | null),
        b.exam_id ? Number(b.exam_id) : Number(existing.exam_id),
        titleEn,
        titleHi,
        String(b.test_type ?? existing.test_type ?? 'full_mock'),
        String(b.instructions_en ?? existing.instructions_en ?? ''),
        String(b.instructions_hi ?? existing.instructions_hi ?? ''),
        durationSec,
        computedTotalMarks,
        passingMarks,
        b.negative_marking !== undefined ? (b.negative_marking ? 1 : 0) : Number(existing.negative_marking ?? 1),
        b.randomize_questions !== undefined ? (b.randomize_questions ? 1 : 0) : Number(existing.randomize_questions ?? 0),
        b.randomize_options !== undefined ? (b.randomize_options ? 1 : 0) : Number(existing.randomize_options ?? 0),
        Math.max(1, Number(b.attempt_limit ?? existing.attempt_limit ?? 5)),
        b.is_free !== undefined ? (b.is_free ? 1 : 0) : Number(existing.is_free ?? 1),
        wantPublish ? 1 : 0,
        b.starts_at !== undefined ? (b.starts_at || null) : (existing.starts_at ?? null),
        b.ends_at !== undefined ? (b.ends_at || null) : (existing.ends_at ?? null),
        String(b.language_mode ?? existing.language_mode ?? 'bilingual'),
        id
      );

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'test.updated',
        entityType: 'test',
        entityId: id,
        details: titleEn,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.json({ ok: true, id });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Failed to update examination.' });
    }
  });

  router.delete('/admin/tests/:id', requirePermission('tests.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT id, title_en FROM tests WHERE id = ?').get(id) as
      | { id: number; title_en: string }
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Test not found.' });

    const attemptCount = (
      db.prepare('SELECT COUNT(*) as c FROM test_attempts WHERE test_id = ?').get(id) as { c: number }
    ).c;
    if (attemptCount > 0) {
      return res.status(409).json({
        error: `Cannot delete "${existing.title_en}" because ${attemptCount} student attempt(s) exist. Unpublish it instead.`,
      });
    }

    db.prepare('DELETE FROM tests WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'test.deleted',
      entityType: 'test',
      entityId: id,
      details: existing.title_en,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  // Admin Attempt Monitoring & Leaderboard Settings
  router.get('/admin/attempts', requirePermission(['tests.manage', 'dashboard.view']), (_req, res) => {
    const db = getDb();
    const attempts = db
      .prepare(
        `SELECT a.id, a.test_id, a.status, a.started_at, a.submitted_at, a.time_taken_seconds,
                u.name as student_name, u.email as student_email,
                t.title_en as test_title, r.final_score, r.max_marks, r.accuracy
         FROM test_attempts a
         INNER JOIN users u ON u.id = a.user_id
         INNER JOIN tests t ON t.id = a.test_id
         LEFT JOIN test_results r ON r.attempt_id = a.id
         ORDER BY a.id DESC LIMIT 40`
      )
      .all();
    res.json({ attempts });
  });

  router.put('/admin/tests/:id/leaderboard-settings', requirePermission('tests.manage'), async (req: AuthedRequest, res) => {
    const testId = Number(req.params.id);
    if (!Number.isSafeInteger(testId) || testId <= 0) return res.status(400).json({ error: 'Invalid test ID.' });
    const isPublic = req.body?.leaderboard_public ? 1 : 0;
    const isFinal = req.body?.leaderboard_finalized ? 1 : 0;
    await withAuthTransaction(async (tx) => {
      await tx.execute(
        'UPDATE tests SET leaderboard_public = ?, leaderboard_finalized = ? WHERE id = ?',
        [isPublic, isFinal, testId]
      );
      await recomputeTestLeaderboard(tx, testId);
      await tx.execute(
        `INSERT INTO audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          req.user!.id, req.user!.email, 'leaderboard.settings_updated', 'test', String(testId),
          `public=${isPublic}, finalized=${isFinal}`, getClientIp(req),
        ]
      );
    });
    return res.json({ ok: true });
  });

  return router;
}
