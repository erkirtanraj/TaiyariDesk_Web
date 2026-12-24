import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { getDb, logAudit, sqliteRateLimitStore } from './db.ts';
import {
  ADMIN_AI_MODEL,
  draftCourseBlueprintWithAi,
  draftCurrentAffairsWithAi,
  draftQuestionsWithAi,
  generateCurrentAffairsQuizWithAi,
} from './geminiService.ts';
import { PRIVATE_MATERIALS_DIR, ensurePrivateVaultDirs } from './phase3Db.ts';
import {
  buildWeakTopicPlan,
  computeStudyStreak,
  detectMediaMagicBytes,
  decodeBase64Upload,
  gradeCurrentAffairsQuiz,
  isGeminiKeyConfigured,
  sanitizeUploadedStorageName,
  type SubjectPerfInput,
} from './phase5Engine.ts';
import {
  getClientIp,
  requireAuth,
  requirePermission,
  resolveBearerUser,
  type AuthedRequest,
} from './routes.ts';
import { createPersistentRateLimiter, sanitizeSlug, sanitizeUrl } from './security.ts';

export const PUBLIC_UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'public-uploads', 'images');

export function ensurePublicUploadsDir(): void {
  fs.mkdirSync(PUBLIC_UPLOADS_DIR, { recursive: true });
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function recordStudyActivity(
  db: ReturnType<typeof getDb>,
  userId: number,
  delta: { minutes?: number; questions?: number; quizzes?: number; lessons?: number }
): void {
  const date = todayIsoDate();
  db.prepare(
    `INSERT INTO student_study_activity (user_id, activity_date, minutes_studied, questions_practiced, quizzes_completed, lessons_completed)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, activity_date) DO UPDATE SET
       minutes_studied = minutes_studied + excluded.minutes_studied,
       questions_practiced = questions_practiced + excluded.questions_practiced,
       quizzes_completed = quizzes_completed + excluded.quizzes_completed,
       lessons_completed = lessons_completed + excluded.lessons_completed,
       updated_at = datetime('now')`
  ).run(
    userId,
    date,
    Math.max(0, Math.round(delta.minutes || 0)),
    Math.max(0, Math.round(delta.questions || 0)),
    Math.max(0, Math.round(delta.quizzes || 0)),
    Math.max(0, Math.round(delta.lessons || 0))
  );
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw || '')) as T;
  } catch {
    return fallback;
  }
}

export function createPhase5Router() {
  const router = express.Router();

  // ===========================================================================
  // PUBLIC CURRENT AFFAIRS FEED & LINKED PRACTICE QUIZ
  // ===========================================================================

  router.get('/public/current-affairs', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const category = String(req.query.category || 'all').trim().toLowerCase();
    const date = String(req.query.date || '').trim();
    const importance = String(req.query.importance || 'all').trim().toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

    const where: string[] = ["status = 'published'"];
    const params: Array<string | number> = [];

    if (category && category !== 'all') {
      where.push('category = ?');
      params.push(category);
    }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      where.push('publish_date = ?');
      params.push(date);
    }
    if (importance && importance !== 'all') {
      where.push('importance = ?');
      params.push(importance);
    }
    if (q) {
      where.push('(LOWER(title_en) LIKE ? OR LOWER(title_hi) LIKE ? OR LOWER(exam_tags) LIKE ? OR LOWER(summary_en) LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    const rows = db
      .prepare(
        `SELECT id, slug, publish_date, category, title_en, title_hi, summary_en, summary_hi,
                source_label, image_url, importance, exam_tags, quiz_questions_json
         FROM current_affairs
         WHERE ${where.join(' AND ')}
         ORDER BY publish_date DESC, id DESC
         LIMIT ?`
      )
      .all(...params, limit) as Array<Record<string, unknown>>;

    const attemptedMap = new Map<number, { score: number; total: number; completed_at: string }>();
    if (user) {
      const attempts = db
        .prepare(
          `SELECT article_id, score, total, completed_at
           FROM current_affairs_quiz_attempts
           WHERE user_id = ?
           ORDER BY id ASC`
        )
        .all(user.id) as Array<{ article_id: number; score: number; total: number; completed_at: string }>;
      for (const a of attempts) {
        attemptedMap.set(a.article_id, { score: a.score, total: a.total, completed_at: a.completed_at });
      }
    }

    const categories = db
      .prepare("SELECT category, COUNT(*) as count FROM current_affairs WHERE status = 'published' GROUP BY category ORDER BY count DESC")
      .all() as Array<{ category: string; count: number }>;

    const articles = rows.map((r) => {
      const quizArr = safeJsonParse<Array<Record<string, unknown>>>(r.quiz_questions_json, []);
      return {
        id: Number(r.id),
        slug: String(r.slug),
        publish_date: String(r.publish_date),
        category: String(r.category),
        title_en: String(r.title_en),
        title_hi: String(r.title_hi),
        summary_en: String(r.summary_en || ''),
        summary_hi: String(r.summary_hi || ''),
        source_label: String(r.source_label || ''),
        image_url: String(r.image_url || ''),
        importance: String(r.importance || 'high'),
        exam_tags: String(r.exam_tags || ''),
        quiz_count: quizArr.length,
        my_attempt: attemptedMap.get(Number(r.id)) || null,
      };
    });

    return res.json({ articles, categories });
  });

  router.get('/public/current-affairs/:slug', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const slug = String(req.params.slug || '').trim();
    const row = db
      .prepare("SELECT * FROM current_affairs WHERE slug = ? AND status = 'published'")
      .get(slug) as Record<string, unknown> | undefined;

    if (!row) return res.status(404).json({ error: 'Current affairs article not found.' });

    const quizRaw = safeJsonParse<Array<Record<string, unknown>>>(row.quiz_questions_json, []);
    const quizQuestions = quizRaw.map((q, idx) => ({
      index: idx,
      question_en: String(q.question_en || ''),
      question_hi: String(q.question_hi || q.question_en || ''),
      option_a_en: String(q.option_a_en || ''),
      option_a_hi: String(q.option_a_hi || q.option_a_en || ''),
      option_b_en: String(q.option_b_en || ''),
      option_b_hi: String(q.option_b_hi || q.option_b_en || ''),
      option_c_en: String(q.option_c_en || ''),
      option_c_hi: String(q.option_c_hi || q.option_c_en || ''),
      option_d_en: String(q.option_d_en || ''),
      option_d_hi: String(q.option_d_hi || q.option_d_en || ''),
    }));

    const latestAttempt = user
      ? (db
          .prepare(
            `SELECT score, total, answers_json, completed_at
             FROM current_affairs_quiz_attempts
             WHERE user_id = ? AND article_id = ?
             ORDER BY id DESC LIMIT 1`
          )
          .get(user.id, Number(row.id)) as Record<string, unknown> | undefined) || null
      : null;

    return res.json({
      article: {
        id: Number(row.id),
        slug: String(row.slug),
        publish_date: String(row.publish_date),
        category: String(row.category),
        title_en: String(row.title_en),
        title_hi: String(row.title_hi),
        summary_en: String(row.summary_en || ''),
        summary_hi: String(row.summary_hi || ''),
        body_en: String(row.body_en || ''),
        body_hi: String(row.body_hi || ''),
        source_label: String(row.source_label || ''),
        image_url: String(row.image_url || ''),
        importance: String(row.importance || 'high'),
        exam_tags: String(row.exam_tags || ''),
      },
      quizQuestions,
      latestAttempt: latestAttempt
        ? {
            score: Number(latestAttempt.score),
            total: Number(latestAttempt.total),
            completed_at: String(latestAttempt.completed_at),
          }
        : null,
    });
  });

  router.post('/student/current-affairs/:id/quiz-submit', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const articleId = Number(req.params.id);
    const row = db
      .prepare("SELECT id, quiz_questions_json FROM current_affairs WHERE id = ? AND status = 'published'")
      .get(articleId) as { id: number; quiz_questions_json: string } | undefined;
    if (!row) return res.status(404).json({ error: 'Article not found.' });

    const quiz = safeJsonParse<Array<{ correct_answer: string; explanation_en?: string; explanation_hi?: string }>>(
      row.quiz_questions_json,
      []
    );
    if (quiz.length === 0) {
      return res.status(400).json({ error: 'This article has no linked quiz questions.' });
    }

    const submitted = (req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {}) as Record<string, string>;
    const graded = gradeCurrentAffairsQuiz(quiz, submitted);

    db.prepare(
      `INSERT INTO current_affairs_quiz_attempts (article_id, user_id, score, total, answers_json)
       VALUES (?, ?, ?, ?, ?)`
    ).run(articleId, req.user!.id, graded.score, graded.total, JSON.stringify(submitted));

    recordStudyActivity(db, req.user!.id, {
      minutes: Math.max(3, graded.total * 2),
      questions: graded.total,
      quizzes: 1,
    });

    const solutions = graded.details.map((d, idx) => ({
      ...d,
      explanation_en: String(quiz[idx]?.explanation_en || ''),
      explanation_hi: String(quiz[idx]?.explanation_hi || quiz[idx]?.explanation_en || ''),
    }));

    return res.json({
      score: graded.score,
      total: graded.total,
      accuracy: graded.total > 0 ? Math.round((graded.score / graded.total) * 100) : 0,
      solutions,
    });
  });

  const aiQuizRateLimit = createPersistentRateLimiter(sqliteRateLimitStore, {
    prefix: 'ai_ca_quiz',
    windowMs: 5 * 60 * 1000,
    maxRequests: 6,
    keyFn: (req) => String((req as AuthedRequest).user?.id || req.ip || 'anon'),
    message: 'Rate limit reached: please wait a couple of minutes before generating another AI quiz.',
  });
  const adminAiRateLimit = createPersistentRateLimiter(sqliteRateLimitStore, {
    prefix: 'ai_admin_draft',
    windowMs: 5 * 60 * 1000,
    maxRequests: 20,
    keyFn: (req) => String((req as AuthedRequest).user?.id || req.ip || 'anon'),
    message: 'AI drafting rate limit reached. Please wait a minute and retry.',
  });

  router.post('/student/current-affairs/ai-quiz-generate', requireAuth, aiQuizRateLimit, async (req: AuthedRequest, res) => {

    const db = getDb();
    const articleIdRaw = req.body?.article_id;
    const articleId = articleIdRaw ? Number(articleIdRaw) : 0;
    let topic = String(req.body?.topic || '').trim().slice(0, 140);
    let category = String(req.body?.category || 'national').trim().toLowerCase().slice(0, 40);
    let articleContext = '';

    if (articleId > 0) {
      const row = db
        .prepare(
          "SELECT category, title_en, summary_en, body_en FROM current_affairs WHERE id = ? AND status = 'published'"
        )
        .get(articleId) as
        | { category: string; title_en: string; summary_en: string; body_en: string }
        | undefined;
      if (!row) return res.status(404).json({ error: 'Current affairs article not found.' });
      topic = topic || row.title_en;
      category = row.category || category;
      articleContext = `${row.title_en}\n${row.summary_en}\n${row.body_en}`;
    }

    if (topic.length < 3) {
      return res.status(400).json({ error: 'Please enter a current affairs topic (at least 3 characters).' });
    }

    const difficulty = ['Easy', 'Medium', 'Hard'].includes(String(req.body?.difficulty))
      ? String(req.body.difficulty)
      : 'Medium';
    const count = Math.max(1, Math.min(5, Math.round(Number(req.body?.count) || 3)));

    if (!isGeminiKeyConfigured()) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets. Add it to enable AI quiz generation.',
      });
    }

    try {
      const questions = await generateCurrentAffairsQuizWithAi({
        topic,
        category,
        articleContext,
        count,
        difficulty,
      });
      return res.json({
        model: ADMIN_AI_MODEL,
        topic,
        category,
        difficulty,
        questions,
      });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      return res.status(code).json({ error: err instanceof Error ? err.message : 'AI quiz generation failed.' });
    }
  });

  router.post('/student/current-affairs/ai-quiz-complete', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const safeQuestions = Math.max(1, Math.min(5, Math.round(Number(req.body?.questionCount) || 3)));
    const safeMinutes = Math.max(2, Math.min(10, safeQuestions * 2));
    recordStudyActivity(db, req.user!.id, {
      minutes: safeMinutes,
      questions: safeQuestions,
      quizzes: 1,
    });
    return res.json({ ok: true, recordedMinutes: safeMinutes, recordedQuestions: safeQuestions });
  });

  // ===========================================================================
  // ADMIN CURRENT AFFAIRS CRUD
  // ===========================================================================

  router.get('/admin/current-affairs', requirePermission(['cms.manage', 'cms.view', 'dashboard.view']), (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM current_affairs ORDER BY publish_date DESC, id DESC LIMIT 100')
      .all() as Array<Record<string, unknown>>;
    return res.json({
      articles: rows.map((r) => ({
        ...r,
        quiz_questions: safeJsonParse(r.quiz_questions_json, []),
      })),
    });
  });

  router.post('/admin/current-affairs', requirePermission(['cms.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    const b = req.body || {};
    const titleEn = String(b.title_en || '').trim();
    if (titleEn.length < 4) return res.status(400).json({ error: 'English title (min 4 chars) is required.' });
    const titleHi = String(b.title_hi || titleEn).trim();
    const slugBase = sanitizeSlug(b.slug || titleEn) || 'daily-brief';
    const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
    const publishDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.publish_date || '')) ? String(b.publish_date) : todayIsoDate();
    const imageUrl = b.image_url ? sanitizeUrl(String(b.image_url)) : '';
    const quiz = Array.isArray(b.quiz_questions) ? b.quiz_questions : [];

    const ins = db
      .prepare(
        `INSERT INTO current_affairs
         (slug, publish_date, category, title_en, title_hi, summary_en, summary_hi, body_en, body_hi,
          source_label, image_url, importance, exam_tags, status, quiz_questions_json, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        slug,
        publishDate,
        String(b.category || 'national').toLowerCase(),
        titleEn,
        titleHi,
        String(b.summary_en || '').trim(),
        String(b.summary_hi || b.summary_en || '').trim(),
        String(b.body_en || '').trim(),
        String(b.body_hi || b.body_en || '').trim(),
        String(b.source_label || '').trim(),
        imageUrl,
        ['critical', 'high', 'medium'].includes(String(b.importance)) ? String(b.importance) : 'high',
        String(b.exam_tags || 'SSC,Railway,State PSC').trim(),
        ['draft', 'published', 'archived'].includes(String(b.status)) ? String(b.status) : 'published',
        JSON.stringify(quiz),
        req.user!.id
      );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'current_affairs.created',
      entityType: 'current_affairs',
      entityId: Number(ins.lastInsertRowid),
      details: titleEn,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ id: Number(ins.lastInsertRowid), slug });
  });

  router.put('/admin/current-affairs/:id', requirePermission(['cms.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM current_affairs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Article not found.' });
    const b = req.body || {};

    db.prepare(
      `UPDATE current_affairs SET
        publish_date = ?, category = ?, title_en = ?, title_hi = ?,
        summary_en = ?, summary_hi = ?, body_en = ?, body_hi = ?,
        source_label = ?, image_url = ?, importance = ?, exam_tags = ?,
        status = ?, quiz_questions_json = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      /^\d{4}-\d{2}-\d{2}$/.test(String(b.publish_date || '')) ? String(b.publish_date) : String(existing.publish_date),
      String(b.category ?? existing.category).toLowerCase(),
      String(b.title_en ?? existing.title_en).trim(),
      String(b.title_hi ?? existing.title_hi).trim(),
      String(b.summary_en ?? existing.summary_en ?? ''),
      String(b.summary_hi ?? existing.summary_hi ?? ''),
      String(b.body_en ?? existing.body_en ?? ''),
      String(b.body_hi ?? existing.body_hi ?? ''),
      String(b.source_label ?? existing.source_label ?? ''),
      b.image_url !== undefined ? sanitizeUrl(String(b.image_url || '')) : String(existing.image_url || ''),
      String(b.importance ?? existing.importance ?? 'high'),
      String(b.exam_tags ?? existing.exam_tags ?? ''),
      ['draft', 'published', 'archived'].includes(String(b.status)) ? String(b.status) : String(existing.status || 'published'),
      Array.isArray(b.quiz_questions) ? JSON.stringify(b.quiz_questions) : String(existing.quiz_questions_json || '[]'),
      id
    );

    return res.json({ ok: true });
  });

  router.delete('/admin/current-affairs/:id', requirePermission(['cms.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare('DELETE FROM current_affairs WHERE id = ?').run(Number(req.params.id));
    return res.json({ ok: true });
  });

  // ===========================================================================
  // RETENTION HUB: STREAKS, DAILY GOALS, WEAK-TOPIC PLANNER
  // ===========================================================================

  router.get('/student/retention-hub', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const today = todayIsoDate();

    // Ensure goal row exists
    db.prepare('INSERT OR IGNORE INTO student_study_goals (user_id, daily_minutes_goal, daily_questions_goal) VALUES (?, 60, 25)').run(userId);
    const goal = db.prepare('SELECT * FROM student_study_goals WHERE user_id = ?').get(userId) as {
      daily_minutes_goal: number;
      daily_questions_goal: number;
      target_exam_id: number | null;
    };

    // Merge real activity dates from study_activity + test_attempts + lesson_progress + current_affairs_quiz_attempts
    const actRows = db
      .prepare('SELECT * FROM student_study_activity WHERE user_id = ? ORDER BY activity_date DESC LIMIT 90')
      .all(userId) as Array<{
      activity_date: string;
      minutes_studied: number;
      questions_practiced: number;
      quizzes_completed: number;
      lessons_completed: number;
    }>;

    const testDates = db
      .prepare('SELECT DISTINCT substr(created_at, 1, 10) as d FROM test_results WHERE user_id = ?')
      .all(userId) as Array<{ d: string }>;
    const caDates = db
      .prepare('SELECT DISTINCT substr(completed_at, 1, 10) as d FROM current_affairs_quiz_attempts WHERE user_id = ?')
      .all(userId) as Array<{ d: string }>;

    const activeDates = [
      ...actRows.filter((r) => r.minutes_studied > 0 || r.questions_practiced > 0 || r.lessons_completed > 0 || r.quizzes_completed > 0).map((r) => r.activity_date),
      ...testDates.map((r) => r.d),
      ...caDates.map((r) => r.d),
    ];
    const streak = computeStudyStreak(activeDates, today);

    const todayRow = actRows.find((r) => r.activity_date === today) || {
      activity_date: today,
      minutes_studied: 0,
      questions_practiced: 0,
      quizzes_completed: 0,
      lessons_completed: 0,
    };

    // Build last 14 days heatmap array
    const byDate = new Map(actRows.map((r) => [r.activity_date, r]));
    const last14Days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const dt = new Date();
      dt.setUTCDate(dt.getUTCDate() - i);
      const iso = dt.toISOString().slice(0, 10);
      const rec = byDate.get(iso);
      last14Days.push({
        date: iso,
        minutes: rec?.minutes_studied || 0,
        questions: rec?.questions_practiced || 0,
        active: Boolean(rec && (rec.minutes_studied > 0 || rec.questions_practiced > 0 || rec.quizzes_completed > 0 || rec.lessons_completed > 0)),
      });
    }

    // Aggregate real weak subjects across student's test results
    const results = db
      .prepare('SELECT subject_breakdown_json, question_results_json FROM test_results WHERE user_id = ? ORDER BY id DESC LIMIT 15')
      .all(userId) as Array<{ subject_breakdown_json: string; question_results_json: string }>;

    const subjectAgg = new Map<string, { subject_name_en: string; subject_name_hi: string; correct: number; total: number }>();
    const unresolvedErrorIds = new Set<number>();

    for (const r of results) {
      const breakdown = safeJsonParse<Array<SubjectPerfInput & { total?: number }>>(r.subject_breakdown_json, []);
      for (const s of breakdown) {
        const key = String(s.subject_name_en || '');
        if (!key) continue;
        const prev = subjectAgg.get(key) || {
          subject_name_en: key,
          subject_name_hi: s.subject_name_hi || key,
          correct: 0,
          total: 0,
        };
        const attempted = Number(s.attempted || s.total || 0);
        const correct = Number(s.correct || 0);
        prev.correct += correct;
        prev.total += Math.max(attempted, correct);
        subjectAgg.set(key, prev);
      }

      const qResults = safeJsonParse<Array<{ question_id: number; status?: string; is_correct?: boolean }>>(r.question_results_json, []);
      for (const qr of qResults) {
        if ((qr.status === 'incorrect' || qr.is_correct === false) && qr.question_id) {
          unresolvedErrorIds.add(Number(qr.question_id));
        }
      }
    }

    const resolvedRows = db
      .prepare('SELECT question_id FROM student_error_notebook_state WHERE user_id = ? AND resolved = 1')
      .all(userId) as Array<{ question_id: number }>;
    for (const rr of resolvedRows) unresolvedErrorIds.delete(Number(rr.question_id));

    const subjectPerf: SubjectPerfInput[] = Array.from(subjectAgg.values()).map((s) => ({
      subject_name_en: s.subject_name_en,
      subject_name_hi: s.subject_name_hi,
      accuracy: s.total > 0 ? (s.correct / s.total) * 100 : 0,
      attempted: s.total,
      correct: s.correct,
    }));
    const weakTopicPlan = buildWeakTopicPlan(subjectPerf, goal.daily_minutes_goal);

    const bookmarkedQuestionsCount = (
      db.prepare('SELECT COUNT(*) as c FROM student_question_bookmarks WHERE user_id = ?').get(userId) as { c: number }
    ).c;

    // Next 4 upcoming live classes with reminder flag
    const liveRows = db
      .prepare(
        `SELECT lc.id, lc.course_id, lc.title_en, lc.title_hi, lc.instructor_name,
                lc.scheduled_date, lc.start_time, lc.end_time, lc.meeting_url, lc.status,
                c.title_en as course_title_en, c.slug as course_slug,
                EXISTS(SELECT 1 FROM live_class_reminders lr WHERE lr.user_id = ? AND lr.live_class_id = lc.id) as has_reminder
         FROM live_classes lc
         INNER JOIN courses c ON c.id = lc.course_id
         WHERE lc.status IN ('upcoming', 'live')
         ORDER BY lc.scheduled_date ASC, lc.start_time ASC
         LIMIT 5`
      )
      .all(userId);

    const todayCa = db
      .prepare(
        `SELECT id, slug, publish_date, category, title_en, title_hi, summary_en, summary_hi, importance, exam_tags, quiz_questions_json
         FROM current_affairs WHERE status = 'published'
         ORDER BY publish_date DESC, id DESC LIMIT 3`
      )
      .all() as Array<Record<string, unknown>>;

    return res.json({
      streak,
      goal,
      today: todayRow,
      last14Days,
      weakTopicPlan,
      errorNotebookCount: unresolvedErrorIds.size,
      bookmarkedQuestionsCount,
      upcomingLiveClasses: liveRows,
      todayCurrentAffairs: todayCa.map((a) => ({
        id: Number(a.id),
        slug: String(a.slug),
        publish_date: String(a.publish_date),
        category: String(a.category),
        title_en: String(a.title_en),
        title_hi: String(a.title_hi),
        summary_en: String(a.summary_en || ''),
        summary_hi: String(a.summary_hi || ''),
        importance: String(a.importance || 'high'),
        exam_tags: String(a.exam_tags || ''),
        quiz_count: safeJsonParse<unknown[]>(a.quiz_questions_json, []).length,
      })),
    });
  });

  router.put('/student/study-goal', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const minutes = Math.max(15, Math.min(360, Math.round(Number(req.body?.daily_minutes_goal) || 60)));
    const questions = Math.max(5, Math.min(200, Math.round(Number(req.body?.daily_questions_goal) || 25)));
    const targetExamId = req.body?.target_exam_id ? Number(req.body.target_exam_id) : null;

    db.prepare(
      `INSERT INTO student_study_goals (user_id, daily_minutes_goal, daily_questions_goal, target_exam_id, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         daily_minutes_goal = excluded.daily_minutes_goal,
         daily_questions_goal = excluded.daily_questions_goal,
         target_exam_id = excluded.target_exam_id,
         updated_at = datetime('now')`
    ).run(req.user!.id, minutes, questions, targetExamId);

    return res.json({ ok: true, daily_minutes_goal: minutes, daily_questions_goal: questions });
  });

  router.post('/student/study-activity/log', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const minutes = Math.max(0, Math.min(180, Math.round(Number(req.body?.minutes) || 0)));
    const questions = Math.max(0, Math.min(100, Math.round(Number(req.body?.questions) || 0)));
    if (minutes === 0 && questions === 0) {
      return res.status(400).json({ error: 'Provide minutes or questions studied.' });
    }
    recordStudyActivity(db, req.user!.id, { minutes, questions });
    return res.json({ ok: true });
  });

  // ===========================================================================
  // ERROR NOTEBOOK & BOOKMARKED CBT QUESTIONS
  // ===========================================================================

  router.get('/student/error-notebook', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const onlyUnresolved = String(req.query.resolved || 'all') === 'open';

    // Mine unique wrong answers from real test_results
    const resultRows = db
      .prepare(
        `SELECT tr.id, tr.created_at, t.title_en as test_title_en, tr.question_results_json
         FROM test_results tr
         INNER JOIN tests t ON t.id = tr.test_id
         WHERE tr.user_id = ?
         ORDER BY tr.id DESC LIMIT 30`
      )
      .all(userId) as Array<{ id: number; created_at: string; test_title_en: string; question_results_json: string }>;

    const wrongMeta = new Map<number, { test_title_en: string; selected_answer: string; attempted_at: string }>();
    for (const row of resultRows) {
      const qResults = safeJsonParse<Array<{ question_id: number; status?: string; is_correct?: boolean; selected_answer?: string }>>(
        row.question_results_json,
        []
      );
      for (const qr of qResults) {
        const qid = Number(qr.question_id);
        if (!qid || wrongMeta.has(qid)) continue;
        if (qr.status === 'incorrect' || qr.is_correct === false) {
          wrongMeta.set(qid, {
            test_title_en: row.test_title_en,
            selected_answer: String(qr.selected_answer || ''),
            attempted_at: row.created_at,
          });
        }
      }
    }

    const states = db
      .prepare('SELECT * FROM student_error_notebook_state WHERE user_id = ?')
      .all(userId) as Array<{ question_id: number; resolved: number; review_count: number; note: string; last_reviewed_at: string | null }>;
    const stateMap = new Map(states.map((s) => [Number(s.question_id), s]));

    const bookmarkedRows = db
      .prepare(
        `SELECT qb.question_id, qb.personal_note, qb.source, qb.created_at,
                q.question_en, q.question_hi, q.option_a_en, q.option_a_hi, q.option_b_en, q.option_b_hi,
                q.option_c_en, q.option_c_hi, q.option_d_en, q.option_d_hi, q.correct_answer,
                q.explanation_en, q.explanation_hi, q.difficulty, s.name_en as subject_name_en, s.name_hi as subject_name_hi
         FROM student_question_bookmarks qb
         INNER JOIN questions q ON q.id = qb.question_id
         INNER JOIN subjects s ON s.id = q.subject_id
         WHERE qb.user_id = ?
         ORDER BY qb.created_at DESC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    const bookmarkSet = new Set(bookmarkedRows.map((b) => Number(b.question_id)));

    const wrongIds = Array.from(wrongMeta.keys());
    let mistakes: Array<Record<string, unknown>> = [];
    if (wrongIds.length > 0) {
      const ph = wrongIds.map(() => '?').join(',');
      const qRows = db
        .prepare(
          `SELECT q.id, q.question_en, q.question_hi, q.option_a_en, q.option_a_hi, q.option_b_en, q.option_b_hi,
                  q.option_c_en, q.option_c_hi, q.option_d_en, q.option_d_hi, q.correct_answer,
                  q.explanation_en, q.explanation_hi, q.difficulty, s.name_en as subject_name_en, s.name_hi as subject_name_hi
           FROM questions q
           INNER JOIN subjects s ON s.id = q.subject_id
           WHERE q.id IN (${ph})`
        )
        .all(...wrongIds) as Array<Record<string, unknown>>;

      mistakes = qRows
        .map((q) => {
          const qid = Number(q.id);
          const meta = wrongMeta.get(qid)!;
          const st = stateMap.get(qid);
          return {
            ...q,
            question_id: qid,
            test_title_en: meta.test_title_en,
            last_wrong_answer: meta.selected_answer,
            attempted_at: meta.attempted_at,
            resolved: Boolean(st?.resolved),
            review_count: st?.review_count || 0,
            note: st?.note || '',
            is_bookmarked: bookmarkSet.has(qid),
          };
        })
        .filter((m) => (onlyUnresolved ? !m.resolved : true));
    }

    return res.json({ mistakes, bookmarks: bookmarkedRows });
  });

  router.post('/student/questions/:questionId/bookmark', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const qid = Number(req.params.questionId);
    const exists = db.prepare('SELECT id FROM questions WHERE id = ?').get(qid);
    if (!exists) return res.status(404).json({ error: 'Question not found.' });

    db.prepare(
      `INSERT INTO student_question_bookmarks (user_id, question_id, personal_note, source)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, question_id) DO UPDATE SET
         personal_note = COALESCE(excluded.personal_note, personal_note)`
    ).run(req.user!.id, qid, String(req.body?.note || '').slice(0, 500), String(req.body?.source || 'cbt').slice(0, 20));
    return res.status(201).json({ ok: true, bookmarked: true });
  });

  router.delete('/student/questions/:questionId/bookmark', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare('DELETE FROM student_question_bookmarks WHERE user_id = ? AND question_id = ?').run(
      req.user!.id,
      Number(req.params.questionId)
    );
    return res.json({ ok: true, bookmarked: false });
  });

  router.put('/student/error-notebook/:questionId', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const qid = Number(req.params.questionId);
    const resolved = req.body?.resolved ? 1 : 0;
    const note = String(req.body?.note || '').slice(0, 800);

    db.prepare(
      `INSERT INTO student_error_notebook_state (user_id, question_id, resolved, note, last_reviewed_at, updated_at)
       VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(user_id, question_id) DO UPDATE SET
         resolved = excluded.resolved,
         note = excluded.note,
         last_reviewed_at = datetime('now'),
         updated_at = datetime('now')`
    ).run(req.user!.id, qid, resolved, note);
    return res.json({ ok: true, resolved: Boolean(resolved) });
  });

  router.post('/student/error-notebook/:questionId/retry', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const qid = Number(req.params.questionId);
    const selected = String(req.body?.answer || '').trim().toUpperCase();
    const q = db
      .prepare('SELECT id, correct_answer, explanation_en, explanation_hi FROM questions WHERE id = ?')
      .get(qid) as { id: number; correct_answer: string; explanation_en: string; explanation_hi: string } | undefined;
    if (!q) return res.status(404).json({ error: 'Question not found.' });

    const isCorrect = selected.length > 0 && selected === String(q.correct_answer || '').trim().toUpperCase();
    db.prepare(
      `INSERT INTO student_error_notebook_state (user_id, question_id, resolved, review_count, last_reviewed_at, updated_at)
       VALUES (?, ?, ?, 1, datetime('now'), datetime('now'))
       ON CONFLICT(user_id, question_id) DO UPDATE SET
         review_count = review_count + 1,
         resolved = CASE WHEN excluded.resolved = 1 THEN 1 ELSE resolved END,
         last_reviewed_at = datetime('now'),
         updated_at = datetime('now')`
    ).run(req.user!.id, qid, isCorrect ? 1 : 0);

    recordStudyActivity(db, req.user!.id, { minutes: 2, questions: 1 });
    return res.json({
      isCorrect,
      correct_answer: q.correct_answer,
      explanation_en: q.explanation_en,
      explanation_hi: q.explanation_hi,
    });
  });

  // ===========================================================================
  // LIVE CLASS CALENDAR & REMINDER BADGES
  // ===========================================================================

  router.get('/student/live-calendar', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const classes = db
      .prepare(
        `SELECT lc.*, c.title_en as course_title_en, c.title_hi as course_title_hi, c.slug as course_slug,
                EXISTS(SELECT 1 FROM course_enrollments ce WHERE ce.user_id = ? AND ce.course_id = lc.course_id AND ce.status IN ('active', 'completed')) as is_enrolled,
                EXISTS(SELECT 1 FROM live_class_reminders lr WHERE lr.user_id = ? AND lr.live_class_id = lc.id) as has_reminder
         FROM live_classes lc
         INNER JOIN courses c ON c.id = lc.course_id
         ORDER BY lc.scheduled_date ASC, lc.start_time ASC`
      )
      .all(userId, userId);

    const reminderCount = (
      db.prepare('SELECT COUNT(*) as c FROM live_class_reminders WHERE user_id = ?').get(userId) as { c: number }
    ).c;

    return res.json({ classes, reminderCount });
  });

  router.post('/student/live-classes/:id/reminder', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const liveClassId = Number(req.params.id);
    const lc = db.prepare('SELECT id, title_en, scheduled_date, start_time FROM live_classes WHERE id = ?').get(liveClassId) as
      | { id: number; title_en: string; scheduled_date: string; start_time: string }
      | undefined;
    if (!lc) return res.status(404).json({ error: 'Live class not found.' });

    db.prepare(
      'INSERT OR IGNORE INTO live_class_reminders (user_id, live_class_id, remind_minutes_before) VALUES (?, ?, ?)'
    ).run(req.user!.id, liveClassId, Math.max(5, Math.min(1440, Number(req.body?.remind_minutes_before) || 15)));

    db.prepare(
      `INSERT INTO notifications (user_id, title_en, title_hi, body_en, body_hi)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      req.user!.id,
      `Reminder Set: ${lc.title_en}`,
      `रिमाइंडर सेट: ${lc.title_en}`,
      `Scheduled for ${lc.scheduled_date} at ${lc.start_time}.`,
      `${lc.scheduled_date} को ${lc.start_time} बजे निर्धारित।`
    );

    return res.status(201).json({ ok: true, has_reminder: true });
  });

  router.delete('/student/live-classes/:id/reminder', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare('DELETE FROM live_class_reminders WHERE user_id = ? AND live_class_id = ?').run(
      req.user!.id,
      Number(req.params.id)
    );
    return res.json({ ok: true, has_reminder: false });
  });

  // ===========================================================================
  // DIRECT IMAGE & PDF UPLOADS (MAGIC-BYTE VALIDATED)
  // ===========================================================================

  router.post(
    '/uploads/image',
    requirePermission(['courses.manage', 'lms.instructor', 'cms.manage', 'academics.manage', 'questions.manage', 'dashboard.view']),
    (req: AuthedRequest, res) => {
      try {
        const fileName = String(req.body?.fileName || 'image.png').slice(0, 180);
        const decoded = decodeBase64Upload(req.body?.dataBase64, 5 * 1024 * 1024);
        if (!decoded.ok) {
          const tooLarge = decoded.error.includes('exceeds');
          return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'Image must be 5 MB or smaller.' : decoded.error });
        }
        const buffer = decoded.buffer;
        const detected = detectMediaMagicBytes(buffer, ['image']);
        if (!detected.ok || !detected.ext || !detected.mime) {
          return res.status(400).json({ error: detected.reason || 'Invalid image file.' });
        }

        ensurePublicUploadsDir();
        const storedName = sanitizeUploadedStorageName(fileName, detected.ext);
        const absTarget = path.resolve(PUBLIC_UPLOADS_DIR, storedName);
        if (!absTarget.startsWith(PUBLIC_UPLOADS_DIR + path.sep)) {
          return res.status(400).json({ error: 'Invalid target file name.' });
        }
        fs.writeFileSync(absTarget, buffer, { flag: 'wx', mode: 0o644 });

        const publicUrl = `/uploads/images/${storedName}`;
        const db = getDb();
        const ins = db
          .prepare(
            `INSERT INTO uploaded_media (storage_key, original_name, mime_type, size_bytes, kind, visibility, public_url, uploaded_by)
             VALUES (?, ?, ?, ?, 'image', 'public', ?, ?)`
          )
          .run(storedName, fileName.slice(0, 120), detected.mime, buffer.length, publicUrl, req.user!.id);

        return res.status(201).json({
          id: Number(ins.lastInsertRowid),
          url: publicUrl,
          mime_type: detected.mime,
          size_bytes: buffer.length,
        });
      } catch (err) {
        return res.status(500).json({ error: 'Image upload failed.' });
      }
    }
  );

  router.post(
    '/uploads/pdf',
    requirePermission(['courses.manage', 'lms.instructor', 'cms.manage', 'dashboard.view']),
    (req: AuthedRequest, res) => {
      try {
        const fileName = String(req.body?.fileName || 'document.pdf').slice(0, 180);
        const decoded = decodeBase64Upload(req.body?.dataBase64, 12 * 1024 * 1024);
        if (!decoded.ok) {
          const tooLarge = decoded.error.includes('exceeds');
          return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'PDF must be 12 MB or smaller.' : decoded.error });
        }
        const buffer = decoded.buffer;
        const detected = detectMediaMagicBytes(buffer, ['pdf']);
        if (!detected.ok || !detected.ext || !detected.mime) {
          return res.status(400).json({ error: detected.reason || 'Invalid PDF file.' });
        }

        ensurePrivateVaultDirs();
        const storedName = sanitizeUploadedStorageName(fileName, detected.ext);
        const absTarget = path.resolve(PRIVATE_MATERIALS_DIR, storedName);
        if (!absTarget.startsWith(PRIVATE_MATERIALS_DIR + path.sep)) {
          return res.status(400).json({ error: 'Invalid target file name.' });
        }
        fs.writeFileSync(absTarget, buffer, { flag: 'wx', mode: 0o600 });

        const db = getDb();
        const ins = db
          .prepare(
            `INSERT INTO uploaded_media (storage_key, original_name, mime_type, size_bytes, kind, visibility, public_url, uploaded_by)
             VALUES (?, ?, ?, ?, 'pdf', 'private', '', ?)`
          )
          .run(`materials/${storedName}`, fileName.slice(0, 120), detected.mime, buffer.length, req.user!.id);

        return res.status(201).json({
          id: Number(ins.lastInsertRowid),
          storage_key: `materials/${storedName}`,
          original_name: fileName.slice(0, 120),
          mime_type: detected.mime,
          size_bytes: buffer.length,
        });
      } catch (err) {
        return res.status(500).json({ error: 'PDF upload failed.' });
      }
    }
  );

  // ===========================================================================
  // ADMIN AI DRAFTING ENDPOINTS (GEMINI INTERACTIONS API)
  // ===========================================================================

  router.get('/admin/ai/status', requirePermission(['dashboard.view', 'questions.manage', 'courses.manage', 'cms.manage']), (_req, res) => {
    return res.json({
      configured: isGeminiKeyConfigured(),
      model: ADMIN_AI_MODEL,
    });
  });

  router.post('/admin/ai/draft-questions', requirePermission(['questions.manage', 'dashboard.view']), adminAiRateLimit, async (req: AuthedRequest, res) => {
    const topic = String(req.body?.topic || '').trim().slice(0, 240);
    const examName = String(req.body?.examName || 'SSC CGL').trim().slice(0, 100);
    const difficulty = ['Easy', 'Medium', 'Hard'].includes(String(req.body?.difficulty)) ? String(req.body.difficulty) : 'Medium';
    const count = Math.max(1, Math.min(5, Math.round(Number(req.body?.count) || 3)));
    if (topic.length < 3) return res.status(400).json({ error: 'Please provide a topic (min 3 characters).' });
    try {
      const questions = await draftQuestionsWithAi({ topic, examName, difficulty, count });
      return res.json({ model: ADMIN_AI_MODEL, questions });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      return res.status(code).json({ error: err instanceof Error ? err.message : 'AI question drafting failed.' });
    }
  });

  router.post('/admin/ai/draft-course', requirePermission(['courses.manage', 'dashboard.view']), adminAiRateLimit, async (req: AuthedRequest, res) => {
    const title = String(req.body?.title || '').trim().slice(0, 180);
    const targetExam = String(req.body?.targetExam || 'SSC CGL').trim().slice(0, 100);
    const level = String(req.body?.level || 'Beginner').trim().slice(0, 40);
    const moduleCount = Math.max(2, Math.min(5, Math.round(Number(req.body?.moduleCount) || 3)));
    if (title.length < 3) return res.status(400).json({ error: 'Please provide a course title (min 3 characters).' });
    try {
      const course = await draftCourseBlueprintWithAi({ title, targetExam, level, moduleCount });
      return res.json({ model: ADMIN_AI_MODEL, course });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      return res.status(code).json({ error: err instanceof Error ? err.message : 'AI course drafting failed.' });
    }
  });

  router.post('/admin/ai/draft-current-affairs', requirePermission(['cms.manage', 'dashboard.view']), adminAiRateLimit, async (req: AuthedRequest, res) => {
    const topic = String(req.body?.topic || '').trim().slice(0, 240);
    const category = String(req.body?.category || 'national').trim().slice(0, 40);
    if (topic.length < 3) return res.status(400).json({ error: 'Please provide a briefing topic (min 3 characters).' });
    try {
      const draft = await draftCurrentAffairsWithAi({ topic, category });
      return res.json({ model: ADMIN_AI_MODEL, draft });
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode || 502;
      return res.status(code).json({ error: err instanceof Error ? err.message : 'AI current affairs drafting failed.' });
    }
  });

  return router;
}
