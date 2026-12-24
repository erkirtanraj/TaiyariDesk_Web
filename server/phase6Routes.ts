import crypto from 'node:crypto';
import express from 'express';
import { getDb, logAudit, sqliteRateLimitStore } from './db.ts';
import { seedCommunityDoubtsIfEmpty } from './phase6Db.ts';
import { computeNextSm2Review, isValidEmailAddress, type Sm2Quality } from './phase6Engine.ts';
import {
  getClientIp,
  requireAuth,
  requirePermission,
  resolveBearerUser,
  type AuthedRequest,
} from './routes.ts';
import { fireAndForgetSmtpEmail, loadActiveSmtpConfig, sendSmtpEmail } from './smtpService.ts';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function recordStudyActivityP6(
  db: ReturnType<typeof getDb>,
  userId: number,
  delta: { minutes?: number; questions?: number; quizzes?: number }
): void {
  const date = todayIsoDate();
  db.prepare(
    `INSERT INTO student_study_activity (user_id, activity_date, minutes_studied, questions_practiced, quizzes_completed, lessons_completed)
     VALUES (?, ?, ?, ?, ?, 0)
     ON CONFLICT(user_id, activity_date) DO UPDATE SET
       minutes_studied = minutes_studied + excluded.minutes_studied,
       questions_practiced = questions_practiced + excluded.questions_practiced,
       quizzes_completed = quizzes_completed + excluded.quizzes_completed,
       updated_at = datetime('now')`
  ).run(
    userId,
    date,
    Math.max(0, Math.round(delta.minutes || 0)),
    Math.max(0, Math.round(delta.questions || 0)),
    Math.max(0, Math.round(delta.quizzes || 0))
  );
}

function isStaffUser(user: AuthedRequest['user']): boolean {
  if (!user) return false;
  return (
    user.roles.includes('super_admin') ||
    user.roles.includes('admin') ||
    user.roles.includes('instructor') ||
    user.permissions.includes('lms.instructor') ||
    user.permissions.includes('cms.manage')
  );
}

function escapeHtmlBasic(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createPhase6Router() {
  const router = express.Router();
  const checkRate = (userId: number, maxPer5Min: number): boolean => {
    return sqliteRateLimitStore.consume(`doubt_u${userId}_m${maxPer5Min}`, 5 * 60 * 1000, maxPer5Min).allowed;
  };

  // ===========================================================================
  // 1. COMMUNITY DOUBT FORUM (Free preview; sign-in to post/answer/upvote)
  // ===========================================================================

  router.get('/public/doubts', (req, res) => {
    const db = getDb();
    seedCommunityDoubtsIfEmpty(db);
    const user = resolveBearerUser(req);
    const q = String(req.query.q || '').trim().slice(0, 120);
    const subjectId = req.query.subject_id ? Number(req.query.subject_id) : 0;
    const status = String(req.query.status || 'all').trim().toLowerCase();
    const sort = String(req.query.sort || 'recent').trim().toLowerCase();

    const where: string[] = [];
    const args: Array<string | number> = [];

    if (subjectId > 0) {
      where.push('d.subject_id = ?');
      args.push(subjectId);
    }
    if (status === 'open' || status === 'solved') {
      where.push('d.status = ?');
      args.push(status);
    }
    if (q) {
      const like = `%${q}%`;
      where.push('(d.title LIKE ? OR d.body LIKE ? OR d.tags LIKE ?)');
      args.push(like, like, like);
    }

    const orderSql =
      sort === 'votes'
        ? 'd.is_pinned DESC, d.upvotes DESC, d.created_at DESC'
        : sort === 'unanswered'
        ? 'd.is_pinned DESC, answer_count ASC, d.created_at DESC'
        : 'd.is_pinned DESC, d.created_at DESC';

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT d.*, u.name as author_name,
                s.name_en as subject_name_en, s.name_hi as subject_name_hi,
                (SELECT COUNT(*) FROM community_doubt_answers a WHERE a.doubt_id = d.id) as answer_count,
                (SELECT COUNT(*) FROM community_doubt_answers a WHERE a.doubt_id = d.id AND a.is_instructor_verified = 1) as verified_answer_count
         FROM community_doubts d
         INNER JOIN users u ON u.id = d.author_id
         LEFT JOIN subjects s ON s.id = d.subject_id
         ${whereSql}
         ORDER BY ${orderSql}
         LIMIT 60`
      )
      .all(...args) as Array<Record<string, unknown>>;

    const votedSet = new Set<number>();
    if (user) {
      const votes = db
        .prepare("SELECT target_id FROM community_doubt_votes WHERE user_id = ? AND target_type = 'doubt'")
        .all(user.id) as Array<{ target_id: number }>;
      for (const v of votes) votedSet.add(Number(v.target_id));
    }

    const subjects = db
      .prepare('SELECT id, name_en, name_hi FROM subjects WHERE is_active = 1 ORDER BY name_en ASC LIMIT 30')
      .all();

    const stats = db
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN status = 'solved' THEN 1 ELSE 0 END) as solved,
                SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) as open
         FROM community_doubts`
      )
      .get() as { total: number; solved: number; open: number };

    return res.json({
      doubts: rows.map((r) => ({
        ...r,
        has_voted: votedSet.has(Number(r.id)),
      })),
      subjects,
      stats: {
        total: Number(stats?.total || 0),
        solved: Number(stats?.solved || 0),
        open: Number(stats?.open || 0),
      },
    });
  });

  router.get('/public/doubts/:id', (req, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid doubt id.' });

    const doubt = db
      .prepare(
        `SELECT d.*, u.name as author_name,
                s.name_en as subject_name_en, s.name_hi as subject_name_hi
         FROM community_doubts d
         INNER JOIN users u ON u.id = d.author_id
         LEFT JOIN subjects s ON s.id = d.subject_id
         WHERE d.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!doubt) return res.status(404).json({ error: 'Doubt not found.' });

    db.prepare('UPDATE community_doubts SET views = views + 1 WHERE id = ?').run(id);

    const answers = db
      .prepare(
        `SELECT a.*, u.name as author_name
         FROM community_doubt_answers a
         INNER JOIN users u ON u.id = a.author_id
         WHERE a.doubt_id = ?
         ORDER BY a.is_accepted DESC, a.is_instructor_verified DESC, a.upvotes DESC, a.created_at ASC`
      )
      .all(id) as Array<Record<string, unknown>>;

    let doubtVoted = false;
    const answerVotes = new Set<number>();
    if (user) {
      const dv = db
        .prepare("SELECT 1 FROM community_doubt_votes WHERE user_id = ? AND target_type = 'doubt' AND target_id = ?")
        .get(user.id, id);
      doubtVoted = Boolean(dv);
      const avs = db
        .prepare("SELECT target_id FROM community_doubt_votes WHERE user_id = ? AND target_type = 'answer'")
        .all(user.id) as Array<{ target_id: number }>;
      for (const av of avs) answerVotes.add(Number(av.target_id));
    }

    return res.json({
      doubt: {
        ...doubt,
        views: Number(doubt.views || 0) + 1,
        has_voted: doubtVoted,
        can_accept: Boolean(user && (Number(doubt.author_id) === user.id || isStaffUser(user))),
      },
      answers: answers.map((a) => ({
        ...a,
        has_voted: answerVotes.has(Number(a.id)),
      })),
    });
  });

  router.post('/student/doubts', requireAuth, (req: AuthedRequest, res) => {
    if (!checkRate(req.user!.id, 10)) {
      return res.status(429).json({ error: 'Please wait a few minutes before posting another doubt.' });
    }
    const title = String(req.body?.title || '').trim().slice(0, 180);
    const body = String(req.body?.body || '').trim().slice(0, 4000);
    const tags = String(req.body?.tags || '').trim().slice(0, 160);
    const subjectId = req.body?.subject_id ? Number(req.body.subject_id) : null;

    if (title.length < 8) {
      return res.status(400).json({ error: 'Please write a clear doubt title (at least 8 characters).' });
    }
    if (body.length < 12) {
      return res.status(400).json({ error: 'Please explain your question briefly (at least 12 characters).' });
    }

    const db = getDb();
    const validSubjectId =
      subjectId && Number.isInteger(subjectId) && subjectId > 0
        ? ((db.prepare('SELECT id FROM subjects WHERE id = ?').get(subjectId) as { id: number } | undefined)?.id ?? null)
        : null;

    const info = db
      .prepare(
        `INSERT INTO community_doubts (author_id, subject_id, title, body, tags, status)
         VALUES (?, ?, ?, ?, ?, 'open')`
      )
      .run(req.user!.id, validSubjectId, title, body, tags);

    return res.status(201).json({ id: Number(info.lastInsertRowid), status: 'open' });
  });

  router.post('/student/doubts/:id/answers', requireAuth, (req: AuthedRequest, res) => {
    if (!checkRate(req.user!.id, 15)) {
      return res.status(429).json({ error: 'Rate limit reached. Please wait a moment before replying.' });
    }
    const doubtId = Number(req.params.id);
    const body = String(req.body?.body || '').trim().slice(0, 4000);
    if (!Number.isInteger(doubtId) || doubtId <= 0) return res.status(400).json({ error: 'Invalid doubt id.' });
    if (body.length < 6) return res.status(400).json({ error: 'Answer must be at least 6 characters.' });

    const db = getDb();
    const doubt = db
      .prepare(
        `SELECT d.id, d.author_id, d.title, u.email as author_email, u.name as author_name
         FROM community_doubts d INNER JOIN users u ON u.id = d.author_id
         WHERE d.id = ?`
      )
      .get(doubtId) as
      | { id: number; author_id: number; title: string; author_email: string; author_name: string }
      | undefined;
    if (!doubt) return res.status(404).json({ error: 'Doubt not found.' });
    const currentStatus = db.prepare('SELECT status FROM community_doubts WHERE id = ?').get(doubtId) as { status: string };
    if (currentStatus.status === 'closed' || currentStatus.status === 'deleted') {
      return res.status(409).json({ error: 'This doubt is closed and no longer accepts answers.' });
    }

    const verified = isStaffUser(req.user) ? 1 : 0;
    const info = db
      .prepare(
        `INSERT INTO community_doubt_answers (doubt_id, author_id, body, is_instructor_verified)
         VALUES (?, ?, ?, ?)`
      )
      .run(doubtId, req.user!.id, body, verified);

    db.prepare("UPDATE community_doubts SET updated_at = datetime('now') WHERE id = ?").run(doubtId);
    recordStudyActivityP6(db, req.user!.id, { minutes: 3 });

    // Notify doubt author in-app and via real SMTP email if configured
    if (doubt.author_id !== req.user!.id) {
      db.prepare(
        `INSERT INTO notifications (user_id, title_en, title_hi, body_en, body_hi)
         VALUES (?, ?, ?, ?, ?)`
      ).run(
        doubt.author_id,
        verified ? 'Verified Answer on Your Doubt' : 'New Answer on Your Doubt',
        verified ? 'आपके प्रश्न पर सत्यापित उत्तर मिला' : 'आपके प्रश्न पर नया उत्तर मिला',
        `${req.user!.name} replied to "${doubt.title.slice(0, 80)}"`,
        `${req.user!.name} ने आपके प्रश्न "${doubt.title.slice(0, 80)}" का उत्तर दिया`
      );

      fireAndForgetSmtpEmail({
        to: doubt.author_email,
        category: 'doubt_reply',
        subject: `TaiyariDesk: ${verified ? 'Verified answer' : 'New reply'} to your doubt`,
        text: `Hi ${doubt.author_name},\n\n${req.user!.name} answered your doubt "${doubt.title}":\n\n${body.slice(0, 500)}\n\nLog in to TaiyariDesk to review and mark the best answer.`,
        html: `<p>Hi <strong>${escapeHtmlBasic(doubt.author_name)}</strong>,</p><p><strong>${escapeHtmlBasic(req.user!.name)}</strong>${verified ? ' (Verified Faculty)' : ''} answered your doubt <em>"${escapeHtmlBasic(doubt.title)}"</em>:</p><blockquote style="border-left:3px solid #1d4ed8;padding-left:12px;color:#334155;">${escapeHtmlBasic(body.slice(0, 500))}</blockquote><p>Visit TaiyariDesk to view the full solution and mark it accepted.</p>`,
      });
    }

    return res.status(201).json({
      id: Number(info.lastInsertRowid),
      is_instructor_verified: verified,
    });
  });

  router.post('/student/doubts/:id/vote', requireAuth, (req: AuthedRequest, res) => {
    const doubtId = Number(req.params.id);
    const targetType = req.body?.target_type === 'answer' ? 'answer' : 'doubt';
    const targetId = targetType === 'answer' ? Number(req.body?.target_id) : doubtId;
    if (!Number.isSafeInteger(targetId) || targetId <= 0) return res.status(400).json({ error: 'Invalid target id.' });

    const db = getDb();
    const table = targetType === 'answer' ? 'community_doubt_answers' : 'community_doubts';
    db.exec('BEGIN IMMEDIATE');
    try {
      const exists = db.prepare(`SELECT id, upvotes, author_id FROM ${table} WHERE id = ?`).get(targetId) as
        | { id: number; upvotes: number; author_id: number }
        | undefined;
      if (!exists) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Item not found.' });
      }
      if (exists.author_id === req.user!.id) {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'You cannot vote for your own content.' });
      }

      const existing = db
        .prepare('SELECT 1 FROM community_doubt_votes WHERE user_id = ? AND target_type = ? AND target_id = ?')
        .get(req.user!.id, targetType, targetId);
      if (existing) {
        db.prepare('DELETE FROM community_doubt_votes WHERE user_id = ? AND target_type = ? AND target_id = ?')
          .run(req.user!.id, targetType, targetId);
        db.prepare(`UPDATE ${table} SET upvotes = MAX(0, upvotes - 1) WHERE id = ?`).run(targetId);
        db.exec('COMMIT');
        return res.json({ voted: false, upvotes: Math.max(0, exists.upvotes - 1) });
      }

      db.prepare(
        'INSERT INTO community_doubt_votes (user_id, target_type, target_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING'
      ).run(req.user!.id, targetType, targetId);
      const current = db.prepare(`SELECT upvotes FROM ${table} WHERE id = ?`).get(targetId) as { upvotes: number };
      db.prepare(`UPDATE ${table} SET upvotes = upvotes + 1 WHERE id = ?`).run(targetId);
      db.exec('COMMIT');
      return res.json({ voted: true, upvotes: Number(current.upvotes) + 1 });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw err;
    }
  });

  router.post('/student/doubts/:id/accept/:answerId', requireAuth, (req: AuthedRequest, res) => {
    const doubtId = Number(req.params.id);
    const answerId = Number(req.params.answerId);
    if (!Number.isSafeInteger(doubtId) || doubtId <= 0 || !Number.isSafeInteger(answerId) || answerId <= 0) {
      return res.status(400).json({ error: 'Invalid doubt or answer id.' });
    }
    const db = getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const doubt = db.prepare('SELECT id, author_id FROM community_doubts WHERE id = ?').get(doubtId) as
        | { id: number; author_id: number }
        | undefined;
      if (!doubt) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Doubt not found.' });
      }
      if (doubt.author_id !== req.user!.id && !isStaffUser(req.user)) {
        db.exec('ROLLBACK');
        return res.status(403).json({ error: 'Only the doubt author or faculty can accept an answer.' });
      }
      const answer = db.prepare('SELECT id FROM community_doubt_answers WHERE id = ? AND doubt_id = ?')
        .get(answerId, doubtId);
      if (!answer) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Answer not found for this doubt.' });
      }
      db.prepare('UPDATE community_doubt_answers SET is_accepted = 0 WHERE doubt_id = ?').run(doubtId);
      db.prepare('UPDATE community_doubt_answers SET is_accepted = 1, updated_at = datetime(\'now\') WHERE id = ? AND doubt_id = ?')
        .run(answerId, doubtId);
      db.prepare("UPDATE community_doubts SET accepted_answer_id = ?, status = 'solved', updated_at = datetime('now') WHERE id = ?")
        .run(answerId, doubtId);
      db.exec('COMMIT');
      return res.json({ ok: true, status: 'solved', accepted_answer_id: answerId });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw err;
    }
  });

  router.post('/admin/doubts/:id/pin', requirePermission(['cms.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid doubt id.' });
    const db = getDb();
    const row = db.prepare('SELECT id, is_pinned, title FROM community_doubts WHERE id = ?').get(id) as
      | { id: number; is_pinned: number; title: string }
      | undefined;
    if (!row) return res.status(404).json({ error: 'Doubt not found.' });
    const nextPin = row.is_pinned ? 0 : 1;
    db.prepare('UPDATE community_doubts SET is_pinned = ?, updated_at = datetime(\'now\') WHERE id = ?').run(nextPin, id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: nextPin ? 'community.doubt.pinned' : 'community.doubt.unpinned',
      entityType: 'community_doubt',
      entityId: id,
      details: row.title.slice(0, 160),
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true, is_pinned: nextPin });
  });

  router.delete('/admin/doubts/:id', requirePermission(['cms.manage', 'dashboard.view']), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid doubt id.' });
    const db = getDb();
    const row = db.prepare('SELECT id, title FROM community_doubts WHERE id = ?').get(id) as
      | { id: number; title: string }
      | undefined;
    if (!row) return res.status(404).json({ error: 'Doubt not found.' });
    db.prepare('DELETE FROM community_doubts WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'community.doubt.deleted',
      entityType: 'community_doubt',
      entityId: id,
      details: row.title.slice(0, 160),
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  // ===========================================================================
  // 2. SPACED-REPETITION FLASHCARDS (SM-2)
  // ===========================================================================

  router.get('/public/flashcards/decks', (req, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const today = todayIsoDate();

    const decks = db
      .prepare(
        `SELECT d.*,
                (SELECT COUNT(*) FROM flashcards f WHERE f.deck_id = d.id) as card_count
         FROM flashcard_decks d
         WHERE d.is_public = 1 OR d.created_by = ?
         ORDER BY d.sort_order ASC, d.id ASC`
      )
      .all(user ? user.id : -1) as Array<Record<string, unknown>>;

    const enriched = decks.map((d) => {
      const deckId = Number(d.id);
      if (!user) {
        return { ...d, due_count: Number(d.card_count || 0), mastered_count: 0 };
      }
      const dueRow = db
        .prepare(
          `SELECT COUNT(*) as c
           FROM flashcards f
           LEFT JOIN flashcard_progress p ON p.flashcard_id = f.id AND p.user_id = ?
           WHERE f.deck_id = ? AND (p.next_review_date IS NULL OR p.next_review_date <= ?)`
        )
        .get(user.id, deckId, today) as { c: number };
      const masteredRow = db
        .prepare(
          `SELECT COUNT(*) as c
           FROM flashcards f
           INNER JOIN flashcard_progress p ON p.flashcard_id = f.id AND p.user_id = ?
           WHERE f.deck_id = ? AND p.interval_days >= 4`
        )
        .get(user.id, deckId) as { c: number };
      return {
        ...d,
        due_count: Number(dueRow.c || 0),
        mastered_count: Number(masteredRow.c || 0),
      };
    });

    return res.json({ decks: enriched, today });
  });

  router.get('/public/flashcards/decks/:id', (req, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const deckId = Number(req.params.id);
    const today = todayIsoDate();

    const deck = db
      .prepare('SELECT * FROM flashcard_decks WHERE id = ? AND (is_public = 1 OR created_by = ?)')
      .get(deckId, user ? user.id : -1) as Record<string, unknown> | undefined;
    if (!deck) return res.status(404).json({ error: 'Flashcard deck not found.' });

    const cards = db
      .prepare(
        `SELECT f.*,
                p.ease_factor, p.interval_days, p.repetitions, p.next_review_date, p.last_quality
         FROM flashcards f
         LEFT JOIN flashcard_progress p ON p.flashcard_id = f.id AND p.user_id = ?
         WHERE f.deck_id = ?
         ORDER BY f.sort_order ASC, f.id ASC`
      )
      .all(user ? user.id : -1, deckId) as Array<Record<string, unknown>>;

    return res.json({
      deck,
      today,
      cards: cards.map((c) => ({
        ...c,
        is_due: !c.next_review_date || String(c.next_review_date) <= today,
      })),
    });
  });

  router.post('/student/flashcards/:cardId/review', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const cardId = Number(req.params.cardId);
    const rawQ = Number(req.body?.quality);
    if (![0, 1, 2, 3].includes(rawQ)) {
      return res.status(400).json({ error: 'Quality rating must be 0 (Again), 1 (Hard), 2 (Good), or 3 (Easy).' });
    }

    const card = db.prepare('SELECT id FROM flashcards WHERE id = ?').get(cardId);
    if (!card) return res.status(404).json({ error: 'Flashcard not found.' });

    const existing = db
      .prepare('SELECT ease_factor, interval_days, repetitions FROM flashcard_progress WHERE user_id = ? AND flashcard_id = ?')
      .get(req.user!.id, cardId) as { ease_factor: number; interval_days: number; repetitions: number } | undefined;

    const next = computeNextSm2Review(existing, rawQ as Sm2Quality, todayIsoDate());

    db.prepare(
      `INSERT INTO flashcard_progress
         (user_id, flashcard_id, ease_factor, interval_days, repetitions, next_review_date, last_quality, last_reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, flashcard_id) DO UPDATE SET
         ease_factor = excluded.ease_factor,
         interval_days = excluded.interval_days,
         repetitions = excluded.repetitions,
         next_review_date = excluded.next_review_date,
         last_quality = excluded.last_quality,
         last_reviewed_at = datetime('now')`
    ).run(
      req.user!.id,
      cardId,
      next.ease_factor,
      next.interval_days,
      next.repetitions,
      next.next_review_date,
      rawQ
    );

    recordStudyActivityP6(db, req.user!.id, { minutes: 1, questions: 1 });
    return res.json({ ok: true, ...next });
  });

  router.post('/student/flashcards/decks/:id/cards', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const deckId = Number(req.params.id);
    const deck = db
      .prepare('SELECT id, is_public, created_by FROM flashcard_decks WHERE id = ?')
      .get(deckId) as { id: number; is_public: number; created_by: number | null } | undefined;
    if (!deck) return res.status(404).json({ error: 'Flashcard deck not found.' });
    // Prevent unauthorized modification of shared public decks by non-owner students
    if (deck.created_by !== req.user!.id && !isStaffUser(req.user)) {
      return res.status(403).json({ error: 'You can only add cards to your own flashcard decks.' });
    }

    const frontEn = String(req.body?.front_en || '').trim().slice(0, 500);
    const frontHi = String(req.body?.front_hi || frontEn).trim().slice(0, 500);
    const backEn = String(req.body?.back_en || '').trim().slice(0, 1000);
    const backHi = String(req.body?.back_hi || backEn).trim().slice(0, 1000);
    const tag = String(req.body?.tag || 'Custom').trim().slice(0, 40);

    if (frontEn.length < 3 || backEn.length < 2) {
      return res.status(400).json({ error: 'Please provide both question front and answer back.' });
    }

    const info = db
      .prepare(
        `INSERT INTO flashcards (deck_id, front_en, front_hi, back_en, back_hi, tag, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, 99)`
      )
      .run(deckId, frontEn, frontHi, backEn, backHi, tag);

    return res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  // ===========================================================================
  // 3. CUSTOM CBT DRILL BUILDER (Weak Topics & Error Notebook -> Real CBT)
  // ===========================================================================

  router.get('/student/custom-drill/options', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    // Gather subject accuracy from student's real completed test results
    const results = db
      .prepare('SELECT subject_breakdown_json FROM test_results WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(userId) as Array<{ subject_breakdown_json: string }>;

    const perfMap = new Map<number, { correct: number; attempted: number }>();
    for (const r of results) {
      try {
        const list = JSON.parse(String(r.subject_breakdown_json || '[]')) as Array<{
          subject_id: number;
          correct: number;
          attempted: number;
        }>;
        for (const item of list) {
          const cur = perfMap.get(Number(item.subject_id)) || { correct: 0, attempted: 0 };
          cur.correct += Number(item.correct || 0);
          cur.attempted += Number(item.attempted || 0);
          perfMap.set(Number(item.subject_id), cur);
        }
      } catch {
        // ignore malformed row
      }
    }

    const subjects = (
      db
        .prepare(
          `SELECT s.id, s.name_en, s.name_hi,
                  (SELECT COUNT(*) FROM questions q WHERE q.subject_id = s.id AND q.status IN ('approved', 'published')) as question_count
           FROM subjects s
           WHERE s.is_active = 1
           ORDER BY s.name_en ASC`
        )
        .all() as Array<{ id: number; name_en: string; name_hi: string; question_count: number }>
    )
      .filter((s) => Number(s.question_count) > 0)
      .map((s) => {
      const p = perfMap.get(Number(s.id));
      const accuracy = p && p.attempted > 0 ? Math.round((p.correct / p.attempted) * 100) : null;
      return {
        ...s,
        accuracy,
        is_weak: accuracy !== null && accuracy < 65,
      };
    });

    const bookmarkCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c
           FROM student_question_bookmarks b
           LEFT JOIN student_error_notebook_state e ON e.user_id = b.user_id AND e.question_id = b.question_id
           WHERE b.user_id = ? AND COALESCE(e.resolved, 0) = 0`
        )
        .get(userId) as { c: number }
    ).c;

    return res.json({
      subjects: subjects.sort((a, b) => (a.accuracy ?? 101) - (b.accuracy ?? 101)),
      error_notebook_count: Number(bookmarkCount || 0),
    });
  });

  router.post('/student/custom-drill/start', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const rawIds = Array.isArray(req.body?.subject_ids)
      ? req.body.subject_ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const includeBookmarks = Boolean(req.body?.include_bookmarks);
    const difficulty = ['Easy', 'Medium', 'Hard'].includes(String(req.body?.difficulty))
      ? String(req.body.difficulty)
      : 'All';
    const questionCount = Math.max(3, Math.min(20, Math.round(Number(req.body?.question_count) || 10)));
    const durationMinutes = Math.max(3, Math.min(45, Math.round(Number(req.body?.duration_minutes) || questionCount)));

    const pickedIds = new Set<number>();

    if (includeBookmarks) {
      const bmRows = db
        .prepare(
          `SELECT q.id FROM student_question_bookmarks b
           LEFT JOIN student_error_notebook_state e ON e.user_id = b.user_id AND e.question_id = b.question_id
           INNER JOIN questions q ON q.id = b.question_id
           WHERE b.user_id = ? AND COALESCE(e.resolved, 0) = 0
           ORDER BY b.created_at DESC
           LIMIT ?`
        )
        .all(userId, questionCount) as Array<{ id: number }>;
      for (const r of bmRows) pickedIds.add(Number(r.id));
    }

    if (pickedIds.size < questionCount) {
      const where: string[] = ["q.status IN ('approved', 'published')"];
      const args: Array<string | number> = [];
      if (rawIds.length > 0) {
        where.push(`q.subject_id IN (${rawIds.map(() => '?').join(',')})`);
        args.push(...rawIds);
      }
      if (difficulty !== 'All') {
        where.push('q.difficulty = ?');
        args.push(difficulty);
      }
      const rows = db
        .prepare(`SELECT q.id FROM questions q WHERE ${where.join(' AND ')} ORDER BY RANDOM() LIMIT ?`)
        .all(...args, questionCount * 2) as Array<{ id: number }>;
      for (const r of rows) {
        if (pickedIds.size >= questionCount) break;
        pickedIds.add(Number(r.id));
      }
    }

    // Fallback: top up from any published questions if selected filters had too few items
    if (pickedIds.size < Math.min(3, questionCount)) {
      const fallback = db
        .prepare("SELECT id FROM questions WHERE status IN ('approved', 'published') ORDER BY RANDOM() LIMIT ?")
        .all(questionCount) as Array<{ id: number }>;
      for (const r of fallback) {
        if (pickedIds.size >= questionCount) break;
        pickedIds.add(Number(r.id));
      }
    }

    const qIds = Array.from(pickedIds);
    if (qIds.length === 0) {
      return res.status(400).json({ error: 'No published questions available to build a custom drill yet.' });
    }

    const examRow = db.prepare('SELECT id FROM exams ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    if (!examRow) return res.status(400).json({ error: 'No exam record found for drill creation.' });

    const ruleRow = db.prepare('SELECT id FROM scoring_rule_versions ORDER BY id ASC LIMIT 1').get() as
      | { id: number }
      | undefined;

    const drillSlug = `custom-drill-${userId}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const totalMarks = qIds.length;
    const passingMarks = Math.max(1, Math.round(qIds.length * 0.4 * 10) / 10);
    const titleEn = includeBookmarks
      ? `Weak-Topic & Error Notebook Drill (${qIds.length} Qs)`
      : `Custom Weak-Topic Drill (${qIds.length} Qs)`;
    const titleHi = includeBookmarks
      ? `कमज़ोर विषय व त्रुटि नोटबुक ड्रिल (${qIds.length} प्रश्न)`
      : `कस्टम कमज़ोर विषय ड्रिल (${qIds.length} प्रश्न)`;

    const testInfo = db
      .prepare(
        `INSERT INTO tests (
           exam_id, scoring_rule_version_id, slug, title_en, title_hi, test_type,
           instructions_en, instructions_hi, duration_seconds, total_marks, passing_marks,
           negative_marking, is_free, is_published, leaderboard_public, show_explanations, language_mode
         ) VALUES (?, ?, ?, ?, ?, 'custom_drill', ?, ?, ?, ?, ?, 1, 1, 0, 0, 1, 'bilingual')`
      )
      .run(
        examRow.id,
        ruleRow?.id || 1,
        drillSlug,
        titleEn,
        titleHi,
        'Targeted practice drill generated from your selected weak topics and difficulty.',
        'आपके चुने गए कमज़ोर विषयों और कठिनाई स्तर से तैयार लक्षित अभ्यास ड्रिल।',
        durationMinutes * 60,
        totalMarks,
        passingMarks
      );
    const testId = Number(testInfo.lastInsertRowid);

    const insTq = db.prepare('INSERT INTO test_questions (test_id, question_id, sort_order) VALUES (?, ?, ?)');
    qIds.forEach((qid, idx) => insTq.run(testId, qid, idx + 1));

    const startedAt = new Date().toISOString();
    const deadlineAt = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();
    const attemptInfo = db
      .prepare(
        `INSERT INTO test_attempts (
           test_id, user_id, scoring_rule_version_id, attempt_number,
           started_at, server_deadline_at, status, question_order_json, idempotency_key
         ) VALUES (?, ?, ?, 1, ?, ?, 'in_progress', ?, ?)`
      )
      .run(
        testId,
        userId,
        ruleRow?.id || 1,
        startedAt,
        deadlineAt,
        JSON.stringify(qIds),
        `drill-${userId}-${crypto.randomUUID()}`
      );

    return res.status(201).json({
      attemptId: Number(attemptInfo.lastInsertRowid),
      testId,
      questionCount: qIds.length,
      durationMinutes,
      title_en: titleEn,
      title_hi: titleHi,
    });
  });

  // ===========================================================================
  // 4. ADMIN SMTP TEST EMAIL & DELIVERY LOGS
  // ===========================================================================

  router.post('/admin/system-config/test-email', requirePermission('settings.manage'), async (req: AuthedRequest, res) => {
    const to = String(req.body?.to || req.user!.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(to)) {
      return res.status(400).json({ error: 'Please enter a valid recipient email address.' });
    }

    const cfg = loadActiveSmtpConfig();
    if (!cfg.configured) {
      return res.status(400).json({
        error: 'SMTP server is not configured yet. Save MAIL_HOST, port, sender address, and credentials first.',
      });
    }

    const result = await sendSmtpEmail(
      {
        to,
        category: 'admin_test',
        subject: 'TaiyariDesk SMTP Test Notification',
        text: `Success! Your TaiyariDesk SMTP server (${cfg.host}:${cfg.port}) delivered this test email at ${new Date().toISOString()}.`,
        html: `<div style="font-family:sans-serif;max-width:520px;padding:20px;border:1px solid #e2e8f0;border-radius:12px;"><h2 style="color:#1d4ed8;margin:0 0 8px;">TaiyariDesk SMTP Verified</h2><p style="color:#334155;font-size:14px;">Your email server (<strong>${escapeHtmlBasic(cfg.host)}:${cfg.port}</strong>) successfully delivered this test message.</p><p style="color:#64748b;font-size:12px;">Sent at ${new Date().toISOString()}</p></div>`,
      },
      cfg
    );

    logAudit(getDb(), {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: result.ok ? 'admin.smtp_test_sent' : 'admin.smtp_test_failed',
      entityType: 'settings',
      details: JSON.stringify({ to, host: cfg.host, status: result.status }),
      ipAddress: getClientIp(req),
    });

    if (!result.ok) {
      return res.status(502).json({ error: result.error || 'SMTP delivery failed.', status: result.status });
    }
    return res.json({ ok: true, status: result.status, host: result.host, recipient: to });
  });

  router.get('/admin/email-logs', requirePermission('settings.manage'), (_req, res) => {
    const db = getDb();
    const logs = db
      .prepare('SELECT id, recipient_email, subject, category, status, provider_host, error_message, created_at FROM email_logs ORDER BY id DESC LIMIT 25')
      .all();
    return res.json({ logs });
  });

  return router;
}
