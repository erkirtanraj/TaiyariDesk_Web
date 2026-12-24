import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Response } from 'express';
import { getDb, logAudit } from './db.ts';
import {
  buildCourseJsonLd,
  canAcceptNewEnrollment,
  canAccessLesson,
  checkCertificateEligibility,
  clampWatchDeltaSeconds,
  computeAssignmentStatus,
  computeCourseCompletion,
  extractYouTubeEmbedUrl,
  evaluateLessonCompletion,
  generateCertificateNumber,
  generateCertificatePdf,
  isEnrollmentAccessible,
  isScheduledCourseLive,
  resolveSafeVaultPath,
  validateProtectedFileUpload,
  type LessonProgressRecord,
  type ProgressLessonRef,
} from './lmsEngine.ts';
import {
  PRIVATE_ASSIGNMENTS_DIR,
  PRIVATE_MATERIALS_DIR,
  PRIVATE_VAULT_ROOT,
  ensurePrivateVaultDirs,
} from './phase3Db.ts';
import {
  getClientIp,
  requireAuth,
  requirePermission,
  resolveBearerUser,
  type AuthUser,
  type AuthedRequest,
} from './routes.ts';
import { sanitizeSlug, sanitizeUrl } from './security.ts';
import { decodeBase64Upload } from './phase5Engine.ts';
import {
  checkPaidMaterialEntitlement,
  incrementMaterialEntitlementDownload,
} from './phase4Routes.ts';

function isGlobalLmsAdmin(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  return (
    user.roles.includes('super_admin') ||
    user.roles.includes('admin') ||
    user.permissions.includes('enrollments.manage')
  );
}

function isAssignedInstructorForCourse(userId: number, courseId: number): boolean {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT 1 as ok FROM instructor_course_assignments WHERE user_id = ? AND course_id = ?
       UNION
       SELECT 1 as ok FROM courses WHERE id = ? AND instructor_user_id = ?
       LIMIT 1`
    )
    .get(userId, courseId, courseId, userId) as { ok: number } | undefined;
  return Boolean(row);
}

function canManageSpecificCourse(user: AuthUser | null | undefined, courseId: number): boolean {
  if (!user) return false;
  if (isGlobalLmsAdmin(user)) return true;
  if (user.roles.includes('instructor') || user.permissions.includes('lms.instructor')) {
    return isAssignedInstructorForCourse(user.id, courseId);
  }
  return false;
}

function pushNotification(
  userId: number,
  titleEn: string,
  titleHi: string,
  bodyEn: string,
  bodyHi: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO notifications (user_id, title_en, title_hi, body_en, body_hi, is_read)
     VALUES (?, ?, ?, ?, ?, 0)`
  ).run(userId, titleEn, titleHi, bodyEn, bodyHi);
}

function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((x) => String(x)).filter(Boolean);
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * Reusable EnrollmentService — handles Free enrollment, Admin grants, and future Phase 4 Razorpay verification.
 */
export function enrollStudentInCourse(params: {
  userId: number;
  courseId: number;
  enrollmentType: 'free' | 'paid' | 'subscription' | 'admin_grant';
  status?: 'active' | 'expired' | 'suspended' | 'completed' | 'cancelled' | 'refunded';
  paymentReference?: string;
  amountPaidInr?: number;
  expiresAt?: string | null;
  grantedBy?: number | null;
  notes?: string;
}) {
  const db = getDb();
  const status = params.status || 'active';
  const existing = db
    .prepare('SELECT id, status FROM course_enrollments WHERE user_id = ? AND course_id = ?')
    .get(params.userId, params.courseId) as { id: number; status: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE course_enrollments
       SET enrollment_type = ?, status = ?, payment_reference = COALESCE(NULLIF(?, ''), payment_reference),
           amount_paid_inr = ?, expires_at = ?, notes = ?, granted_by = COALESCE(?, granted_by),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      params.enrollmentType,
      status,
      params.paymentReference || '',
      params.amountPaidInr ?? 0,
      params.expiresAt ?? null,
      params.notes || '',
      params.grantedBy ?? null,
      existing.id
    );
    return db.prepare('SELECT * FROM course_enrollments WHERE id = ?').get(existing.id) as Record<string, unknown>;
  }

  const ins = db
    .prepare(
      `INSERT INTO course_enrollments (
        user_id, course_id, enrollment_type, status, payment_reference, amount_paid_inr,
        starts_at, expires_at, notes, granted_by
      ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?, ?, ?)`
    )
    .run(
      params.userId,
      params.courseId,
      params.enrollmentType,
      status,
      params.paymentReference || '',
      params.amountPaidInr ?? 0,
      params.expiresAt ?? null,
      params.notes || '',
      params.grantedBy ?? null
    );

  const course = db
    .prepare('SELECT title_en, title_hi FROM courses WHERE id = ?')
    .get(params.courseId) as { title_en: string; title_hi: string } | undefined;
  if (course) {
    pushNotification(
      params.userId,
      `Enrolled in ${course.title_en}`,
      `${course.title_hi} में नामांकन सफल`,
      'Your course workspace, structured lessons, and protected study materials are now active.',
      'आपका कोर्स कार्यक्षेत्र, पाठ और सुरक्षित अध्ययन सामग्री अब सक्रिय हैं।'
    );
  }

  return db.prepare('SELECT * FROM course_enrollments WHERE id = ?').get(Number(ins.lastInsertRowid)) as Record<
    string,
    unknown
  >;
}

/**
 * Recompute & persist course_progress from lesson_progress rows.
 */
function recomputeCourseProgress(userId: number, courseId: number, lastLessonId?: number | null) {
  const db = getDb();
  const orderedLessons = db
    .prepare(
      `SELECT l.id, l.chapter_id, c.module_id, m.subject_id, l.is_mandatory, l.sort_order
       FROM lessons l
       INNER JOIN course_chapters c ON c.id = l.chapter_id
       INNER JOIN course_modules m ON m.id = c.module_id
       INNER JOIN course_subjects s ON s.id = m.subject_id
       WHERE l.course_id = ? AND l.status = 'published'
       ORDER BY s.sort_order ASC, m.sort_order ASC, c.sort_order ASC, l.sort_order ASC, l.id ASC`
    )
    .all(courseId) as unknown as ProgressLessonRef[];

  const progressRows = db
    .prepare(
      `SELECT lesson_id, status, watched_seconds, watch_position_seconds, completion_percent, last_accessed_at
       FROM lesson_progress WHERE user_id = ? AND course_id = ?`
    )
    .all(userId, courseId) as unknown as LessonProgressRecord[];

  const progMap = new Map<number, LessonProgressRecord>();
  let totalStudySeconds = 0;
  for (const r of progressRows) {
    progMap.set(r.lesson_id, r);
    totalStudySeconds += Number(r.watched_seconds || 0);
  }

  const summary = computeCourseCompletion(orderedLessons, progMap);
  const existingCp = db
    .prepare('SELECT completed_at, last_lesson_id FROM course_progress WHERE user_id = ? AND course_id = ?')
    .get(userId, courseId) as { completed_at: string | null; last_lesson_id: number | null } | undefined;

  const justCompleted = summary.isCourseCompleted && !existingCp?.completed_at;
  const completedAt = summary.isCourseCompleted ? existingCp?.completed_at || new Date().toISOString() : null;
  const effectiveLastLesson = lastLessonId ?? existingCp?.last_lesson_id ?? summary.nextRecommendedLessonId;

  db.prepare(
    `INSERT INTO course_progress (
      user_id, course_id, total_lessons, completed_lessons, required_lessons,
      completed_required_lessons, completion_percent, total_study_seconds,
      last_lesson_id, last_accessed_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)
    ON CONFLICT(user_id, course_id) DO UPDATE SET
      total_lessons = excluded.total_lessons,
      completed_lessons = excluded.completed_lessons,
      required_lessons = excluded.required_lessons,
      completed_required_lessons = excluded.completed_required_lessons,
      completion_percent = excluded.completion_percent,
      total_study_seconds = excluded.total_study_seconds,
      last_lesson_id = excluded.last_lesson_id,
      last_accessed_at = datetime('now'),
      completed_at = COALESCE(course_progress.completed_at, excluded.completed_at)`
  ).run(
    userId,
    courseId,
    summary.totalLessons,
    summary.completedLessons,
    summary.requiredLessons,
    summary.completedRequiredLessons,
    summary.completionPercent,
    totalStudySeconds,
    effectiveLastLesson,
    completedAt
  );

  if (justCompleted) {
    db.prepare(
      `UPDATE course_enrollments
       SET status = CASE WHEN status = 'active' THEN 'completed' ELSE status END,
           completed_at = COALESCE(completed_at, datetime('now')),
           updated_at = datetime('now')
       WHERE user_id = ? AND course_id = ?`
    ).run(userId, courseId);

    const course = db
      .prepare('SELECT title_en, title_hi, certificate_enabled FROM courses WHERE id = ?')
      .get(courseId) as { title_en: string; title_hi: string; certificate_enabled: number } | undefined;
    if (course) {
      pushNotification(
        userId,
        `Course Completed: ${course.title_en}`,
        `कोर्स पूर्ण हुआ: ${course.title_hi}`,
        course.certificate_enabled
          ? 'Congratulations! You completed all required lessons and can now generate your verified PDF certificate.'
          : 'Congratulations on completing all required lessons in this course!',
        course.certificate_enabled
          ? 'बधाई हो! आपने सभी अनिवार्य पाठ पूर्ण कर लिए हैं और अब अपना सत्यापित पीडीएफ प्रमाणपत्र डाउनलोड कर सकते हैं।'
          : 'इस कोर्स के सभी अनिवार्य पाठ पूर्ण करने पर बधाई!'
      );
    }
  }

  return { ...summary, totalStudySeconds, lastLessonId: effectiveLastLesson };
}

/**
 * Build full 5-level curriculum tree: Course -> Subjects -> Modules -> Chapters -> Lessons
 */
function buildCurriculumTree(
  courseId: number,
  user: AuthUser | null,
  enrollment: { status: string; starts_at?: string | null; expires_at?: string | null } | null
) {
  const db = getDb();
  const isStaff = canManageSpecificCourse(user, courseId);

  const subjects = db
    .prepare('SELECT * FROM course_subjects WHERE course_id = ? ORDER BY sort_order ASC, id ASC')
    .all(courseId) as Array<Record<string, unknown>>;
  const modules = db
    .prepare(
      `SELECT m.* FROM course_modules m
       INNER JOIN course_subjects s ON s.id = m.subject_id
       WHERE s.course_id = ?
       ORDER BY m.sort_order ASC, m.id ASC`
    )
    .all(courseId) as Array<Record<string, unknown>>;
  const chapters = db
    .prepare(
      `SELECT ch.* FROM course_chapters ch
       INNER JOIN course_modules m ON m.id = ch.module_id
       INNER JOIN course_subjects s ON s.id = m.subject_id
       WHERE s.course_id = ?
       ORDER BY ch.sort_order ASC, ch.id ASC`
    )
    .all(courseId) as Array<Record<string, unknown>>;
  const lessons = db
    .prepare(
      `SELECT l.id, l.chapter_id, l.course_id, l.slug, l.title_en, l.title_hi, l.lesson_type,
              l.summary_en, l.summary_hi, l.duration_seconds, l.is_preview, l.is_free,
              l.is_mandatory, l.allow_download, l.completion_rule, l.drip_release_at,
              l.practice_test_id, l.sort_order, l.status
       FROM lessons l
       WHERE l.course_id = ? AND l.status = 'published'
       ORDER BY l.sort_order ASC, l.id ASC`
    )
    .all(courseId) as Array<Record<string, unknown>>;

  const progressMap = new Map<number, Record<string, unknown>>();
  if (user) {
    const pRows = db
      .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND course_id = ?')
      .all(user.id, courseId) as Array<Record<string, unknown>>;
    for (const pr of pRows) {
      progressMap.set(Number(pr.lesson_id), pr);
    }
  }

  const lessonsByChapter = new Map<number, Array<Record<string, unknown>>>();
  for (const l of lessons) {
    const access = canAccessLesson({
      lessonIsPreview: Number(l.is_preview),
      lessonIsFree: Number(l.is_free),
      enrollment,
      isPrivilegedStaff: isStaff,
      dripReleaseAtIso: l.drip_release_at ? String(l.drip_release_at) : null,
    });
    const prog = progressMap.get(Number(l.id));
    const enriched = {
      ...l,
      can_access: access.allowed,
      access_reason: access.reason,
      unlock_at: access.unlockAt || null,
      progress_status: prog ? String(prog.status) : 'not_started',
      watch_position_seconds: prog ? Number(prog.watch_position_seconds) : 0,
      completion_percent: prog ? Number(prog.completion_percent) : 0,
    };
    const chId = Number(l.chapter_id);
    const list = lessonsByChapter.get(chId) || [];
    list.push(enriched);
    lessonsByChapter.set(chId, list);
  }

  const chaptersByModule = new Map<number, Array<Record<string, unknown>>>();
  for (const ch of chapters) {
    const chLessons = lessonsByChapter.get(Number(ch.id)) || [];
    const completedCount = chLessons.filter((x) => x.progress_status === 'completed').length;
    const chNode = {
      ...ch,
      lessons: chLessons,
      lesson_count: chLessons.length,
      completed_count: completedCount,
    };
    const mId = Number(ch.module_id);
    const list = chaptersByModule.get(mId) || [];
    list.push(chNode);
    chaptersByModule.set(mId, list);
  }

  const modulesBySubject = new Map<number, Array<Record<string, unknown>>>();
  for (const m of modules) {
    const mChaps = chaptersByModule.get(Number(m.id)) || [];
    const mLessonsCount = mChaps.reduce((acc, c) => acc + Number(c.lesson_count || 0), 0);
    const mCompletedCount = mChaps.reduce((acc, c) => acc + Number(c.completed_count || 0), 0);
    const mNode = {
      ...m,
      chapters: mChaps,
      lesson_count: mLessonsCount,
      completed_count: mCompletedCount,
    };
    const sId = Number(m.subject_id);
    const list = modulesBySubject.get(sId) || [];
    list.push(mNode);
    modulesBySubject.set(sId, list);
  }

  return subjects.map((s) => {
    const sMods = modulesBySubject.get(Number(s.id)) || [];
    const sLessonsCount = sMods.reduce((acc, m) => acc + Number(m.lesson_count || 0), 0);
    const sCompletedCount = sMods.reduce((acc, m) => acc + Number(m.completed_count || 0), 0);
    return {
      ...s,
      modules: sMods,
      lesson_count: sLessonsCount,
      completed_count: sCompletedCount,
    };
  });
}

function sendSafePdfBuffer(res: Response, buf: Buffer, downloadName: string, inline = false): void {
  const safeName = downloadName.replace(/[^a-zA-Z0-9._-]/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`
  );
  res.send(buf);
}

export function createPhase3Router() {
  const router = express.Router();

  // =========================================================================
  // 1. PUBLIC COURSE CATALOG, COURSE DETAIL & SEO METADATA
  // =========================================================================

  router.get('/public/courses', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const category = String(req.query.category || 'all').trim();
    const type = String(req.query.type || 'all').trim();
    const format = String(req.query.format || 'all').trim();
    const language = String(req.query.language || 'all').trim();
    const level = String(req.query.level || 'all').trim();
    const subjectSlug = String(req.query.subject || 'all').trim();
    const sort = String(req.query.sort || 'featured').trim();
    const priceMin = req.query.price_min !== undefined && req.query.price_min !== '' ? Number(req.query.price_min) : null;
    const priceMax = req.query.price_max !== undefined && req.query.price_max !== '' ? Number(req.query.price_max) : null;
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 24)));
    const offset = (page - 1) * limit;

    const categories = db
      .prepare(
        `SELECT cc.*,
                (SELECT COUNT(*) FROM courses c
                 WHERE c.category_id = cc.id AND c.status = 'published'
                   AND (c.scheduled_publish_at IS NULL OR c.scheduled_publish_at <= datetime('now'))) as course_count
         FROM course_categories cc
         WHERE cc.is_active = 1
         ORDER BY cc.sort_order ASC, cc.id ASC`
      )
      .all();

    const where: string[] = [
      "c.status = 'published'",
      "(c.scheduled_publish_at IS NULL OR c.scheduled_publish_at <= datetime('now'))",
    ];
    const params: Array<string | number> = [];

    if (category && category !== 'all') {
      where.push('cc.slug = ?');
      params.push(category);
    }
    if (type && type !== 'all') {
      where.push('c.course_type = ?');
      params.push(type);
    }
    if (format && format !== 'all') {
      where.push('c.course_format = ?');
      params.push(format);
    }
    if (language && language !== 'all') {
      where.push('c.language = ?');
      params.push(language);
    }
    if (level && level !== 'all') {
      where.push('c.level = ?');
      params.push(level);
    }
    if (subjectSlug && subjectSlug !== 'all') {
      where.push(
        `EXISTS (SELECT 1 FROM course_subject_links csl INNER JOIN subjects sx ON sx.id = csl.subject_id WHERE csl.course_id = c.id AND sx.slug = ?)`
      );
      params.push(subjectSlug);
    }
    if (priceMin !== null && Number.isFinite(priceMin)) {
      where.push('(CASE WHEN c.course_type = \'free\' THEN 0 WHEN c.discount_price_inr > 0 AND c.discount_price_inr < c.price_inr THEN c.discount_price_inr ELSE c.price_inr END) >= ?');
      params.push(priceMin);
    }
    if (priceMax !== null && Number.isFinite(priceMax)) {
      where.push('(CASE WHEN c.course_type = \'free\' THEN 0 WHEN c.discount_price_inr > 0 AND c.discount_price_inr < c.price_inr THEN c.discount_price_inr ELSE c.price_inr END) <= ?');
      params.push(priceMax);
    }
    if (q) {
      where.push(
        '(LOWER(c.title_en) LIKE ? OR LOWER(c.title_hi) LIKE ? OR LOWER(c.short_description_en) LIKE ? OR LOWER(cc.name_en) LIKE ? OR LOWER(c.course_code) LIKE ?)'
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }

    const orderMap: Record<string, string> = {
      featured: 'c.is_featured DESC, c.id ASC',
      newest: 'c.id DESC',
      price_low: "(CASE WHEN c.course_type = 'free' THEN 0 WHEN c.discount_price_inr > 0 AND c.discount_price_inr < c.price_inr THEN c.discount_price_inr ELSE c.price_inr END) ASC, c.id ASC",
      price_high: "(CASE WHEN c.course_type = 'free' THEN 0 WHEN c.discount_price_inr > 0 AND c.discount_price_inr < c.price_inr THEN c.discount_price_inr ELSE c.price_inr END) DESC, c.id ASC",
      popular: 'enrolled_count DESC, c.is_featured DESC',
      rating: 'rating_avg DESC, review_count DESC',
    };
    const orderBy = orderMap[sort] || orderMap.featured;

    const whereSql = where.join(' AND ');
    const total = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM courses c
           INNER JOIN course_categories cc ON cc.id = c.category_id
           WHERE ${whereSql}`
        )
        .get(...params) as { c: number }
    ).c;

    const rows = db
      .prepare(
        `SELECT c.*, cc.slug as category_slug, cc.name_en as category_name_en, cc.name_hi as category_name_hi,
                e.name_en as exam_name_en, e.name_hi as exam_name_hi, e.slug as exam_slug,
                COALESCE(u.name, ip.name_en, 'TaiyariDesk Faculty') as instructor_name_en,
                COALESCE(ip.name_hi, u.name, 'TaiyariDesk संकाय') as instructor_name_hi,
                (SELECT COUNT(*) FROM course_subjects cs WHERE cs.course_id = c.id) as subject_count,
                (SELECT COUNT(*) FROM course_modules cm INNER JOIN course_subjects cs ON cs.id = cm.subject_id WHERE cs.course_id = c.id) as module_count,
                (SELECT COUNT(*) FROM course_chapters ch INNER JOIN course_modules cm ON cm.id = ch.module_id INNER JOIN course_subjects cs ON cs.id = cm.subject_id WHERE cs.course_id = c.id) as chapter_count,
                (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.status = 'published') as lesson_count,
                (SELECT COALESCE(SUM(l.duration_seconds), 0) FROM lessons l WHERE l.course_id = c.id AND l.status = 'published') as total_video_seconds,
                (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.status IN ('active', 'completed')) as enrolled_count,
                (SELECT COUNT(*) FROM study_materials sm WHERE sm.course_id = c.id AND sm.is_active = 1) as material_count,
                (SELECT COUNT(*) FROM live_classes lc WHERE lc.course_id = c.id AND lc.status IN ('upcoming', 'live')) as live_class_count,
                (SELECT ROUND(AVG(r.rating), 1) FROM course_reviews r WHERE r.course_id = c.id AND r.is_approved = 1) as rating_avg,
                (SELECT COUNT(*) FROM course_reviews r WHERE r.course_id = c.id AND r.is_approved = 1) as review_count
         FROM courses c
         INNER JOIN course_categories cc ON cc.id = c.category_id
         LEFT JOIN exams e ON e.id = c.exam_id
         LEFT JOIN users u ON u.id = c.instructor_user_id
         LEFT JOIN instructors ip ON ip.id = c.instructor_profile_id
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const enrollmentByCourse = new Map<number, string>();
    const bookmarkedIds = new Set<number>();
    if (user) {
      const myEnroll = db
        .prepare('SELECT course_id, status FROM course_enrollments WHERE user_id = ?')
        .all(user.id) as Array<{ course_id: number; status: string }>;
      for (const e of myEnroll) enrollmentByCourse.set(e.course_id, e.status);
      const bms = db
        .prepare("SELECT item_id FROM student_bookmarks WHERE user_id = ? AND item_type = 'course'")
        .all(user.id) as Array<{ item_id: number }>;
      for (const b of bms) bookmarkedIds.add(Number(b.item_id));
    }

    const courses = rows.map((r) => ({
      ...r,
      rating_avg: r.rating_avg ? Number(r.rating_avg) : 4.8,
      review_count: Number(r.review_count || 0),
      what_you_learn: parseJsonArray(r.what_you_learn_json),
      prerequisites: parseJsonArray(r.prerequisites_json),
      features: parseJsonArray(r.features_json),
      my_enrollment_status: enrollmentByCourse.get(Number(r.id)) || null,
      is_bookmarked: bookmarkedIds.has(Number(r.id)),
    }));

    return res.json({ categories, courses, total, page, limit });
  });

  router.get('/public/courses/:slug', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const slug = String(req.params.slug || '').trim();

    const course = db
      .prepare(
        `SELECT c.*, cc.slug as category_slug, cc.name_en as category_name_en, cc.name_hi as category_name_hi,
                e.slug as exam_slug, e.name_en as exam_name_en, e.name_hi as exam_name_hi,
                COALESCE(u.name, ip.name_en, 'TaiyariDesk Faculty') as instructor_name_en,
                COALESCE(ip.name_hi, u.name, 'TaiyariDesk संकाय') as instructor_name_hi,
                COALESCE(ip.specialization_en, 'Competitive Exam Faculty') as instructor_specialization_en,
                COALESCE(ip.experience_years, 8) as instructor_experience_years,
                COALESCE(ip.qualification, '') as instructor_qualification,
                COALESCE(ip.avatar_url, '') as instructor_avatar_url,
                COALESCE(ip.bio_en, '') as instructor_bio_en,
                (SELECT COUNT(*) FROM course_subjects cs WHERE cs.course_id = c.id) as subject_count,
                (SELECT COUNT(*) FROM course_modules cm INNER JOIN course_subjects cs ON cs.id = cm.subject_id WHERE cs.course_id = c.id) as module_count,
                (SELECT COUNT(*) FROM course_chapters ch INNER JOIN course_modules cm ON cm.id = ch.module_id INNER JOIN course_subjects cs ON cs.id = cm.subject_id WHERE cs.course_id = c.id) as chapter_count,
                (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.status = 'published') as lesson_count,
                (SELECT COALESCE(SUM(l.duration_seconds), 0) FROM lessons l WHERE l.course_id = c.id AND l.status = 'published') as total_video_seconds,
                (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.status IN ('active', 'completed')) as enrolled_count
         FROM courses c
         INNER JOIN course_categories cc ON cc.id = c.category_id
         LEFT JOIN exams e ON e.id = c.exam_id
         LEFT JOIN users u ON u.id = c.instructor_user_id
         LEFT JOIN instructors ip ON ip.id = c.instructor_profile_id
         WHERE c.slug = ?`
      )
      .get(slug) as Record<string, unknown> | undefined;

    if (!course) {
      return res.status(404).json({ error: 'Course not found.' });
    }
    const courseId = Number(course.id);
    const livePublished = isScheduledCourseLive(
      String(course.status),
      course.scheduled_publish_at ? String(course.scheduled_publish_at) : null
    );
    if (!livePublished && !canManageSpecificCourse(user, courseId)) {
      return res.status(404).json({ error: 'Course not found.' });
    }

    const enrollment = user
      ? (db
          .prepare('SELECT * FROM course_enrollments WHERE user_id = ? AND course_id = ?')
          .get(user.id, courseId) as Record<string, unknown> | undefined) || null
      : null;

    const enrollmentAccessible = isEnrollmentAccessible(
      enrollment as { status: string; starts_at?: string | null; expires_at?: string | null } | null
    );
    const curriculum = buildCurriculumTree(
      courseId,
      user,
      enrollment as { status: string; starts_at?: string | null; expires_at?: string | null } | null
    );

    const progress = user
      ? (db
          .prepare('SELECT * FROM course_progress WHERE user_id = ? AND course_id = ?')
          .get(user.id, courseId) as Record<string, unknown> | undefined) || null
      : null;

    const liveClasses = db
      .prepare(
        `SELECT id, title_en, title_hi, description_en, description_hi, scheduled_date, start_time, end_time,
                instructor_name, language, status,
                CASE WHEN ? = 1 THEN meeting_url ELSE '' END as meeting_url,
                CASE WHEN ? = 1 THEN recording_url ELSE '' END as recording_url
         FROM live_classes
         WHERE course_id = ?
         ORDER BY scheduled_date ASC, start_time ASC`
      )
      .all(
        enrollmentAccessible || canManageSpecificCourse(user, courseId) ? 1 : 0,
        enrollmentAccessible || canManageSpecificCourse(user, courseId) ? 1 : 0,
        courseId
      );

    const materials = db
      .prepare(
        `SELECT id, title_en, title_hi, description_en, description_hi, subject_name, chapter_name,
                access_type, file_name, file_size_bytes, download_count
         FROM study_materials
         WHERE course_id = ? AND is_active = 1
         ORDER BY id ASC`
      )
      .all(courseId);

    const certificate = user
      ? (db
          .prepare('SELECT * FROM certificates WHERE user_id = ? AND course_id = ?')
          .get(user.id, courseId) as Record<string, unknown> | undefined) || null
      : null;

    const reviews = db
      .prepare(
        `SELECT r.id, r.course_id, r.user_id, r.rating, r.title, r.comment, r.created_at, u.name as student_name
         FROM course_reviews r
         INNER JOIN users u ON u.id = r.user_id
         WHERE r.course_id = ? AND r.is_approved = 1
         ORDER BY r.created_at DESC LIMIT 30`
      )
      .all(courseId) as Array<Record<string, unknown>>;

    const ratingSummary = db
      .prepare(
        `SELECT ROUND(AVG(rating), 1) as avg_rating, COUNT(*) as count
         FROM course_reviews WHERE course_id = ? AND is_approved = 1`
      )
      .get(courseId) as { avg_rating: number | null; count: number };

    const announcements = db
      .prepare(
        `SELECT a.*, u.name as author_name
         FROM course_announcements a
         LEFT JOIN users u ON u.id = a.author_user_id
         WHERE a.course_id = ?
         ORDER BY a.is_pinned DESC, a.created_at DESC LIMIT 20`
      )
      .all(courseId);

    const linkedSubjects = db
      .prepare(
        `SELECT s.id, s.slug, s.subject_code, s.name_en, s.name_hi, s.icon_name
         FROM course_subject_links csl
         INNER JOIN subjects s ON s.id = csl.subject_id
         WHERE csl.course_id = ?
         ORDER BY csl.sort_order ASC, s.name_en ASC`
      )
      .all(courseId);

    let offers: Array<Record<string, unknown>> = [];
    try {
      offers = db
        .prepare(
          `SELECT code, title_en, title_hi, discount_type, discount_value, min_order_paise, max_discount_paise
           FROM coupons
           WHERE is_active = 1
             AND (applicable_product_type = 'all' OR applicable_product_type = 'course')
             AND (applicable_product_id IS NULL OR applicable_product_id = ?)
             AND (starts_at IS NULL OR starts_at <= datetime('now'))
             AND (expires_at IS NULL OR expires_at >= datetime('now'))
           ORDER BY id ASC LIMIT 5`
        )
        .all(courseId) as Array<Record<string, unknown>>;
    } catch {
      offers = [];
    }

    const isBookmarked = user
      ? Boolean(
          db
            .prepare("SELECT 1 as ok FROM student_bookmarks WHERE user_id = ? AND item_type = 'course' AND item_id = ?")
            .get(user.id, courseId)
        )
      : false;

    const myReview = user
      ? (db
          .prepare('SELECT * FROM course_reviews WHERE user_id = ? AND course_id = ?')
          .get(user.id, courseId) as Record<string, unknown> | undefined) || null
      : null;

    const capacity = course.enrollment_capacity ? Number(course.enrollment_capacity) : null;
    const isFull = !canAcceptNewEnrollment(capacity, Number(course.enrolled_count || 0));

    const siteUrl = process.env.APP_URL || 'https://taiyaridesk.in';
    const jsonLd = buildCourseJsonLd({
      title: String(course.title_en),
      description: String(course.short_description_en || course.description_en || ''),
      slug: String(course.slug),
      courseType: String(course.course_type),
      priceInr: Number(course.price_inr || 0),
      discountPriceInr: Number(course.discount_price_inr || 0),
      instructorName: String(course.instructor_name_en || 'TaiyariDesk Faculty'),
      language: String(course.language || 'bilingual'),
      siteUrl,
    });

    return res.json({
      course: {
        ...course,
        rating_avg: ratingSummary?.avg_rating ?? 0,
        review_count: Number(ratingSummary?.count || 0),
        is_full: isFull,
        what_you_learn: parseJsonArray(course.what_you_learn_json),
        prerequisites: parseJsonArray(course.prerequisites_json),
        features: parseJsonArray(course.features_json),
      },
      curriculum,
      enrollment,
      enrollmentAccessible,
      progress,
      liveClasses,
      materials,
      certificate,
      reviews,
      myReview,
      ratingSummary: {
        average: ratingSummary?.avg_rating ?? 0,
        count: Number(ratingSummary?.count || 0),
      },
      announcements,
      linkedSubjects,
      offers,
      isBookmarked,
      seo: {
        canonicalUrl: `${siteUrl.replace(/\/+$/, '')}/courses/${course.slug}`,
        metaTitle: String(course.seo_title || `${course.title_en} | TaiyariDesk`),
        metaDescription: String(course.seo_description || course.short_description_en || ''),
        metaKeywords: String(course.seo_keywords || ''),
        jsonLd,
        breadcrumbs: [
          { label: 'Home', path: '/' },
          { label: 'Courses', path: '/courses' },
          { label: String(course.category_name_en), path: `/courses?category=${course.category_slug}` },
          { label: String(course.title_en), path: `/courses/${course.slug}` },
        ],
      },
    });
  });

  // Public Free Preview Lesson Player API — NEVER exposes private URLs or locked paid lessons
  router.get('/public/courses/:slug/preview/:lessonId', (req: AuthedRequest, res) => {
    const db = getDb();
    const slug = String(req.params.slug || '').trim();
    const lessonId = Number(req.params.lessonId);

    const lesson = db
      .prepare(
        `SELECT l.id, l.course_id, l.title_en, l.title_hi, l.lesson_type, l.summary_en, l.summary_hi,
                l.content_en, l.content_hi, l.notes_en, l.notes_hi, l.duration_seconds,
                l.is_preview, l.is_free, l.allow_download, l.drip_release_at, l.external_url,
                c.slug as course_slug, c.title_en as course_title_en, c.title_hi as course_title_hi
         FROM lessons l
         INNER JOIN courses c ON c.id = l.course_id
         WHERE l.id = ? AND c.slug = ? AND l.status = 'published' AND c.status = 'published'`
      )
      .get(lessonId, slug) as Record<string, unknown> | undefined;

    if (!lesson) {
      return res.status(404).json({ error: 'Preview lesson not found.' });
    }

    const access = canAccessLesson({
      lessonIsPreview: Number(lesson.is_preview),
      lessonIsFree: Number(lesson.is_free),
      enrollment: null,
      isPrivilegedStaff: false,
      dripReleaseAtIso: lesson.drip_release_at ? String(lesson.drip_release_at) : null,
    });

    if (!access.allowed) {
      return res.status(403).json({
        error:
          access.reason === 'drip_locked'
            ? `This preview lesson unlocks on ${access.unlockAt}.`
            : 'This lesson is locked. Enroll or purchase the course to unlock full access.',
        reason: access.reason,
        unlockAt: access.unlockAt || null,
      });
    }

    const video = db
      .prepare(
        'SELECT provider, video_url, embed_url, duration_seconds, thumbnail_url, security_note FROM lesson_videos WHERE lesson_id = ?'
      )
      .get(lessonId) as Record<string, unknown> | undefined;

    const attachments = db
      .prepare(
        `SELECT la.id, la.title_en, la.title_hi, la.material_id, la.external_url,
                sm.file_name, sm.file_size_bytes
         FROM lesson_attachments la
         LEFT JOIN study_materials sm ON sm.id = la.material_id
         WHERE la.lesson_id = ?
         ORDER BY la.sort_order ASC, la.id ASC`
      )
      .all(lessonId);

    return res.json({
      lesson,
      video: video || null,
      attachments,
      isPreviewOnly: true,
    });
  });

  // Public XML Sitemap for Courses + Exams
  router.get('/public/sitemap-courses.xml', (_req, res) => {
    const db = getDb();
    const base = (process.env.APP_URL || 'https://taiyaridesk.in').replace(/\/+$/, '');
    const courses = db
      .prepare("SELECT slug, updated_at FROM courses WHERE status = 'published' ORDER BY id ASC")
      .all() as Array<{ slug: string; updated_at: string }>;
    const urls = courses
      .map(
        (c) =>
          `  <url><loc>${base}/courses/${c.slug}</loc><lastmod>${(c.updated_at || '').slice(0, 10) || '2026-12-07'}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`
      )
      .join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  });

  // Privacy-Safe Public Certificate Verification
  router.get('/public/certificates/verify/:code', (req, res) => {
    const db = getDb();
    const code = String(req.params.code || '').trim().toUpperCase();
    if (!code || code.length > 64) {
      return res.status(400).json({ valid: false, error: 'Please enter a valid certificate serial number.' });
    }
    const cert = db
      .prepare(
        `SELECT c.certificate_number, c.student_name_snapshot, c.course_title_snapshot,
                c.completion_percent, c.issued_at, c.revoked_at,
                co.slug as course_slug, cc.name_en as category_name_en
         FROM certificates c
         LEFT JOIN courses co ON co.id = c.course_id
         LEFT JOIN course_categories cc ON cc.id = co.category_id
         WHERE UPPER(c.certificate_number) = ?`
      )
      .get(code) as Record<string, unknown> | undefined;

    if (!cert) {
      return res.status(404).json({
        valid: false,
        error: 'No TaiyariDesk certificate was found for that serial number.',
      });
    }

    const isRevoked = Boolean(cert.revoked_at);
    return res.json({
      valid: !isRevoked,
      status: isRevoked ? 'Revoked' : 'Verified',
      certificate: {
        certificate_number: cert.certificate_number,
        student_name: cert.student_name_snapshot,
        course_title: cert.course_title_snapshot,
        category_name: cert.category_name_en || 'Competitive Examination',
        completion_percent: cert.completion_percent,
        issued_at: cert.issued_at,
        revoked: isRevoked,
      },
    });
  });

  // =========================================================================
  // 2. STUDENT ENROLLMENT, LMS HUB, LESSON PLAYER & PROGRESS TRACKING
  // =========================================================================

  router.post('/student/courses/:courseId/enroll', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const courseId = Number(req.params.courseId);
    const course = db
      .prepare("SELECT * FROM courses WHERE id = ? AND status = 'published'")
      .get(courseId) as Record<string, unknown> | undefined;

    if (!course) {
      return res.status(404).json({ error: 'Published course not found.' });
    }

    if (
      !isScheduledCourseLive(
        String(course.status),
        course.scheduled_publish_at ? String(course.scheduled_publish_at) : null
      )
    ) {
      return res.status(404).json({ error: 'This course is scheduled for future release.' });
    }

    // Security rule: Never activate paid/subscription access from client requests or redirect URLs
    if (course.course_type !== 'free') {
      return res.status(402).json({
        error:
          'Paid and subscription courses require server-verified payment (Razorpay checkout) or an Administrator enrollment grant. Direct URL/client activation is disabled.',
        requiresPayment: true,
        price_inr: course.price_inr,
        discount_price_inr: course.discount_price_inr,
      });
    }

    // Check enrollment capacity if configured
    const existingEnroll = db
      .prepare('SELECT id FROM course_enrollments WHERE user_id = ? AND course_id = ?')
      .get(req.user!.id, courseId);
    if (!existingEnroll && course.enrollment_capacity) {
      const currentCount = (
        db
          .prepare("SELECT COUNT(*) as c FROM course_enrollments WHERE course_id = ? AND status IN ('active', 'completed')")
          .get(courseId) as { c: number }
      ).c;
      if (!canAcceptNewEnrollment(Number(course.enrollment_capacity), currentCount)) {
        return res.status(409).json({
          error: 'This batch has reached its maximum enrollment capacity.',
          code: 'CAPACITY_FULL',
        });
      }
    }

    const validityDays = course.validity_days ? Number(course.validity_days) : null;
    const expiresAt =
      validityDays && validityDays > 0
        ? new Date(Date.now() + validityDays * 86_400_000).toISOString()
        : null;

    const enrollment = enrollStudentInCourse({
      userId: req.user!.id,
      courseId,
      enrollmentType: 'free',
      status: 'active',
      amountPaidInr: 0,
      expiresAt,
    });
    const progress = recomputeCourseProgress(req.user!.id, courseId);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'lms.course.enrolled',
      entityType: 'course',
      entityId: courseId,
      details: `Free self-enrollment in ${course.slug}`,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ enrollment, progress });
  });

  router.get('/student/lms-hub', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    const enrolledCourses = db
      .prepare(
        `SELECT ce.*, c.slug, c.title_en, c.title_hi, c.course_type, c.duration_label, c.language, c.level,
                c.certificate_enabled, c.min_completion_percent,
                cc.name_en as category_name_en, cc.name_hi as category_name_hi,
                COALESCE(cp.total_lessons, (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.status = 'published')) as total_lessons,
                COALESCE(cp.completed_lessons, 0) as completed_lessons,
                COALESCE(cp.completion_percent, 0) as completion_percent,
                COALESCE(cp.total_study_seconds, 0) as total_study_seconds,
                cp.last_lesson_id, cp.last_accessed_at,
                cert.certificate_number
         FROM course_enrollments ce
         INNER JOIN courses c ON c.id = ce.course_id
         INNER JOIN course_categories cc ON cc.id = c.category_id
         LEFT JOIN course_progress cp ON cp.user_id = ce.user_id AND cp.course_id = ce.course_id
         LEFT JOIN certificates cert ON cert.user_id = ce.user_id AND cert.course_id = ce.course_id AND cert.revoked_at IS NULL
         WHERE ce.user_id = ?
         ORDER BY COALESCE(cp.last_accessed_at, ce.enrolled_at) DESC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    const recentLessons = db
      .prepare(
        `SELECT lp.*, l.title_en, l.title_hi, l.lesson_type, l.duration_seconds,
                c.slug as course_slug, c.title_en as course_title_en, c.title_hi as course_title_hi
         FROM lesson_progress lp
         INNER JOIN lessons l ON l.id = lp.lesson_id
         INNER JOIN courses c ON c.id = lp.course_id
         WHERE lp.user_id = ?
         ORDER BY lp.last_accessed_at DESC
         LIMIT 8`
      )
      .all(userId);

    const activeCourseIds = enrolledCourses
      .filter((e) =>
        isEnrollmentAccessible({
          status: String(e.status),
          starts_at: e.starts_at ? String(e.starts_at) : null,
          expires_at: e.expires_at ? String(e.expires_at) : null,
        })
      )
      .map((e) => Number(e.course_id));

    let upcomingLiveClasses: Array<Record<string, unknown>> = [];
    let assignments: Array<Record<string, unknown>> = [];
    let studyMaterials: Array<Record<string, unknown>> = [];

    if (activeCourseIds.length > 0) {
      const placeholders = activeCourseIds.map(() => '?').join(',');
      upcomingLiveClasses = db
        .prepare(
          `SELECT lc.*, c.slug as course_slug, c.title_en as course_title_en, c.title_hi as course_title_hi
           FROM live_classes lc
           INNER JOIN courses c ON c.id = lc.course_id
           WHERE lc.course_id IN (${placeholders}) AND lc.status != 'cancelled'
           ORDER BY lc.scheduled_date ASC, lc.start_time ASC`
        )
        .all(...activeCourseIds) as Array<Record<string, unknown>>;

      const rawAssignments = db
        .prepare(
          `SELECT a.*, c.slug as course_slug, c.title_en as course_title_en, c.title_hi as course_title_hi,
                  s.id as submission_id, s.submission_text, s.file_name as submission_file_name,
                  s.status as submission_status, s.submitted_at,
                  f.marks_awarded, f.grade_label, f.feedback_text, f.reviewed_at
           FROM assignments a
           INNER JOIN courses c ON c.id = a.course_id
           LEFT JOIN assignment_submissions s ON s.id = (
             SELECT id FROM assignment_submissions
             WHERE assignment_id = a.id AND user_id = ?
             ORDER BY submitted_at DESC, id DESC LIMIT 1
           )
           LEFT JOIN assignment_feedback f ON f.submission_id = s.id
           WHERE a.course_id IN (${placeholders}) AND a.status = 'published'
           ORDER BY a.due_at ASC, a.id DESC`
        )
        .all(userId, ...activeCourseIds) as Array<Record<string, unknown>>;

      assignments = rawAssignments.map((a) => ({
        ...a,
        computed_status: computeAssignmentStatus({
          dueAtIso: a.due_at ? String(a.due_at) : null,
          submissionStatus: a.submission_status ? String(a.submission_status) : null,
        }),
      }));

      studyMaterials = db
        .prepare(
          `SELECT sm.id, sm.course_id, sm.subject_name, sm.chapter_name, sm.title_en, sm.title_hi,
                  sm.description_en, sm.description_hi, sm.access_type, sm.file_name, sm.file_size_bytes,
                  sm.download_count, c.title_en as course_title_en, c.title_hi as course_title_hi
           FROM study_materials sm
           LEFT JOIN courses c ON c.id = sm.course_id
           WHERE sm.is_active = 1 AND (sm.access_type = 'free' OR sm.course_id IN (${placeholders}))
           ORDER BY sm.created_at DESC`
        )
        .all(...activeCourseIds) as Array<Record<string, unknown>>;
    } else {
      studyMaterials = db
        .prepare(
          `SELECT sm.id, sm.course_id, sm.subject_name, sm.chapter_name, sm.title_en, sm.title_hi,
                  sm.description_en, sm.description_hi, sm.access_type, sm.file_name, sm.file_size_bytes,
                  sm.download_count, c.title_en as course_title_en, c.title_hi as course_title_hi
           FROM study_materials sm
           LEFT JOIN courses c ON c.id = sm.course_id
           WHERE sm.is_active = 1 AND sm.access_type = 'free'
           ORDER BY sm.created_at DESC`
        )
        .all() as Array<Record<string, unknown>>;
    }

    const certificates = db
      .prepare(
        `SELECT cert.*, c.slug as course_slug, c.title_hi as course_title_hi
         FROM certificates cert
         INNER JOIN courses c ON c.id = cert.course_id
         WHERE cert.user_id = ? AND cert.revoked_at IS NULL
         ORDER BY cert.issued_at DESC`
      )
      .all(userId);

    const totalStudySeconds = enrolledCourses.reduce((acc, e) => acc + Number(e.total_study_seconds || 0), 0);
    const totalLessonsCompleted = enrolledCourses.reduce((acc, e) => acc + Number(e.completed_lessons || 0), 0);
    const completedCourses = enrolledCourses.filter(
      (e) => Number(e.completion_percent || 0) >= 100 || e.status === 'completed'
    );

    const bookmarks = db
      .prepare(
        `SELECT sb.id, sb.item_type, sb.item_id, sb.created_at,
                CASE
                  WHEN sb.item_type = 'course' THEN c.title_en
                  WHEN sb.item_type = 'test_series' THEN ts.title_en
                  ELSE ''
                END as title_en,
                CASE
                  WHEN sb.item_type = 'course' THEN c.title_hi
                  WHEN sb.item_type = 'test_series' THEN ts.title_hi
                  ELSE ''
                END as title_hi,
                CASE
                  WHEN sb.item_type = 'course' THEN c.slug
                  WHEN sb.item_type = 'test_series' THEN ts.slug
                  ELSE ''
                END as slug,
                CASE
                  WHEN sb.item_type = 'course' THEN c.thumbnail_url
                  WHEN sb.item_type = 'test_series' THEN ts.thumbnail_url
                  ELSE ''
                END as thumbnail_url
         FROM student_bookmarks sb
         LEFT JOIN courses c ON sb.item_type = 'course' AND c.id = sb.item_id
         LEFT JOIN test_series ts ON sb.item_type = 'test_series' AND ts.id = sb.item_id
         WHERE sb.user_id = ?
         ORDER BY sb.created_at DESC`
      )
      .all(userId)
      .map((row) => ({
        ...(row as Record<string, unknown>),
        entity_type: (row as Record<string, unknown>).item_type,
        entity_id: (row as Record<string, unknown>).item_id,
      }));

    let announcements: Array<Record<string, unknown>> = [];
    let incompleteChapters: Array<Record<string, unknown>> = [];
    if (activeCourseIds.length > 0) {
      const ph = activeCourseIds.map(() => '?').join(',');
      announcements = db
        .prepare(
          `SELECT a.*, c.title_en as course_title_en, c.title_hi as course_title_hi, c.slug as course_slug
           FROM course_announcements a
           INNER JOIN courses c ON c.id = a.course_id
           WHERE a.course_id IN (${ph})
           ORDER BY a.is_pinned DESC, a.created_at DESC LIMIT 12`
        )
        .all(...activeCourseIds) as Array<Record<string, unknown>>;

      incompleteChapters = db
        .prepare(
          `SELECT ch.id as chapter_id, ch.title_en, ch.title_hi, c.id as course_id, c.slug as course_slug,
                  c.title_en as course_title_en,
                  COUNT(l.id) as total_lessons,
                  SUM(CASE WHEN lp.status = 'completed' THEN 1 ELSE 0 END) as completed_lessons
           FROM course_chapters ch
           INNER JOIN course_modules m ON m.id = ch.module_id
           INNER JOIN course_subjects s ON s.id = m.subject_id
           INNER JOIN courses c ON c.id = s.course_id
           INNER JOIN lessons l ON l.chapter_id = ch.id AND l.status = 'published'
           LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ?
           WHERE c.id IN (${ph})
           GROUP BY ch.id
           HAVING completed_lessons < total_lessons
           ORDER BY c.id ASC, ch.sort_order ASC LIMIT 6`
        )
        .all(userId, ...activeCourseIds) as Array<Record<string, unknown>>;
    }

    return res.json({
      enrolledCourses,
      continueLearning: enrolledCourses.filter((e) => e.status === 'active' && Number(e.completion_percent || 0) < 100),
      recentLessons,
      upcomingLiveClasses,
      assignments,
      studyMaterials,
      completedCourses,
      certificates,
      bookmarks,
      announcements,
      incompleteChapters,
      learningStats: {
        activeEnrollments: activeCourseIds.length,
        totalLessonsCompleted,
        completedCoursesCount: completedCourses.length,
        certificatesCount: certificates.length,
        totalStudyMinutes: Math.round(totalStudySeconds / 60),
      },
    });
  });

  // Load full lesson detail with strict server-side access enforcement
  router.get('/student/lessons/:lessonId', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const lessonId = Number(req.params.lessonId);

    const lesson = db
      .prepare(
        `SELECT l.*, c.slug as course_slug, c.title_en as course_title_en, c.title_hi as course_title_hi,
                c.course_type, ch.title_en as chapter_title_en, ch.title_hi as chapter_title_hi,
                m.title_en as module_title_en, m.title_hi as module_title_hi,
                s.title_en as subject_title_en, s.title_hi as subject_title_hi
         FROM lessons l
         INNER JOIN courses c ON c.id = l.course_id
         INNER JOIN course_chapters ch ON ch.id = l.chapter_id
         INNER JOIN course_modules m ON m.id = ch.module_id
         INNER JOIN course_subjects s ON s.id = m.subject_id
         WHERE l.id = ?`
      )
      .get(lessonId) as Record<string, unknown> | undefined;

    if (!lesson) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }
    const courseId = Number(lesson.course_id);
    const isStaff = canManageSpecificCourse(user, courseId);

    const enrollment = user
      ? (db
          .prepare('SELECT * FROM course_enrollments WHERE user_id = ? AND course_id = ?')
          .get(user.id, courseId) as { status: string; starts_at?: string | null; expires_at?: string | null } | undefined) || null
      : null;

    const access = canAccessLesson({
      lessonIsPreview: Number(lesson.is_preview),
      lessonIsFree: Number(lesson.is_free),
      enrollment,
      isPrivilegedStaff: isStaff,
      dripReleaseAtIso: lesson.drip_release_at ? String(lesson.drip_release_at) : null,
    });

    if (!access.allowed) {
      return res.status(403).json({
        error:
          access.reason === 'drip_locked'
            ? `This lesson unlocks on ${access.unlockAt}.`
            : 'Enrollment required to access this lesson.',
        code: access.reason === 'drip_locked' ? 'DRIP_LOCKED' : 'ENROLLMENT_REQUIRED',
        unlockAt: access.unlockAt || null,
        course_slug: lesson.course_slug,
      });
    }

    const video = db.prepare('SELECT * FROM lesson_videos WHERE lesson_id = ?').get(lessonId) || null;
    const attachments = db
      .prepare(
        `SELECT la.id, la.title_en, la.title_hi, la.material_id, la.external_url,
                sm.file_name, sm.file_size_bytes, sm.access_type
         FROM lesson_attachments la
         LEFT JOIN study_materials sm ON sm.id = la.material_id
         WHERE la.lesson_id = ?
         ORDER BY la.sort_order ASC, la.id ASC`
      )
      .all(lessonId);

    let practiceTest: Record<string, unknown> | null = null;
    if (lesson.practice_test_id) {
      practiceTest =
        (db
          .prepare(
            `SELECT t.id, t.slug, t.title_en, t.title_hi, t.duration_seconds, t.total_marks,
                    t.passing_marks, t.negative_marking, t.is_free,
                    (SELECT COUNT(*) FROM test_questions tq WHERE tq.test_id = t.id) as question_count
             FROM tests t WHERE t.id = ?`
          )
          .get(Number(lesson.practice_test_id)) as Record<string, unknown> | undefined) || null;
    }

    const rawAssignment = db
      .prepare('SELECT * FROM assignments WHERE lesson_id = ? AND status = \'published\' ORDER BY id DESC LIMIT 1')
      .get(lessonId) as Record<string, unknown> | undefined;

    let assignment: Record<string, unknown> | null = null;
    if (rawAssignment) {
      const mySubmissions = user
        ? (db
            .prepare(
              `SELECT s.*, f.marks_awarded, f.grade_label, f.feedback_text, f.reviewed_at
               FROM assignment_submissions s
               LEFT JOIN assignment_feedback f ON f.submission_id = s.id
               WHERE s.assignment_id = ? AND s.user_id = ?
               ORDER BY s.submitted_at DESC, s.id DESC`
            )
            .all(Number(rawAssignment.id), user.id) as Array<Record<string, unknown>>)
        : [];
      const latest = mySubmissions[0];
      assignment = {
        ...rawAssignment,
        computed_status: computeAssignmentStatus({
          dueAtIso: rawAssignment.due_at ? String(rawAssignment.due_at) : null,
          submissionStatus: latest ? String(latest.status) : null,
        }),
        submissions: mySubmissions,
      };
    }

    const progress = user
      ? (db
          .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
          .get(user.id, lessonId) as Record<string, unknown> | undefined) || null
      : null;

    const questions = db
      .prepare(
        `SELECT q.*, u.name as student_name, au.name as answered_by_name
         FROM course_questions q
         INNER JOIN users u ON u.id = q.user_id
         LEFT JOIN users au ON au.id = q.answered_by
         WHERE q.course_id = ? AND (q.lesson_id = ? OR q.lesson_id IS NULL)
         ORDER BY q.created_at DESC LIMIT 20`
      )
      .all(courseId, lessonId);

    // Touch last_accessed_at for signed-in enrolled student without inflating watch seconds
    if (user && isEnrollmentAccessible(enrollment)) {
      db.prepare(
        `INSERT INTO lesson_progress (user_id, course_id, lesson_id, status, started_at, last_accessed_at)
         VALUES (?, ?, ?, 'in_progress', datetime('now'), datetime('now'))
         ON CONFLICT(user_id, lesson_id) DO UPDATE SET
           status = CASE WHEN lesson_progress.status = 'not_started' THEN 'in_progress' ELSE lesson_progress.status END,
           started_at = COALESCE(lesson_progress.started_at, datetime('now')),
           last_accessed_at = datetime('now')`
      ).run(user.id, courseId, lessonId);
    }

    return res.json({
      lesson,
      video,
      attachments,
      practiceTest,
      assignment,
      progress,
      questions,
      accessReason: access.reason,
    });
  });

  // Progress heartbeat & completion endpoint (anti-inflation protected)
  router.post('/student/lessons/:lessonId/progress', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const lessonId = Number(req.params.lessonId);
    const lesson = db
      .prepare('SELECT id, course_id, duration_seconds, is_preview, is_free, completion_rule, practice_test_id FROM lessons WHERE id = ?')
      .get(lessonId) as
      | { id: number; course_id: number; duration_seconds: number; is_preview: number; is_free: number; completion_rule: string; practice_test_id: number | null }
      | undefined;

    if (!lesson) {
      return res.status(404).json({ error: 'Lesson not found.' });
    }

    const enrollment = db
      .prepare('SELECT * FROM course_enrollments WHERE user_id = ? AND course_id = ?')
      .get(userId, lesson.course_id) as
      | { status: string; starts_at?: string | null; expires_at?: string | null }
      | undefined;

    const isStaff = canManageSpecificCourse(req.user, lesson.course_id);
    if (!isEnrollmentAccessible(enrollment) && !isStaff) {
      return res.status(403).json({ error: 'Active enrollment is required to record learning progress.' });
    }

    const existing = db
      .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
      .get(userId, lessonId) as
      | {
          status: string;
          watch_position_seconds: number;
          watched_seconds: number;
          max_position_seconds: number;
          completion_percent: number;
          last_accessed_at: string | null;
          completed_at: string | null;
        }
      | undefined;

    const reportedDeltaRaw = Number(req.body?.delta_seconds ?? 0);
    const reportedDelta = Number.isFinite(reportedDeltaRaw) ? reportedDeltaRaw : 0;
    const dur = Math.max(60, Number(lesson.duration_seconds || 600));
    const requestedPosition = Number(req.body?.watch_position_seconds ?? existing?.watch_position_seconds ?? 0);
    const positionSec = Number.isFinite(requestedPosition)
      ? Math.min(dur, Math.max(0, Math.floor(requestedPosition)))
      : Number(existing?.watch_position_seconds || 0);
    const markCompleted = req.body?.mark_completed === true || req.body?.mark_completed === 1 || req.body?.mark_completed === 'true';

    const safeDelta = clampWatchDeltaSeconds({
      reportedDeltaSec: reportedDelta,
      lastHeartbeatAtIso: existing?.last_accessed_at || null,
    });

    const newWatched = Number(existing?.watched_seconds || 0) + safeDelta;
    const newMaxPos = Math.max(Number(existing?.max_position_seconds || 0), positionSec);
    const assignmentSubmitted = lesson.completion_rule === 'submit_assignment'
      ? Boolean(db.prepare(
          `SELECT 1 as ok FROM assignment_submissions s
           INNER JOIN assignments a ON a.id = s.assignment_id
           WHERE a.lesson_id = ? AND a.course_id = ? AND s.user_id = ? LIMIT 1`
        ).get(lessonId, lesson.course_id, userId))
      : false;
    const testPassed = lesson.completion_rule === 'pass_test' && lesson.practice_test_id
      ? Boolean(db.prepare(
          'SELECT 1 as ok FROM test_results WHERE test_id = ? AND user_id = ? AND passed = 1 LIMIT 1'
        ).get(lesson.practice_test_id, userId))
      : false;
    const completion = evaluateLessonCompletion({
      completionRule: lesson.completion_rule,
      durationSeconds: dur,
      watchedSeconds: newWatched,
      maxPositionSeconds: newMaxPos,
      markCompleted,
      assignmentSubmitted,
      testPassed,
      previouslyCompleted: existing?.status === 'completed',
      previousCompletionPercent: Number(existing?.completion_percent || 0),
    });
    const computedPct = completion.completionPercent;
    const nextStatus = completion.completed ? 'completed' : 'in_progress';
    const completedAt =
      nextStatus === 'completed' ? existing?.completed_at || new Date().toISOString() : null;

    db.prepare(
      `INSERT INTO lesson_progress (
        user_id, course_id, lesson_id, status, watch_position_seconds, watched_seconds,
        max_position_seconds, completion_percent, started_at, last_accessed_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), ?)
      ON CONFLICT(user_id, lesson_id) DO UPDATE SET
        status = excluded.status,
        watch_position_seconds = excluded.watch_position_seconds,
        watched_seconds = excluded.watched_seconds,
        max_position_seconds = excluded.max_position_seconds,
        completion_percent = excluded.completion_percent,
        started_at = COALESCE(lesson_progress.started_at, datetime('now')),
        last_accessed_at = datetime('now'),
        completed_at = COALESCE(lesson_progress.completed_at, excluded.completed_at)`
    ).run(
      userId,
      lesson.course_id,
      lessonId,
      nextStatus,
      positionSec,
      newWatched,
      newMaxPos,
      computedPct,
      completedAt
    );

    const courseProgress = recomputeCourseProgress(userId, lesson.course_id, lessonId);
    const updatedLesson = db
      .prepare('SELECT * FROM lesson_progress WHERE user_id = ? AND lesson_id = ?')
      .get(userId, lessonId);

    return res.json({
      lessonProgress: updatedLesson,
      courseProgress,
      clampedDeltaSeconds: safeDelta,
    });
  });

  // =========================================================================
  // 3. CERTIFICATES: SERVER-VERIFIED ISSUANCE & PDF DOWNLOAD
  // =========================================================================

  router.post('/student/courses/:courseId/certificate', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const courseId = Number(req.params.courseId);

    const course = db
      .prepare('SELECT * FROM courses WHERE id = ?')
      .get(courseId) as Record<string, unknown> | undefined;
    if (!course) return res.status(404).json({ error: 'Course not found.' });

    const existingCert = db
      .prepare('SELECT * FROM certificates WHERE user_id = ? AND course_id = ?')
      .get(userId, courseId) as Record<string, unknown> | undefined;
    if (existingCert) {
      if (existingCert.revoked_at) {
        return res.status(403).json({ error: 'This certificate has been revoked by administration.' });
      }
      return res.json({ certificate: existingCert, alreadyIssued: true });
    }

    const enrollment = db
      .prepare('SELECT * FROM course_enrollments WHERE user_id = ? AND course_id = ?')
      .get(userId, courseId) as
      | { status: string; starts_at?: string | null; expires_at?: string | null }
      | undefined;

    const cp = recomputeCourseProgress(userId, courseId);
    const eligibility = checkCertificateEligibility({
      enrollment,
      completionPercent: cp.completionPercent,
      isCourseCompleted: cp.isCourseCompleted,
      courseCertificateEnabled: Number(course.certificate_enabled) === 1,
      minCompletionPercent: Number(course.min_completion_percent || 100),
    });

    if (!eligibility.eligible) {
      return res.status(403).json({ error: eligibility.reason || 'Not eligible for certificate yet.' });
    }

    const defaultTemplate = db
      .prepare('SELECT id FROM certificate_templates ORDER BY is_default DESC, id ASC LIMIT 1')
      .get() as { id: number } | undefined;

    const certNumber = generateCertificateNumber(String(course.course_code || 'TDLMS'), userId);
    const ins = db
      .prepare(
        `INSERT INTO certificates (
          certificate_number, user_id, course_id, template_id,
          student_name_snapshot, course_title_snapshot, completion_percent
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        certNumber,
        userId,
        courseId,
        defaultTemplate?.id ?? null,
        req.user!.name,
        String(course.title_en),
        cp.completionPercent
      );

    pushNotification(
      userId,
      `Certificate Issued: ${certNumber}`,
      `प्रमाणपत्र जारी: ${certNumber}`,
      `Your verified completion certificate for ${course.title_en} is ready for PDF download.`,
      `${course.title_hi} के लिए आपका सत्यापित पूर्णता प्रमाणपत्र पीडीएफ डाउनलोड के लिए तैयार है।`
    );

    logAudit(db, {
      actorUserId: userId,
      actorEmail: req.user!.email,
      action: 'lms.certificate.issued',
      entityType: 'certificate',
      entityId: certNumber,
      details: `Course #${courseId} (${cp.completionPercent}%)`,
      ipAddress: getClientIp(req),
    });

    const created = db.prepare('SELECT * FROM certificates WHERE id = ?').get(Number(ins.lastInsertRowid));
    return res.status(201).json({ certificate: created, alreadyIssued: false });
  });

  router.get('/student/certificates/:code/pdf', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const code = String(req.params.code || '').trim().toUpperCase();
    const cert = db
      .prepare(
        `SELECT cert.*, t.header_text, t.subtitle_text, t.signature_name, t.signature_title
         FROM certificates cert
         LEFT JOIN certificate_templates t ON t.id = cert.template_id
         WHERE UPPER(cert.certificate_number) = ?`
      )
      .get(code) as Record<string, unknown> | undefined;

    if (!cert) return res.status(404).json({ error: 'Certificate not found.' });
    if (Number(cert.user_id) !== req.user!.id && !isGlobalLmsAdmin(req.user)) {
      return res.status(403).json({ error: 'Access denied to this certificate PDF.' });
    }
    if (cert.revoked_at) {
      return res.status(403).json({ error: 'This certificate has been revoked.' });
    }

    const base = (process.env.APP_URL || 'https://taiyaridesk.in').replace(/\/+$/, '');
    const pdfBuf = generateCertificatePdf({
      certificateNumber: String(cert.certificate_number),
      studentName: String(cert.student_name_snapshot),
      courseTitle: String(cert.course_title_snapshot),
      issuedDate: String(cert.issued_at).slice(0, 10),
      verifyUrl: `${base}/verify-certificate?code=${cert.certificate_number}`,
      headerText: cert.header_text ? String(cert.header_text) : undefined,
      subtitleText: cert.subtitle_text ? String(cert.subtitle_text) : undefined,
      signatureName: cert.signature_name ? String(cert.signature_name) : undefined,
      signatureTitle: cert.signature_title ? String(cert.signature_title) : undefined,
    });

    return sendSafePdfBuffer(res, pdfBuf, `${cert.certificate_number}.pdf`, req.query.inline === '1');
  });

  // =========================================================================
  // 4. PROTECTED STUDY MATERIALS VAULT (OUTSIDE PUBLIC WEB ROOT)
  // =========================================================================

  router.get('/materials/:materialId/download', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const materialId = Number(req.params.materialId);

    const material = db
      .prepare('SELECT * FROM study_materials WHERE id = ? AND is_active = 1')
      .get(materialId) as Record<string, unknown> | undefined;

    if (!material) {
      return res.status(404).json({ error: 'Study material not found.' });
    }

    const isFree = String(material.access_type) === 'free';
    const courseId = material.course_id ? Number(material.course_id) : null;
    // Sample preview access: allow preview download ONLY when explicitly requested (?preview=1)
    // AND the PDF is attached to a free-preview lesson (non-preview enrolled PDFs remain strictly locked).
    const isPreviewSampleAllowed =
      req.query.preview === '1' &&
      String(material.access_type) === 'enrolled' &&
      Boolean(
        db
          .prepare(
            `SELECT 1 as ok
             FROM lesson_attachments la
             INNER JOIN lessons l ON l.id = la.lesson_id
             WHERE la.material_id = ? AND l.status = 'published'
               AND (l.is_preview = 1 OR l.is_free = 1)
               AND (l.drip_release_at IS NULL OR l.drip_release_at <= datetime('now'))
             LIMIT 1`
          )
          .get(materialId)
      );
    let paidEntitlementIdToIncrement: number | undefined;

    if (!isFree && !isPreviewSampleAllowed) {
      if (!user) {
        return res.status(401).json({ error: 'Please sign in to access protected study materials.' });
      }
      const staffAllowed = courseId ? canManageSpecificCourse(user, courseId) : isGlobalLmsAdmin(user);
      if (!staffAllowed) {
        if (courseId) {
          const enrollment = db
            .prepare('SELECT * FROM course_enrollments WHERE user_id = ? AND course_id = ?')
            .get(user.id, courseId) as
            | { status: string; starts_at?: string | null; expires_at?: string | null }
            | undefined;
          if (!isEnrollmentAccessible(enrollment)) {
            const paidCheck = checkPaidMaterialEntitlement(user.id, materialId);
            if (!paidCheck.allowed) {
              return res.status(403).json({
                error: 'Active enrollment in this course or an eligible Exam Pass is required to download this PDF.',
              });
            }
            paidEntitlementIdToIncrement = paidCheck.entitlementId;
          }
        } else {
          const paidCheck = checkPaidMaterialEntitlement(user.id, materialId);
          if (!paidCheck.allowed) {
            return res.status(403).json({
              error: paidCheck.reason || 'Purchase this protected PDF or an Exam Pass to download.',
            });
          }
          paidEntitlementIdToIncrement = paidCheck.entitlementId;
        }
      }
    }

    const safeFilePath = resolveSafeVaultPath(PRIVATE_VAULT_ROOT, String(material.stored_key || ''));
    if (!safeFilePath || !fs.existsSync(safeFilePath)) {
      return res.status(404).json({ error: 'Protected study material file is temporarily unavailable.' });
    }

    if (paidEntitlementIdToIncrement) {
      incrementMaterialEntitlementDownload(paidEntitlementIdToIncrement);
    }
    db.prepare('UPDATE study_materials SET download_count = download_count + 1 WHERE id = ?').run(materialId);
    db.prepare(
      `INSERT INTO material_download_logs (material_id, user_id, ip_address, user_agent)
       VALUES (?, ?, ?, ?)`
    ).run(materialId, user?.id ?? null, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 180));

    const fileBuf = fs.readFileSync(safeFilePath);
    return sendSafePdfBuffer(res, fileBuf, String(material.file_name || 'study-material.pdf'), req.query.inline === '1');
  });

  // =========================================================================
  // 5. STUDENT ASSIGNMENT SUBMISSION & PRIVATE SUBMISSION FILE DOWNLOAD
  // =========================================================================

  router.post('/student/assignments/:assignmentId/submit', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const assignmentId = Number(req.params.assignmentId);

    const assignment = db
      .prepare("SELECT * FROM assignments WHERE id = ? AND status = 'published'")
      .get(assignmentId) as Record<string, unknown> | undefined;
    if (!assignment) return res.status(404).json({ error: 'Assignment not found.' });

    const courseId = Number(assignment.course_id);
    const enrollment = db
      .prepare('SELECT * FROM course_enrollments WHERE user_id = ? AND course_id = ?')
      .get(userId, courseId) as
      | { status: string; starts_at?: string | null; expires_at?: string | null }
      | undefined;

    if (!isEnrollmentAccessible(enrollment) && !canManageSpecificCourse(req.user, courseId)) {
      return res.status(403).json({ error: 'Active enrollment is required to submit this assignment.' });
    }

    const submissionText = String(req.body?.submission_text || '').trim();
    const rawFileBase64 = String(req.body?.file_base64 || '').trim();
    const rawFileName = String(req.body?.file_name || '').trim();
    const rawMime = String(req.body?.mime_type || 'application/pdf').trim();

    if (!submissionText && !rawFileBase64) {
      return res.status(400).json({ error: 'Please write your solution steps or attach a submission file.' });
    }

    let storedKey = '';
    let finalFileName = '';
    let finalMime = '';
    let finalSize = 0;

    if (rawFileBase64) {
      const decoded = decodeBase64Upload(rawFileBase64, 5 * 1024 * 1024);
      if (!decoded.ok) {
        const tooLarge = decoded.error.includes('exceeds');
        return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'Submission file must be 5 MB or smaller.' : decoded.error });
      }
      const buf = decoded.buffer;
      const check = validateProtectedFileUpload({
        fileName: rawFileName || 'submission.pdf',
        mimeType: rawMime,
        buffer: buf,
        maxSizeBytes: 5 * 1024 * 1024,
        allowedExtensions: ['.pdf', '.txt', '.png', '.jpg', '.jpeg'],
      });
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      ensurePrivateVaultDirs();
      const randName = `sub-${assignmentId}-${userId}-${crypto.randomBytes(6).toString('hex')}${check.safeExtension}`;
      storedKey = `assignments/${randName}`;
      const absTarget = resolveSafeVaultPath(PRIVATE_VAULT_ROOT, storedKey);
      if (!absTarget) return res.status(400).json({ error: 'Unsafe storage key.' });
      fs.writeFileSync(absTarget, buf, { flag: 'wx', mode: 0o600 });
      finalFileName = rawFileName || randName;
      finalMime = rawMime;
      finalSize = buf.length;
    }

    const ins = db
      .prepare(
        `INSERT INTO assignment_submissions (
          assignment_id, user_id, submission_text, file_name, stored_key, mime_type, file_size_bytes, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted')`
      )
      .run(assignmentId, userId, submissionText, finalFileName, storedKey, finalMime, finalSize);

    // Assignment submission completes a lesson only when that lesson explicitly uses this rule.
    if (assignment.lesson_id) {
      const lessonId = Number(assignment.lesson_id);
      const linkedLesson = db
        .prepare("SELECT id FROM lessons WHERE id = ? AND course_id = ? AND completion_rule = 'submit_assignment'")
        .get(lessonId, courseId);
      if (linkedLesson) {
        db.prepare(
          `INSERT INTO lesson_progress (user_id, course_id, lesson_id, status, completion_percent, started_at, last_accessed_at, completed_at)
           VALUES (?, ?, ?, 'completed', 100, datetime('now'), datetime('now'), datetime('now'))
           ON CONFLICT(user_id, lesson_id) DO UPDATE SET
             status = 'completed', completion_percent = 100,
             last_accessed_at = datetime('now'),
             completed_at = COALESCE(lesson_progress.completed_at, datetime('now'))`
        ).run(userId, courseId, lessonId);
        recomputeCourseProgress(userId, courseId, lessonId);
      }
    }

    const created = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(Number(ins.lastInsertRowid));
    return res.status(201).json({ submission: created });
  });

  router.get('/assignments/submissions/:submissionId/file', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const submissionId = Number(req.params.submissionId);
    const sub = db
      .prepare(
        `SELECT s.*, a.course_id
         FROM assignment_submissions s
         INNER JOIN assignments a ON a.id = s.assignment_id
         WHERE s.id = ?`
      )
      .get(submissionId) as Record<string, unknown> | undefined;

    if (!sub || !sub.stored_key) return res.status(404).json({ error: 'Submission file not found.' });

    const isOwner = Number(sub.user_id) === req.user!.id;
    const isCourseStaff = canManageSpecificCourse(req.user, Number(sub.course_id));
    if (!isOwner && !isCourseStaff) {
      return res.status(403).json({ error: 'Access denied to this submission file.' });
    }

    const absPath = resolveSafeVaultPath(PRIVATE_VAULT_ROOT, String(sub.stored_key));
    if (!absPath || !fs.existsSync(absPath)) {
      return res.status(404).json({ error: 'Submission file is unavailable.' });
    }

    const safeName = String(sub.file_name || 'submission').replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', String(sub.mime_type || 'application/octet-stream'));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    return res.send(fs.readFileSync(absPath));
  });

  // =========================================================================
  // 6. SCOPED INSTRUCTOR & FACULTY PORTAL (STRICT COURSE ISOLATION)
  // =========================================================================

  router.get(
    '/instructor/workspace',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const user = req.user!;
      const globalAdmin = isGlobalLmsAdmin(user);

      // Strictly scope plain instructors ONLY to their assigned courses
      const assignedCourses = globalAdmin
        ? (db
            .prepare(
              `SELECT c.*, cc.name_en as category_name_en,
                      (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.status IN ('active', 'completed')) as enrolled_count,
                      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) as lesson_count
               FROM courses c
               INNER JOIN course_categories cc ON cc.id = c.category_id
               ORDER BY c.id ASC`
            )
            .all() as Array<Record<string, unknown>>)
        : (db
            .prepare(
              `SELECT DISTINCT c.*, cc.name_en as category_name_en,
                      (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.status IN ('active', 'completed')) as enrolled_count,
                      (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) as lesson_count
               FROM courses c
               INNER JOIN course_categories cc ON cc.id = c.category_id
               LEFT JOIN instructor_course_assignments ica ON ica.course_id = c.id
               WHERE ica.user_id = ? OR c.instructor_user_id = ?
               ORDER BY c.id ASC`
            )
            .all(user.id, user.id) as Array<Record<string, unknown>>);

      const courseIds = assignedCourses.map((c) => Number(c.id));
      if (courseIds.length === 0) {
        return res.json({
          isGlobalAdmin: globalAdmin,
          assignedCourses: [],
          curriculumByCourse: {},
          submissions: [],
          studentProgress: [],
          liveClasses: [],
          materials: [],
          assignments: [],
          phase2Tests: [],
        });
      }

      const ph = courseIds.map(() => '?').join(',');
      const curriculumByCourse: Record<number, unknown> = {};
      for (const cid of courseIds) {
        curriculumByCourse[cid] = buildCurriculumTree(cid, user, null);
      }

      const submissions = db
        .prepare(
          `SELECT s.*, a.title_en as assignment_title_en, a.max_marks, a.course_id,
                  c.title_en as course_title_en, u.name as student_name,
                  f.marks_awarded, f.grade_label, f.feedback_text, f.reviewed_at
           FROM assignment_submissions s
           INNER JOIN assignments a ON a.id = s.assignment_id
           INNER JOIN courses c ON c.id = a.course_id
           INNER JOIN users u ON u.id = s.user_id
           LEFT JOIN assignment_feedback f ON f.submission_id = s.id
           WHERE a.course_id IN (${ph})
           ORDER BY CASE WHEN s.status = 'submitted' THEN 0 ELSE 1 END, s.submitted_at DESC`
        )
        .all(...courseIds);

      const studentProgress = db
        .prepare(
          `SELECT ce.course_id, c.title_en as course_title_en, u.name as student_name,
                  ce.status as enrollment_status,
                  COALESCE(cp.completed_lessons, 0) as completed_lessons,
                  COALESCE(cp.total_lessons, 0) as total_lessons,
                  COALESCE(cp.completion_percent, 0) as completion_percent,
                  COALESCE(cp.total_study_seconds, 0) as total_study_seconds,
                  cp.last_accessed_at
           FROM course_enrollments ce
           INNER JOIN courses c ON c.id = ce.course_id
           INNER JOIN users u ON u.id = ce.user_id
           LEFT JOIN course_progress cp ON cp.user_id = ce.user_id AND cp.course_id = ce.course_id
           WHERE ce.course_id IN (${ph})
           ORDER BY COALESCE(cp.last_accessed_at, ce.enrolled_at) DESC
           LIMIT 100`
        )
        .all(...courseIds);

      const liveClasses = db
        .prepare(
          `SELECT lc.*, c.title_en as course_title_en
           FROM live_classes lc
           INNER JOIN courses c ON c.id = lc.course_id
           WHERE lc.course_id IN (${ph})
           ORDER BY lc.scheduled_date ASC, lc.start_time ASC`
        )
        .all(...courseIds);

      const materials = db
        .prepare(
          `SELECT sm.*, c.title_en as course_title_en
           FROM study_materials sm
           INNER JOIN courses c ON c.id = sm.course_id
           WHERE sm.course_id IN (${ph})
           ORDER BY sm.created_at DESC`
        )
        .all(...courseIds);

      const assignments = db
        .prepare(
          `SELECT a.*, c.title_en as course_title_en,
                  (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) as submission_count
           FROM assignments a
           INNER JOIN courses c ON c.id = a.course_id
           WHERE a.course_id IN (${ph})
           ORDER BY a.created_at DESC`
        )
        .all(...courseIds);

      const phase2Tests = db
        .prepare('SELECT id, slug, title_en, title_hi FROM tests WHERE is_published = 1 ORDER BY id ASC')
        .all();

      const questions = db
        .prepare(
          `SELECT q.*, u.name as student_name, c.title_en as course_title_en, l.title_en as lesson_title_en
           FROM course_questions q
           INNER JOIN users u ON u.id = q.user_id
           INNER JOIN courses c ON c.id = q.course_id
           LEFT JOIN lessons l ON l.id = q.lesson_id
           WHERE q.course_id IN (${ph})
           ORDER BY CASE WHEN q.status = 'open' THEN 0 ELSE 1 END, q.created_at DESC LIMIT 80`
        )
        .all(...courseIds);

      const announcements = db
        .prepare(
          `SELECT a.*, c.title_en as course_title_en
           FROM course_announcements a
           INNER JOIN courses c ON c.id = a.course_id
           WHERE a.course_id IN (${ph})
           ORDER BY a.is_pinned DESC, a.created_at DESC LIMIT 50`
        )
        .all(...courseIds);

      return res.json({
        isGlobalAdmin: globalAdmin,
        assignedCourses,
        curriculumByCourse,
        submissions,
        studentProgress,
        liveClasses,
        materials,
        assignments,
        phase2Tests,
        questions,
        announcements,
      });
    }
  );

  // Instructor Grading Endpoint (strictly checks instructor-course assignment)
  router.post(
    '/instructor/submissions/:submissionId/grade',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const submissionId = Number(req.params.submissionId);
      const sub = db
        .prepare(
          `SELECT s.*, a.course_id, a.title_en as assignment_title_en, a.title_hi as assignment_title_hi, a.max_marks
           FROM assignment_submissions s
           INNER JOIN assignments a ON a.id = s.assignment_id
           WHERE s.id = ?`
        )
        .get(submissionId) as Record<string, unknown> | undefined;

      if (!sub) return res.status(404).json({ error: 'Assignment submission not found.' });

      const courseId = Number(sub.course_id);
      if (!canManageSpecificCourse(req.user, courseId)) {
        return res.status(403).json({
          error: 'Access denied. You are not assigned as an instructor for this course.',
        });
      }

      const maxMarks = Number(sub.max_marks || 20);
      const marksAwarded = Number(req.body?.marks_awarded);
      if (!Number.isFinite(marksAwarded) || marksAwarded < 0 || marksAwarded > maxMarks) {
        return res.status(400).json({ error: `Marks must be between 0 and ${maxMarks}.` });
      }
      const gradeLabel = String(req.body?.grade_label || '').trim().slice(0, 24);
      const feedbackText = String(req.body?.feedback_text || '').trim();

      db.prepare(
        `INSERT INTO assignment_feedback (submission_id, instructor_user_id, marks_awarded, grade_label, feedback_text, reviewed_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(submission_id) DO UPDATE SET
           instructor_user_id = excluded.instructor_user_id,
           marks_awarded = excluded.marks_awarded,
           grade_label = excluded.grade_label,
           feedback_text = excluded.feedback_text,
           reviewed_at = datetime('now')`
      ).run(submissionId, req.user!.id, marksAwarded, gradeLabel, feedbackText);

      db.prepare("UPDATE assignment_submissions SET status = 'reviewed', updated_at = datetime('now') WHERE id = ?").run(
        submissionId
      );

      pushNotification(
        Number(sub.user_id),
        `Assignment Graded: ${sub.assignment_title_en}`,
        `असाइनमेंट मूल्यांकन पूर्ण: ${sub.assignment_title_hi || sub.assignment_title_en}`,
        `Score: ${marksAwarded}/${maxMarks}${gradeLabel ? ` (${gradeLabel})` : ''}. ${feedbackText.slice(0, 120)}`,
        `प्राप्तांक: ${marksAwarded}/${maxMarks}${gradeLabel ? ` (${gradeLabel})` : ''}। ${feedbackText.slice(0, 120)}`
      );

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'lms.assignment.graded',
        entityType: 'assignment_submission',
        entityId: submissionId,
        details: `Marks ${marksAwarded}/${maxMarks} (${gradeLabel})`,
        ipAddress: getClientIp(req),
      });

      return res.json({ ok: true, marks_awarded: marksAwarded, grade_label: gradeLabel, feedback_text: feedbackText });
    }
  );

  // =========================================================================
  // 7. SHARED COURSE CONTENT MANAGEMENT (ADMIN + ASSIGNED INSTRUCTOR)
  // =========================================================================

  // Student Reviews, Bookmarks & Q&A endpoints
  router.post('/student/courses/:courseId/reviews', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const courseId = Number(req.params.courseId);
    const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId);
    if (!course) return res.status(404).json({ error: 'Course not found.' });

    const rating = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating || 5))));
    const title = String(req.body?.title || '').trim().slice(0, 140);
    const comment = String(req.body?.comment || '').trim().slice(0, 1200);

    db.prepare(
      `INSERT INTO course_reviews (course_id, user_id, rating, title, comment, is_approved)
       VALUES (?, ?, ?, ?, ?, 1)
       ON CONFLICT(course_id, user_id) DO UPDATE SET
         rating = excluded.rating, title = excluded.title, comment = excluded.comment, updated_at = datetime('now')`
    ).run(courseId, req.user!.id, rating, title, comment);

    const review = db
      .prepare('SELECT * FROM course_reviews WHERE course_id = ? AND user_id = ?')
      .get(courseId, req.user!.id);
    return res.status(201).json({ review });
  });

  router.get('/student/bookmarks', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM student_bookmarks WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id);
    return res.json({ bookmarks: rows });
  });

  router.post('/student/bookmarks', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const itemType = String(req.body?.item_type || 'course');
    const itemId = Number(req.body?.item_id);
    if (!['course', 'test_series', 'lesson'].includes(itemType) || !itemId) {
      return res.status(400).json({ error: 'Valid item_type and item_id are required.' });
    }
    db.prepare('INSERT OR IGNORE INTO student_bookmarks (user_id, item_type, item_id) VALUES (?, ?, ?)').run(
      req.user!.id,
      itemType,
      itemId
    );
    return res.status(201).json({ ok: true, bookmarked: true });
  });

  router.delete('/student/bookmarks', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const itemType = String(req.query.item_type || req.body?.item_type || 'course');
    const itemId = Number(req.query.item_id || req.body?.item_id);
    db.prepare('DELETE FROM student_bookmarks WHERE user_id = ? AND item_type = ? AND item_id = ?').run(
      req.user!.id,
      itemType,
      itemId
    );
    return res.json({ ok: true, bookmarked: false });
  });

  router.get('/courses/:courseId/questions', (req, res) => {
    const db = getDb();
    const courseId = Number(req.params.courseId);
    const questions = db
      .prepare(
        `SELECT q.*, u.name as student_name, au.name as answered_by_name, l.title_en as lesson_title_en
         FROM course_questions q
         INNER JOIN users u ON u.id = q.user_id
         LEFT JOIN users au ON au.id = q.answered_by
         LEFT JOIN lessons l ON l.id = q.lesson_id
         WHERE q.course_id = ?
         ORDER BY q.created_at DESC LIMIT 40`
      )
      .all(courseId);
    return res.json({ questions });
  });

  router.post('/courses/:courseId/questions', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const courseId = Number(req.params.courseId);
    const course = db.prepare('SELECT id FROM courses WHERE id = ?').get(courseId);
    if (!course) return res.status(404).json({ error: 'Course not found.' });
    const qText = String(req.body?.question_text || '').trim();
    if (qText.length < 6) {
      return res.status(400).json({ error: 'Please write at least 6 characters for your question.' });
    }
    const lessonId = req.body?.lesson_id ? Number(req.body.lesson_id) : null;
    const ins = db
      .prepare(
        'INSERT INTO course_questions (course_id, lesson_id, user_id, question_text, status) VALUES (?, ?, ?, ?, \'open\')'
      )
      .run(courseId, lessonId, req.user!.id, qText.slice(0, 1200));
    const question = db
      .prepare('SELECT q.*, u.name as student_name FROM course_questions q INNER JOIN users u ON u.id = q.user_id WHERE q.id = ?')
      .get(Number(ins.lastInsertRowid));
    return res.status(201).json({ question });
  });

  router.post(
    '/lms/questions/:id/reply',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const qRow = db.prepare('SELECT * FROM course_questions WHERE id = ?').get(id) as
        | { id: number; course_id: number; user_id: number }
        | undefined;
      if (!qRow) return res.status(404).json({ error: 'Question not found.' });
      if (!canManageSpecificCourse(req.user, qRow.course_id)) {
        return res.status(403).json({ error: 'Access denied for this course question.' });
      }
      const answerText = String(req.body?.answer_text || '').trim();
      if (answerText.length < 2) return res.status(400).json({ error: 'Reply cannot be empty.' });
      db.prepare(
        `UPDATE course_questions
         SET answer_text = ?, answered_by = ?, answered_at = datetime('now'), status = 'answered'
         WHERE id = ?`
      ).run(answerText.slice(0, 2000), req.user!.id, id);

      pushNotification(
        qRow.user_id,
        'Instructor replied to your course doubt',
        'शिक्षक ने आपके प्रश्न का उत्तर दिया',
        answerText.slice(0, 140),
        answerText.slice(0, 140)
      );
      return res.json({ ok: true });
    }
  );

  // Course Announcements (Admin + Assigned Instructor)
  router.post(
    '/lms/courses/:courseId/announcements',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const courseId = Number(req.params.courseId);
      if (!canManageSpecificCourse(req.user, courseId)) {
        return res.status(403).json({ error: 'Access denied for this course.' });
      }
      const titleEn = String(req.body?.title_en || '').trim();
      const bodyEn = String(req.body?.body_en || '').trim();
      if (!titleEn || !bodyEn) return res.status(400).json({ error: 'Title and announcement body are required.' });
      const ins = db
        .prepare(
          `INSERT INTO course_announcements (course_id, author_user_id, title_en, title_hi, body_en, body_hi, is_pinned)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          courseId,
          req.user!.id,
          titleEn.slice(0, 180),
          String(req.body?.title_hi || titleEn).trim().slice(0, 180),
          bodyEn.slice(0, 2000),
          String(req.body?.body_hi || bodyEn).trim().slice(0, 2000),
          req.body?.is_pinned ? 1 : 0
        );
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    }
  );

  router.delete(
    '/lms/announcements/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db.prepare('SELECT course_id FROM course_announcements WHERE id = ?').get(id) as
        | { course_id: number }
        | undefined;
      if (!row) return res.status(404).json({ error: 'Announcement not found.' });
      if (!canManageSpecificCourse(req.user, row.course_id)) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      db.prepare('DELETE FROM course_announcements WHERE id = ?').run(id);
      return res.json({ ok: true });
    }
  );

  router.post(
    '/lms/courses/:courseId/subjects',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const courseId = Number(req.params.courseId);
      if (!canManageSpecificCourse(req.user, courseId)) {
        return res.status(403).json({ error: 'Access denied for this course.' });
      }
      const titleEn = String(req.body?.title_en || '').trim();
      const titleHi = String(req.body?.title_hi || titleEn).trim();
      if (!titleEn) return res.status(400).json({ error: 'Subject title is required.' });
      const db = getDb();
      const maxOrder = (
        db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM course_subjects WHERE course_id = ?').get(courseId) as {
          m: number;
        }
      ).m;
      const canonicalId = req.body?.canonical_subject_id ? Number(req.body.canonical_subject_id) : null;
      const ins = db
        .prepare(
          'INSERT INTO course_subjects (course_id, canonical_subject_id, title_en, title_hi, description_en, description_hi, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(courseId, canonicalId, titleEn, titleHi, String(req.body?.description_en || ''), String(req.body?.description_hi || ''), maxOrder + 1);
      if (canonicalId) {
        db.prepare('INSERT OR IGNORE INTO course_subject_links (course_id, subject_id, sort_order) VALUES (?, ?, ?)').run(courseId, canonicalId, maxOrder + 1);
      }
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    }
  );

  router.put(
    '/lms/subjects/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db.prepare('SELECT * FROM course_subjects WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!row) return res.status(404).json({ error: 'Subject not found.' });
      if (!canManageSpecificCourse(req.user, Number(row.course_id))) return res.status(403).json({ error: 'Access denied.' });
      db.prepare('UPDATE course_subjects SET title_en = ?, title_hi = ?, description_en = ?, description_hi = ? WHERE id = ?').run(
        String(req.body?.title_en ?? row.title_en).trim(),
        String(req.body?.title_hi ?? row.title_hi).trim(),
        String(req.body?.description_en ?? row.description_en ?? ''),
        String(req.body?.description_hi ?? row.description_hi ?? ''),
        id
      );
      return res.json({ ok: true });
    }
  );

  router.delete(
    '/lms/subjects/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db.prepare('SELECT course_id FROM course_subjects WHERE id = ?').get(id) as { course_id: number } | undefined;
      if (!row) return res.status(404).json({ error: 'Subject not found.' });
      if (!canManageSpecificCourse(req.user, row.course_id)) return res.status(403).json({ error: 'Access denied.' });
      db.prepare('DELETE FROM course_subjects WHERE id = ?').run(id);
      return res.json({ ok: true });
    }
  );

  router.post(
    '/lms/subjects/:subjectId/modules',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const subjectId = Number(req.params.subjectId);
      const subj = db.prepare('SELECT course_id FROM course_subjects WHERE id = ?').get(subjectId) as
        | { course_id: number }
        | undefined;
      if (!subj) return res.status(404).json({ error: 'Subject not found.' });
      if (!canManageSpecificCourse(req.user, subj.course_id)) {
        return res.status(403).json({ error: 'Access denied for this course.' });
      }
      const titleEn = String(req.body?.title_en || '').trim();
      const titleHi = String(req.body?.title_hi || titleEn).trim();
      if (!titleEn) return res.status(400).json({ error: 'Module title is required.' });
      const maxOrder = (
        db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM course_modules WHERE subject_id = ?').get(subjectId) as {
          m: number;
        }
      ).m;
      const ins = db
        .prepare(
          `INSERT INTO course_modules (
             subject_id, module_number, title_en, title_hi, description_en, description_hi,
             thumbnail_url, estimated_minutes, learning_objectives_json, prerequisites_text,
             is_free_preview, status, sort_order
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          subjectId,
          Number(req.body?.module_number || maxOrder + 1),
          titleEn,
          titleHi,
          String(req.body?.description_en || ''),
          String(req.body?.description_hi || ''),
          sanitizeUrl(String(req.body?.thumbnail_url || '')),
          Math.max(5, Number(req.body?.estimated_minutes || 60)),
          JSON.stringify(parseJsonArray(req.body?.learning_objectives)),
          String(req.body?.prerequisites_text || ''),
          req.body?.is_free_preview ? 1 : 0,
          ['draft', 'published'].includes(String(req.body?.status)) ? String(req.body.status) : 'published',
          maxOrder + 1
        );
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    }
  );

  router.put(
    '/lms/modules/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db
        .prepare('SELECT m.*, s.course_id FROM course_modules m INNER JOIN course_subjects s ON s.id = m.subject_id WHERE m.id = ?')
        .get(id) as Record<string, unknown> | undefined;
      if (!row) return res.status(404).json({ error: 'Module not found.' });
      if (!canManageSpecificCourse(req.user, Number(row.course_id))) return res.status(403).json({ error: 'Access denied.' });
      db.prepare(
        `UPDATE course_modules
         SET title_en = ?, title_hi = ?, description_en = ?, description_hi = ?,
             module_number = ?, estimated_minutes = ?, is_free_preview = ?, status = ?
         WHERE id = ?`
      ).run(
        String(req.body?.title_en ?? row.title_en).trim(),
        String(req.body?.title_hi ?? row.title_hi).trim(),
        String(req.body?.description_en ?? row.description_en ?? ''),
        String(req.body?.description_hi ?? row.description_hi ?? ''),
        Number(req.body?.module_number ?? row.module_number ?? 1),
        Math.max(5, Number(req.body?.estimated_minutes ?? row.estimated_minutes ?? 60)),
        req.body?.is_free_preview !== undefined ? (req.body.is_free_preview ? 1 : 0) : Number(row.is_free_preview || 0),
        ['draft', 'published'].includes(String(req.body?.status)) ? String(req.body.status) : String(row.status || 'published'),
        id
      );
      return res.json({ ok: true });
    }
  );

  router.delete(
    '/lms/modules/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db
        .prepare('SELECT s.course_id FROM course_modules m INNER JOIN course_subjects s ON s.id = m.subject_id WHERE m.id = ?')
        .get(id) as { course_id: number } | undefined;
      if (!row) return res.status(404).json({ error: 'Module not found.' });
      if (!canManageSpecificCourse(req.user, row.course_id)) return res.status(403).json({ error: 'Access denied.' });
      db.prepare('DELETE FROM course_modules WHERE id = ?').run(id);
      return res.json({ ok: true });
    }
  );

  router.post(
    '/lms/modules/:moduleId/chapters',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const moduleId = Number(req.params.moduleId);
      const mod = db
        .prepare(
          `SELECT s.course_id FROM course_modules m
           INNER JOIN course_subjects s ON s.id = m.subject_id
           WHERE m.id = ?`
        )
        .get(moduleId) as { course_id: number } | undefined;
      if (!mod) return res.status(404).json({ error: 'Module not found.' });
      if (!canManageSpecificCourse(req.user, mod.course_id)) {
        return res.status(403).json({ error: 'Access denied for this course.' });
      }
      const titleEn = String(req.body?.title_en || '').trim();
      const titleHi = String(req.body?.title_hi || titleEn).trim();
      if (!titleEn) return res.status(400).json({ error: 'Chapter title is required.' });
      const maxOrder = (
        db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM course_chapters WHERE module_id = ?').get(moduleId) as {
          m: number;
        }
      ).m;
      const ins = db
        .prepare(
          `INSERT INTO course_chapters (
             module_id, chapter_number, title_en, title_hi, description_en, description_hi,
             thumbnail_url, estimated_minutes, learning_objectives_json, is_free_preview, status, sort_order
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          moduleId,
          Number(req.body?.chapter_number || maxOrder + 1),
          titleEn,
          titleHi,
          String(req.body?.description_en || ''),
          String(req.body?.description_hi || ''),
          sanitizeUrl(String(req.body?.thumbnail_url || '')),
          Math.max(5, Number(req.body?.estimated_minutes || 30)),
          JSON.stringify(parseJsonArray(req.body?.learning_objectives)),
          req.body?.is_free_preview ? 1 : 0,
          ['draft', 'published'].includes(String(req.body?.status)) ? String(req.body.status) : 'published',
          maxOrder + 1
        );
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    }
  );

  router.put(
    '/lms/chapters/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db
        .prepare(
          `SELECT ch.*, s.course_id FROM course_chapters ch
           INNER JOIN course_modules m ON m.id = ch.module_id
           INNER JOIN course_subjects s ON s.id = m.subject_id
           WHERE ch.id = ?`
        )
        .get(id) as Record<string, unknown> | undefined;
      if (!row) return res.status(404).json({ error: 'Chapter not found.' });
      if (!canManageSpecificCourse(req.user, Number(row.course_id))) return res.status(403).json({ error: 'Access denied.' });
      db.prepare(
        `UPDATE course_chapters
         SET title_en = ?, title_hi = ?, description_en = ?, description_hi = ?,
             chapter_number = ?, estimated_minutes = ?, is_free_preview = ?, status = ?
         WHERE id = ?`
      ).run(
        String(req.body?.title_en ?? row.title_en).trim(),
        String(req.body?.title_hi ?? row.title_hi).trim(),
        String(req.body?.description_en ?? row.description_en ?? ''),
        String(req.body?.description_hi ?? row.description_hi ?? ''),
        Number(req.body?.chapter_number ?? row.chapter_number ?? 1),
        Math.max(5, Number(req.body?.estimated_minutes ?? row.estimated_minutes ?? 30)),
        req.body?.is_free_preview !== undefined ? (req.body.is_free_preview ? 1 : 0) : Number(row.is_free_preview || 0),
        ['draft', 'published'].includes(String(req.body?.status)) ? String(req.body.status) : String(row.status || 'published'),
        id
      );
      return res.json({ ok: true });
    }
  );

  router.delete(
    '/lms/chapters/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db
        .prepare(
          `SELECT s.course_id FROM course_chapters ch
           INNER JOIN course_modules m ON m.id = ch.module_id
           INNER JOIN course_subjects s ON s.id = m.subject_id
           WHERE ch.id = ?`
        )
        .get(id) as { course_id: number } | undefined;
      if (!row) return res.status(404).json({ error: 'Chapter not found.' });
      if (!canManageSpecificCourse(req.user, row.course_id)) return res.status(403).json({ error: 'Access denied.' });
      db.prepare('DELETE FROM course_chapters WHERE id = ?').run(id);
      return res.json({ ok: true });
    }
  );

  router.post(
    '/lms/chapters/:chapterId/lessons',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const chapterId = Number(req.params.chapterId);
      const chap = db
        .prepare(
          `SELECT s.course_id FROM course_chapters ch
           INNER JOIN course_modules m ON m.id = ch.module_id
           INNER JOIN course_subjects s ON s.id = m.subject_id
           WHERE ch.id = ?`
        )
        .get(chapterId) as { course_id: number } | undefined;
      if (!chap) return res.status(404).json({ error: 'Chapter not found.' });
      if (!canManageSpecificCourse(req.user, chap.course_id)) {
        return res.status(403).json({ error: 'Access denied for this course.' });
      }

      const titleEn = String(req.body?.title_en || '').trim();
      const titleHi = String(req.body?.title_hi || titleEn).trim();
      if (!titleEn) return res.status(400).json({ error: 'Lesson title is required.' });

      const allowedTypes = ['video', 'youtube', 'pdf', 'audio', 'text', 'live', 'assignment', 'practice_test', 'external', 'downloadable', 'download'];
      const lessonType = allowedTypes.includes(String(req.body?.lesson_type)) ? String(req.body.lesson_type) : 'video';
      const slugBase = sanitizeSlug(titleEn) || 'lesson';
      const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
      const durationSeconds = Math.max(60, Number(req.body?.duration_seconds || 600));
      const isPreview = req.body?.is_preview ? 1 : 0;
      const isFree = req.body?.is_free ? 1 : 0;
      const isMandatory = req.body?.is_mandatory === false ? 0 : 1;
      const allowDownload = req.body?.allow_download ? 1 : 0;
      const completionRule = ['view_or_complete', 'watch_80', 'submit_assignment', 'pass_test'].includes(String(req.body?.completion_rule))
        ? String(req.body.completion_rule)
        : 'view_or_complete';
      const dripReleaseAt = req.body?.drip_release_at ? String(req.body.drip_release_at).trim() : null;
      const practiceTestId = req.body?.practice_test_id ? Number(req.body.practice_test_id) : null;
      const externalUrl = sanitizeUrl(String(req.body?.external_url || req.body?.video_url || ''));

      const maxOrder = (
        db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM lessons WHERE chapter_id = ?').get(chapterId) as {
          m: number;
        }
      ).m;

      const ins = db
        .prepare(
          `INSERT INTO lessons (
            chapter_id, course_id, slug, title_en, title_hi, lesson_type,
            summary_en, summary_hi, content_en, content_hi, notes_en, notes_hi,
            duration_seconds, is_preview, is_free, is_mandatory, allow_download,
            completion_rule, drip_release_at, practice_test_id, external_url, sort_order, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')`
        )
        .run(
          chapterId,
          chap.course_id,
          slug,
          titleEn,
          titleHi,
          lessonType,
          String(req.body?.summary_en || ''),
          String(req.body?.summary_hi || ''),
          String(req.body?.content_en || ''),
          String(req.body?.content_hi || ''),
          String(req.body?.notes_en || ''),
          String(req.body?.notes_hi || ''),
          durationSeconds,
          isPreview,
          isFree,
          isMandatory,
          allowDownload,
          completionRule,
          dripReleaseAt,
          practiceTestId,
          externalUrl,
          maxOrder + 1
        );

      const lessonId = Number(ins.lastInsertRowid);
      if ((lessonType === 'video' || lessonType === 'youtube' || lessonType === 'audio' || lessonType === 'live') && externalUrl) {
        const embedUrl = extractYouTubeEmbedUrl(externalUrl) || '';
        const provider = embedUrl ? 'youtube' : String(req.body?.video_provider || 'external_url');
        db.prepare(
          `INSERT INTO lesson_videos (lesson_id, provider, video_url, embed_url, duration_seconds, allow_preview)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(lessonId, provider, externalUrl, embedUrl, durationSeconds, isPreview);
      }

      if (req.body?.material_id) {
        const matId = Number(req.body.material_id);
        const mat = db.prepare('SELECT title_en, title_hi FROM study_materials WHERE id = ?').get(matId) as
          | { title_en: string; title_hi: string }
          | undefined;
        if (mat) {
          db.prepare(
            'INSERT INTO lesson_attachments (lesson_id, title_en, title_hi, material_id, sort_order) VALUES (?, ?, ?, ?, 1)'
          ).run(lessonId, mat.title_en, mat.title_hi, matId);
        }
      }

      // Notify enrolled students of new lesson
      const enrolledUsers = db
        .prepare("SELECT user_id FROM course_enrollments WHERE course_id = ? AND status IN ('active', 'completed')")
        .all(chap.course_id) as Array<{ user_id: number }>;
      for (const eu of enrolledUsers.slice(0, 50)) {
        pushNotification(
          eu.user_id,
          `New Lesson Added: ${titleEn}`,
          `नया पाठ जोड़ा गया: ${titleHi}`,
          'A new lesson has been published in your enrolled course.',
          'आपके नामांकित कोर्स में एक नया पाठ प्रकाशित किया गया है।'
        );
      }

      return res.status(201).json({ id: lessonId, slug });
    }
  );

  router.put(
    '/lms/lessons/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db.prepare('SELECT * FROM lessons WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!row) return res.status(404).json({ error: 'Lesson not found.' });
      if (!canManageSpecificCourse(req.user, Number(row.course_id))) return res.status(403).json({ error: 'Access denied.' });

      const titleEn = String(req.body?.title_en ?? row.title_en).trim();
      const titleHi = String(req.body?.title_hi ?? row.title_hi).trim();
      const allowedTypes = ['video', 'youtube', 'pdf', 'audio', 'text', 'live', 'assignment', 'practice_test', 'external', 'downloadable', 'download'];
      const lessonType = allowedTypes.includes(String(req.body?.lesson_type)) ? String(req.body.lesson_type) : String(row.lesson_type);
      const durationSeconds = Math.max(60, Number(req.body?.duration_seconds ?? row.duration_seconds ?? 600));
      const isPreview = req.body?.is_preview !== undefined ? (req.body.is_preview ? 1 : 0) : Number(row.is_preview);
      const isFree = req.body?.is_free !== undefined ? (req.body.is_free ? 1 : 0) : Number(row.is_free);
      const isMandatory = req.body?.is_mandatory !== undefined ? (req.body.is_mandatory ? 1 : 0) : Number(row.is_mandatory);
      const allowDownload = req.body?.allow_download !== undefined ? (req.body.allow_download ? 1 : 0) : Number(row.allow_download || 0);
      const dripReleaseAt =
        req.body?.drip_release_at !== undefined
          ? (req.body.drip_release_at ? String(req.body.drip_release_at).trim() : null)
          : (row.drip_release_at ? String(row.drip_release_at) : null);
      const externalUrl =
        req.body?.external_url !== undefined || req.body?.video_url !== undefined
          ? sanitizeUrl(String(req.body?.external_url ?? req.body?.video_url ?? ''))
          : String(row.external_url || '');

      db.prepare(
        `UPDATE lessons
         SET title_en = ?, title_hi = ?, lesson_type = ?, summary_en = ?, summary_hi = ?,
             content_en = ?, content_hi = ?, notes_en = ?, notes_hi = ?, duration_seconds = ?,
             is_preview = ?, is_free = ?, is_mandatory = ?, allow_download = ?,
             drip_release_at = ?, external_url = ?, practice_test_id = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        titleEn,
        titleHi,
        lessonType,
        String(req.body?.summary_en ?? row.summary_en ?? ''),
        String(req.body?.summary_hi ?? row.summary_hi ?? ''),
        String(req.body?.content_en ?? row.content_en ?? ''),
        String(req.body?.content_hi ?? row.content_hi ?? ''),
        String(req.body?.notes_en ?? row.notes_en ?? ''),
        String(req.body?.notes_hi ?? row.notes_hi ?? ''),
        durationSeconds,
        isPreview,
        isFree,
        isMandatory,
        allowDownload,
        dripReleaseAt,
        externalUrl,
        req.body?.practice_test_id !== undefined
          ? (req.body.practice_test_id ? Number(req.body.practice_test_id) : null)
          : (row.practice_test_id != null ? Number(row.practice_test_id) : null),
        id
      );

      if ((lessonType === 'video' || lessonType === 'youtube' || lessonType === 'audio' || lessonType === 'live') && externalUrl) {
        const embedUrl = extractYouTubeEmbedUrl(externalUrl) || '';
        const provider = embedUrl ? 'youtube' : 'external_url';
        db.prepare(
          `INSERT INTO lesson_videos (lesson_id, provider, video_url, embed_url, duration_seconds, allow_preview)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(lesson_id) DO UPDATE SET
             provider = excluded.provider, video_url = excluded.video_url, embed_url = excluded.embed_url,
             duration_seconds = excluded.duration_seconds, allow_preview = excluded.allow_preview`
        ).run(id, provider, externalUrl, embedUrl, durationSeconds, isPreview);
      }

      return res.json({ ok: true });
    }
  );

  router.delete(
    '/lms/lessons/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const row = db.prepare('SELECT course_id FROM lessons WHERE id = ?').get(id) as { course_id: number } | undefined;
      if (!row) return res.status(404).json({ error: 'Lesson not found.' });
      if (!canManageSpecificCourse(req.user, row.course_id)) return res.status(403).json({ error: 'Access denied.' });
      db.prepare('DELETE FROM lessons WHERE id = ?').run(id);
      return res.json({ ok: true });
    }
  );

  // Reorder Subjects, Modules, Chapters or Lessons deterministically
  router.post(
    '/lms/reorder',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const entity = String(req.body?.entity || '');
      const courseId = Number(req.body?.course_id);
      const orderedIds = Array.isArray(req.body?.ordered_ids)
        ? req.body.ordered_ids.map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];

      if (!courseId || orderedIds.length === 0) {
        return res.status(400).json({ error: 'course_id and non-empty ordered_ids are required.' });
      }
      if (!canManageSpecificCourse(req.user, courseId)) {
        return res.status(403).json({ error: 'Access denied to reorder this course.' });
      }

      const tableMap: Record<string, string> = {
        subject: 'course_subjects',
        module: 'course_modules',
        chapter: 'course_chapters',
        lesson: 'lessons',
      };
      const table = tableMap[entity];
      if (!table) {
        return res.status(400).json({ error: 'Invalid reorder entity type.' });
      }

      const stmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
      orderedIds.forEach((id: number, idx: number) => {
        stmt.run(idx + 1, id);
      });

      return res.json({ ok: true, entity, count: orderedIds.length });
    }
  );

  // Upload Protected Study Material PDF into Private Vault (Admin or Assigned Instructor)
  router.post(
    '/lms/materials',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const courseId = req.body?.course_id ? Number(req.body.course_id) : null;
      if (courseId && !canManageSpecificCourse(req.user, courseId)) {
        return res.status(403).json({ error: 'Access denied to upload materials for this course.' });
      }
      if (!courseId && !isGlobalLmsAdmin(req.user)) {
        return res.status(403).json({ error: 'Instructors must attach study materials to an assigned course.' });
      }

      const titleEn = String(req.body?.title_en || '').trim();
      const titleHi = String(req.body?.title_hi || titleEn).trim();
      if (!titleEn) return res.status(400).json({ error: 'Material title is required.' });

      const rawBase64 = String(req.body?.file_base64 || '').trim();
      const rawFileName = String(req.body?.file_name || `${sanitizeSlug(titleEn) || 'study-note'}.pdf`).trim();
      const accessType = ['free', 'enrolled', 'paid'].includes(String(req.body?.access_type))
        ? String(req.body.access_type)
        : 'enrolled';

      let pdfBuffer: Buffer;
      if (rawBase64) {
        const decoded = decodeBase64Upload(rawBase64, 5 * 1024 * 1024);
        if (!decoded.ok) {
          const tooLarge = decoded.error.includes('exceeds');
          return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'PDF must be 5 MB or smaller.' : decoded.error });
        }
        pdfBuffer = decoded.buffer;
      } else {
        return res.status(400).json({ error: 'Please select a valid PDF file to upload.' });
      }

      const check = validateProtectedFileUpload({
        fileName: rawFileName,
        mimeType: String(req.body?.mime_type || 'application/pdf'),
        buffer: pdfBuffer,
        maxSizeBytes: 5 * 1024 * 1024,
        allowedExtensions: ['.pdf'],
      });
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }

      ensurePrivateVaultDirs();
      const storedFileName = `mat-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.pdf`;
      const storedKey = `materials/${storedFileName}`;
      const absTarget = resolveSafeVaultPath(PRIVATE_VAULT_ROOT, storedKey);
      if (!absTarget) return res.status(400).json({ error: 'Failed to generate safe vault path.' });
      fs.writeFileSync(absTarget, pdfBuffer, { flag: 'wx', mode: 0o600 });

      const ins = db
        .prepare(
          `INSERT INTO study_materials (
            course_id, exam_id, category_id, subject_name, chapter_name,
            title_en, title_hi, description_en, description_hi,
            access_type, file_name, stored_key, mime_type, file_size_bytes, uploaded_by, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, 1)`
        )
        .run(
          courseId,
          req.body?.exam_id ? Number(req.body.exam_id) : null,
          req.body?.category_id ? Number(req.body.category_id) : null,
          String(req.body?.subject_name || ''),
          String(req.body?.chapter_name || ''),
          titleEn,
          titleHi,
          String(req.body?.description_en || ''),
          String(req.body?.description_hi || ''),
          accessType,
          rawFileName,
          storedKey,
          pdfBuffer.length,
          req.user!.id
        );

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'lms.material.uploaded',
        entityType: 'study_material',
        entityId: Number(ins.lastInsertRowid),
        details: `${titleEn} (${pdfBuffer.length} bytes, ${accessType})`,
        ipAddress: getClientIp(req),
      });

      return res.status(201).json({
        id: Number(ins.lastInsertRowid),
        file_name: rawFileName,
        file_size_bytes: pdfBuffer.length,
      });
    }
  );

  // Create Assignment (Admin or Assigned Instructor)
  router.post(
    '/lms/assignments',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const courseId = Number(req.body?.course_id);
      if (!courseId || !canManageSpecificCourse(req.user, courseId)) {
        return res.status(403).json({ error: 'Access denied to create assignment for this course.' });
      }
      const titleEn = String(req.body?.title_en || '').trim();
      const titleHi = String(req.body?.title_hi || titleEn).trim();
      const instructionsEn = String(req.body?.instructions_en || '').trim();
      if (!titleEn || !instructionsEn) {
        return res.status(400).json({ error: 'Assignment title and instructions are required.' });
      }
      const ins = db
        .prepare(
          `INSERT INTO assignments (
            course_id, lesson_id, title_en, title_hi, instructions_en, instructions_hi,
            max_marks, passing_marks, due_at, allow_late, created_by, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'published')`
        )
        .run(
          courseId,
          req.body?.lesson_id ? Number(req.body.lesson_id) : null,
          titleEn,
          titleHi,
          instructionsEn,
          String(req.body?.instructions_hi || instructionsEn),
          Math.max(1, Number(req.body?.max_marks || 20)),
          Math.max(0, Number(req.body?.passing_marks || 8)),
          req.body?.due_at ? String(req.body.due_at) : null,
          req.user!.id
        );
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    }
  );

  // Schedule Live Class (Admin or Assigned Instructor)
  router.post(
    '/lms/live-classes',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const courseId = Number(req.body?.course_id);
      if (!courseId || !canManageSpecificCourse(req.user, courseId)) {
        return res.status(403).json({ error: 'Access denied to schedule live classes for this course.' });
      }
      const titleEn = String(req.body?.title_en || '').trim();
      const titleHi = String(req.body?.title_hi || titleEn).trim();
      const scheduledDate = String(req.body?.scheduled_date || '').trim();
      const startTime = String(req.body?.start_time || '').trim();
      const endTime = String(req.body?.end_time || '').trim();
      const meetingUrl = sanitizeUrl(String(req.body?.meeting_url || ''));
      const recordingUrl = sanitizeUrl(String(req.body?.recording_url || ''));

      if (!titleEn || !scheduledDate || !startTime || !endTime || !meetingUrl) {
        return res.status(400).json({ error: 'Title, date, start/end time, and valid https meeting URL are required.' });
      }

      const ins = db
        .prepare(
          `INSERT INTO live_classes (
            course_id, instructor_user_id, instructor_name, title_en, title_hi,
            description_en, description_hi, scheduled_date, start_time, end_time,
            meeting_url, recording_url, language, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          courseId,
          req.user!.id,
          String(req.body?.instructor_name || req.user!.name),
          titleEn,
          titleHi,
          String(req.body?.description_en || ''),
          String(req.body?.description_hi || ''),
          scheduledDate,
          startTime,
          endTime,
          meetingUrl,
          recordingUrl,
          String(req.body?.language || 'bilingual'),
          ['upcoming', 'live', 'completed', 'cancelled'].includes(String(req.body?.status))
            ? String(req.body.status)
            : 'upcoming'
        );

      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    }
  );

  router.put(
    '/lms/live-classes/:id',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const lc = db.prepare('SELECT course_id FROM live_classes WHERE id = ?').get(id) as
        | { course_id: number }
        | undefined;
      if (!lc) return res.status(404).json({ error: 'Live class not found.' });
      if (!canManageSpecificCourse(req.user, lc.course_id)) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      const status = ['upcoming', 'live', 'completed', 'cancelled'].includes(String(req.body?.status))
        ? String(req.body.status)
        : 'upcoming';
      const recordingUrl = sanitizeUrl(String(req.body?.recording_url || ''));
      db.prepare('UPDATE live_classes SET status = ?, recording_url = COALESCE(NULLIF(?, \'\'), recording_url) WHERE id = ?').run(
        status,
        recordingUrl,
        id
      );
      return res.json({ ok: true });
    }
  );

  router.post(
    '/lms/live-classes/:id/remind',
    requirePermission(['lms.instructor', 'courses.manage']),
    (req: AuthedRequest, res) => {
      const db = getDb();
      const id = Number(req.params.id);
      const lc = db.prepare('SELECT * FROM live_classes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
      if (!lc) return res.status(404).json({ error: 'Live class not found.' });
      if (!canManageSpecificCourse(req.user, Number(lc.course_id))) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      const students = db
        .prepare("SELECT user_id FROM course_enrollments WHERE course_id = ? AND status IN ('active', 'completed')")
        .all(Number(lc.course_id)) as Array<{ user_id: number }>;
      for (const s of students) {
        pushNotification(
          s.user_id,
          `Live Class Reminder: ${lc.title_en}`,
          `लाइव क्लास रिमाइंडर: ${lc.title_hi}`,
          `Scheduled on ${lc.scheduled_date} (${lc.start_time} - ${lc.end_time}). Join via your Student LMS Dashboard.`,
          `${lc.scheduled_date} (${lc.start_time} - ${lc.end_time}) को निर्धारित। अपने छात्र पोर्टल से जुड़ें।`
        );
      }
      db.prepare('UPDATE live_classes SET reminder_sent = 1 WHERE id = ?').run(id);
      return res.json({ ok: true, notifiedCount: students.length });
    }
  );

  // =========================================================================
  // 8. GLOBAL ADMIN LMS MANAGEMENT (STRICTLY BLOCKS PLAIN INSTRUCTORS)
  // =========================================================================

  function requireGlobalLmsAdmin(req: AuthedRequest, res: Response, next: express.NextFunction) {
    const user = resolveBearerUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });
    if (!isGlobalLmsAdmin(user)) {
      return res.status(403).json({
        error: 'Global LMS administration requires Admin or Super Admin privileges.',
      });
    }
    return next();
  }

  router.get('/admin/lms/overview', requireGlobalLmsAdmin, (_req: AuthedRequest, res) => {
    const db = getDb();
    const categories = db.prepare('SELECT * FROM course_categories ORDER BY sort_order ASC, id ASC').all();
    const courses = db
      .prepare(
        `SELECT c.*, cc.name_en as category_name_en,
                (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) as lesson_count,
                (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.status IN ('active', 'completed')) as enrolled_count
         FROM courses c
         INNER JOIN course_categories cc ON cc.id = c.category_id
         ORDER BY c.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const curriculumByCourse: Record<number, unknown> = {};
    for (const c of courses) {
      curriculumByCourse[Number(c.id)] = buildCurriculumTree(Number(c.id), null, null);
    }

    const instructorUsers = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.status
         FROM users u
         INNER JOIN user_roles ur ON ur.user_id = u.id
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE r.slug IN ('instructor', 'admin', 'super_admin')
         GROUP BY u.id
         ORDER BY u.name ASC`
      )
      .all();

    const instructorAssignments = db
      .prepare(
        `SELECT ica.*, u.name as instructor_name, u.email as instructor_email, c.title_en as course_title_en
         FROM instructor_course_assignments ica
         INNER JOIN users u ON u.id = ica.user_id
         INNER JOIN courses c ON c.id = ica.course_id
         ORDER BY ica.created_at DESC`
      )
      .all();

    const enrollments = db
      .prepare(
        `SELECT ce.*, u.name as student_name, u.email as student_email,
                c.title_en as course_title_en, c.course_type,
                COALESCE(cp.completion_percent, 0) as completion_percent
         FROM course_enrollments ce
         INNER JOIN users u ON u.id = ce.user_id
         INNER JOIN courses c ON c.id = ce.course_id
         LEFT JOIN course_progress cp ON cp.user_id = ce.user_id AND cp.course_id = ce.course_id
         ORDER BY ce.enrolled_at DESC
         LIMIT 100`
      )
      .all();

    const students = db
      .prepare("SELECT id, name, email FROM users WHERE status = 'active' ORDER BY id DESC LIMIT 100")
      .all();

    const materials = db
      .prepare(
        `SELECT sm.*, c.title_en as course_title_en
         FROM study_materials sm
         LEFT JOIN courses c ON c.id = sm.course_id
         ORDER BY sm.created_at DESC`
      )
      .all();

    const liveClasses = db
      .prepare(
        `SELECT lc.*, c.title_en as course_title_en
         FROM live_classes lc
         INNER JOIN courses c ON c.id = lc.course_id
         ORDER BY lc.scheduled_date ASC, lc.start_time ASC`
      )
      .all();

    const assignments = db
      .prepare(
        `SELECT a.*, c.title_en as course_title_en,
                (SELECT COUNT(*) FROM assignment_submissions s WHERE s.assignment_id = a.id) as submission_count
         FROM assignments a
         INNER JOIN courses c ON c.id = a.course_id
         ORDER BY a.created_at DESC`
      )
      .all();

    const certificateTemplates = db.prepare('SELECT * FROM certificate_templates ORDER BY is_default DESC, id ASC').all();
    const certificates = db
      .prepare(
        `SELECT cert.*, u.email as student_email
         FROM certificates cert
         INNER JOIN users u ON u.id = cert.user_id
         ORDER BY cert.issued_at DESC
         LIMIT 100`
      )
      .all();

    const phase2Tests = db
      .prepare('SELECT id, slug, title_en, title_hi FROM tests WHERE is_published = 1 ORDER BY id ASC')
      .all();

    const lmsSettingsRows = db
      .prepare("SELECT setting_key, setting_value FROM settings WHERE setting_group = 'lms'")
      .all() as Array<{ setting_key: string; setting_value: string }>;
    const lmsSettings: Record<string, string> = {};
    for (const s of lmsSettingsRows) lmsSettings[s.setting_key] = s.setting_value;

    const reviews = db
      .prepare(
        `SELECT r.*, u.name as student_name, c.title_en as course_title_en
         FROM course_reviews r
         INNER JOIN users u ON u.id = r.user_id
         INNER JOIN courses c ON c.id = r.course_id
         ORDER BY r.created_at DESC LIMIT 80`
      )
      .all();

    const announcements = db
      .prepare(
        `SELECT a.*, c.title_en as course_title_en
         FROM course_announcements a
         INNER JOIN courses c ON c.id = a.course_id
         ORDER BY a.is_pinned DESC, a.created_at DESC LIMIT 60`
      )
      .all();

    const canonicalSubjects = db
      .prepare(
        `SELECT s.id, s.slug, s.subject_code, s.name_en, s.name_hi, e.name_en as exam_name_en
         FROM subjects s INNER JOIN exams e ON e.id = s.exam_id
         WHERE s.is_active = 1 ORDER BY s.name_en ASC`
      )
      .all();

    const courseSubjectLinks = db
      .prepare('SELECT course_id, subject_id FROM course_subject_links')
      .all() as Array<{ course_id: number; subject_id: number }>;

    const countScalar = (sql: string): number => {
      try {
        return Number((db.prepare(sql).get() as { c: number } | undefined)?.c || 0);
      } catch {
        return 0;
      }
    };

    const summaryKpis = {
      totalCourses: courses.length,
      publishedCourses: courses.filter((c) => c.status === 'published').length,
      draftCourses: courses.filter((c) => c.status === 'draft').length,
      totalModules: countScalar('SELECT COUNT(*) as c FROM course_modules'),
      totalChapters: countScalar('SELECT COUNT(*) as c FROM course_chapters'),
      totalLessons: countScalar('SELECT COUNT(*) as c FROM lessons'),
      activeEnrollments: countScalar("SELECT COUNT(*) as c FROM course_enrollments WHERE status IN ('active','completed')"),
      expiredEnrollments: countScalar("SELECT COUNT(*) as c FROM course_enrollments WHERE status = 'expired'"),
      totalTestSeries: countScalar('SELECT COUNT(*) as c FROM test_series'),
      totalTests: countScalar('SELECT COUNT(*) as c FROM tests'),
      totalAttempts: countScalar('SELECT COUNT(*) as c FROM test_attempts'),
      courseRevenueInr: Math.round(countScalar("SELECT COALESCE(SUM(oi.final_paise), 0) as c FROM order_items oi INNER JOIN orders o ON o.id = oi.order_id WHERE o.status = 'paid' AND oi.product_type IN ('course','course_bundle')") / 100),
      testSeriesRevenueInr: Math.round(countScalar("SELECT COALESCE(SUM(oi.final_paise), 0) as c FROM order_items oi INNER JOIN orders o ON o.id = oi.order_id WHERE o.status = 'paid' AND oi.product_type IN ('test_series','mock_test')") / 100),
    };

    const popularCourses = [...courses]
      .sort((a, b) => Number(b.enrolled_count || 0) - Number(a.enrolled_count || 0))
      .slice(0, 5)
      .map((c) => ({ id: c.id, title_en: c.title_en, enrolled_count: c.enrolled_count, status: c.status }));

    let popularTestSeries: Array<Record<string, unknown>> = [];
    try {
      popularTestSeries = db
        .prepare(
          `SELECT ts.id, ts.title_en, ts.is_paid,
                  (SELECT COUNT(*) FROM test_attempts ta INNER JOIN tests t ON t.id = ta.test_id WHERE t.test_series_id = ts.id) as attempt_count
           FROM test_series ts ORDER BY attempt_count DESC LIMIT 5`
        )
        .all() as Array<Record<string, unknown>>;
    } catch { /* ignore */ }

    return res.json({
      categories,
      courses,
      curriculumByCourse,
      instructorUsers,
      instructorAssignments,
      enrollments,
      students,
      materials,
      liveClasses,
      assignments,
      certificateTemplates,
      certificates,
      phase2Tests,
      lmsSettings,
      reviews,
      announcements,
      canonicalSubjects,
      courseSubjectLinks,
      summaryKpis,
      popularCourses,
      popularTestSeries,
    });
  });

  router.post('/admin/lms/categories', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const nameEn = String(req.body?.name_en || '').trim();
    const nameHi = String(req.body?.name_hi || nameEn).trim();
    if (!nameEn) return res.status(400).json({ error: 'Category name is required.' });
    const slug = sanitizeSlug(req.body?.slug || nameEn);
    try {
      const ins = db
        .prepare(
          'INSERT INTO course_categories (slug, name_en, name_hi, description_en, description_hi, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)'
        )
        .run(
          slug,
          nameEn,
          nameHi,
          String(req.body?.description_en || ''),
          String(req.body?.description_hi || ''),
          Number(req.body?.sort_order || 10)
        );
      return res.status(201).json({ id: Number(ins.lastInsertRowid), slug });
    } catch {
      return res.status(409).json({ error: 'A course category with that slug already exists.' });
    }
  });

  router.post('/admin/lms/courses', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const titleEn = String(req.body?.title_en || '').trim();
    const titleHi = String(req.body?.title_hi || titleEn).trim();
    const categoryId = Number(req.body?.category_id);
    if (!titleEn || !categoryId) {
      return res.status(400).json({ error: 'Course title and category are required.' });
    }
    const slug = sanitizeSlug(req.body?.slug || titleEn) + '-' + crypto.randomBytes(2).toString('hex');
    const courseType = ['free', 'paid', 'subscription'].includes(String(req.body?.course_type))
      ? String(req.body.course_type)
      : 'free';
    const courseFormat = ['free', 'paid', 'premium', 'subscription', 'exam_specific', 'foundation', 'crash', 'recorded', 'live', 'hybrid', 'practice'].includes(String(req.body?.course_format))
      ? String(req.body.course_format)
      : (courseType === 'free' ? 'recorded' : 'hybrid');
    const priceInr = courseType === 'free' ? 0 : Math.max(0, Number(req.body?.price_inr || 0));
    const discountInr = courseType === 'free' ? 0 : Math.max(0, Number(req.body?.discount_price_inr || 0));
    const status = ['draft', 'published', 'unpublished', 'archived'].includes(String(req.body?.status))
      ? String(req.body.status)
      : 'published';

    const sanitizeImg = (val: unknown) => {
      const s = String(val || '').trim();
      return s && (s.startsWith('/') || /^https?:\/\//i.test(s)) ? s.slice(0, 400) : '';
    };
    const thumbnailUrl = sanitizeImg(req.body?.thumbnail_url);
    const bannerUrl = sanitizeImg(req.body?.banner_url);
    const validityDays = req.body?.validity_days ? Math.max(1, Number(req.body.validity_days)) : null;
    const enrollmentCapacity = req.body?.enrollment_capacity ? Math.max(1, Number(req.body.enrollment_capacity)) : null;
    const scheduledPublishAt = req.body?.scheduled_publish_at ? String(req.body.scheduled_publish_at).trim() : null;

    const ins = db
      .prepare(
        `INSERT INTO courses (
          category_id, exam_id, instructor_user_id, slug, course_code,
          title_en, title_hi, short_description_en, short_description_hi,
          description_en, description_hi, course_type, course_format, price_inr, discount_price_inr,
          duration_label, validity_days, enrollment_capacity, scheduled_publish_at,
          language, level, what_you_learn_json, prerequisites_json, features_json,
          starts_at, ends_at, status, is_featured, certificate_enabled, min_completion_percent,
          thumbnail_url, banner_url, seo_title, seo_description, seo_keywords
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        categoryId,
        req.body?.exam_id ? Number(req.body.exam_id) : null,
        req.body?.instructor_user_id ? Number(req.body.instructor_user_id) : null,
        slug,
        String(req.body?.course_code || 'TDLMS').toUpperCase().slice(0, 12),
        titleEn,
        titleHi,
        String(req.body?.short_description_en || ''),
        String(req.body?.short_description_hi || ''),
        String(req.body?.description_en || ''),
        String(req.body?.description_hi || ''),
        courseType,
        courseFormat,
        priceInr,
        discountInr,
        String(req.body?.duration_label || '12 Weeks'),
        validityDays,
        enrollmentCapacity,
        scheduledPublishAt,
        String(req.body?.language || 'bilingual'),
        String(req.body?.level || 'Beginner'),
        JSON.stringify(parseJsonArray(req.body?.what_you_learn)),
        JSON.stringify(parseJsonArray(req.body?.prerequisites)),
        JSON.stringify(parseJsonArray(req.body?.features)),
        req.body?.starts_at ? String(req.body.starts_at) : null,
        req.body?.ends_at ? String(req.body.ends_at) : null,
        status,
        req.body?.is_featured ? 1 : 0,
        req.body?.certificate_enabled === false ? 0 : 1,
        Math.min(100, Math.max(10, Number(req.body?.min_completion_percent || 100))),
        thumbnailUrl,
        bannerUrl,
        String(req.body?.seo_title || `${titleEn} | TaiyariDesk`),
        String(req.body?.seo_description || req.body?.short_description_en || ''),
        String(req.body?.seo_keywords || '')
      );

    const courseId = Number(ins.lastInsertRowid);
    if (req.body?.instructor_user_id) {
      db.prepare(
        'INSERT OR IGNORE INTO instructor_course_assignments (course_id, user_id, assigned_by) VALUES (?, ?, ?)'
      ).run(courseId, Number(req.body.instructor_user_id), req.user!.id);
    }
    if (Array.isArray(req.body?.subject_ids)) {
      const insLink = db.prepare('INSERT OR IGNORE INTO course_subject_links (course_id, subject_id, sort_order) VALUES (?, ?, ?)');
      req.body.subject_ids.forEach((sid: unknown, idx: number) => {
        if (Number(sid) > 0) insLink.run(courseId, Number(sid), idx + 1);
      });
    }

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'lms.course.created',
      entityType: 'course',
      entityId: courseId,
      details: `${titleEn} (${courseType}, ${status})`,
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ id: courseId, slug });
  });

  router.put('/admin/lms/courses/:id', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM courses WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Course not found.' });

    const sanitizeImg = (val: unknown, fallback: string) => {
      if (val === undefined) return fallback;
      const s = String(val || '').trim();
      return s && (s.startsWith('/') || /^https?:\/\//i.test(s)) ? s.slice(0, 400) : '';
    };

    const status = ['draft', 'published', 'unpublished', 'archived'].includes(String(req.body?.status))
      ? String(req.body.status)
      : String(existing.status);
    const courseType = ['free', 'paid', 'subscription'].includes(String(req.body?.course_type))
      ? String(req.body.course_type)
      : String(existing.course_type);
    const courseFormat = ['free', 'paid', 'premium', 'subscription', 'exam_specific', 'foundation', 'crash', 'recorded', 'live', 'hybrid', 'practice'].includes(String(req.body?.course_format))
      ? String(req.body.course_format)
      : String(existing.course_format || 'recorded');
    const isFeatured = req.body?.is_featured !== undefined ? (req.body.is_featured ? 1 : 0) : Number(existing.is_featured);
    const nextThumb = sanitizeImg(req.body?.thumbnail_url, String(existing.thumbnail_url || ''));
    const nextBanner = sanitizeImg(req.body?.banner_url, String(existing.banner_url || ''));

    db.prepare(
      `UPDATE courses
       SET category_id = ?, exam_id = ?, instructor_user_id = ?, course_code = ?,
           title_en = ?, title_hi = ?, short_description_en = ?, short_description_hi = ?,
           description_en = ?, description_hi = ?, course_type = ?, course_format = ?,
           price_inr = ?, discount_price_inr = ?, duration_label = ?,
           validity_days = ?, enrollment_capacity = ?, scheduled_publish_at = ?,
           language = ?, level = ?, what_you_learn_json = ?, prerequisites_json = ?, features_json = ?,
           status = ?, is_featured = ?, certificate_enabled = ?, min_completion_percent = ?,
           thumbnail_url = ?, banner_url = ?, seo_title = ?, seo_description = ?, seo_keywords = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      req.body?.category_id !== undefined ? Number(req.body.category_id) : Number(existing.category_id),
      req.body?.exam_id !== undefined ? (req.body.exam_id ? Number(req.body.exam_id) : null) : (existing.exam_id != null ? Number(existing.exam_id) : null),
      req.body?.instructor_user_id !== undefined ? (req.body.instructor_user_id ? Number(req.body.instructor_user_id) : null) : (existing.instructor_user_id != null ? Number(existing.instructor_user_id) : null),
      String(req.body?.course_code ?? existing.course_code ?? 'TDLMS').toUpperCase().slice(0, 12),
      String(req.body?.title_en ?? existing.title_en).trim(),
      String(req.body?.title_hi ?? existing.title_hi).trim(),
      String(req.body?.short_description_en ?? existing.short_description_en ?? ''),
      String(req.body?.short_description_hi ?? existing.short_description_hi ?? ''),
      String(req.body?.description_en ?? existing.description_en ?? ''),
      String(req.body?.description_hi ?? existing.description_hi ?? ''),
      courseType,
      courseFormat,
      req.body?.price_inr !== undefined ? Math.max(0, Number(req.body.price_inr)) : Number(existing.price_inr),
      req.body?.discount_price_inr !== undefined ? Math.max(0, Number(req.body.discount_price_inr)) : Number(existing.discount_price_inr),
      String(req.body?.duration_label ?? existing.duration_label ?? '12 Weeks'),
      req.body?.validity_days !== undefined ? (req.body.validity_days ? Math.max(1, Number(req.body.validity_days)) : null) : (existing.validity_days != null ? Number(existing.validity_days) : null),
      req.body?.enrollment_capacity !== undefined ? (req.body.enrollment_capacity ? Math.max(1, Number(req.body.enrollment_capacity)) : null) : (existing.enrollment_capacity != null ? Number(existing.enrollment_capacity) : null),
      req.body?.scheduled_publish_at !== undefined ? (req.body.scheduled_publish_at ? String(req.body.scheduled_publish_at) : null) : (existing.scheduled_publish_at != null ? String(existing.scheduled_publish_at) : null),
      String(req.body?.language ?? existing.language ?? 'bilingual'),
      String(req.body?.level ?? existing.level ?? 'Beginner'),
      req.body?.what_you_learn !== undefined ? JSON.stringify(parseJsonArray(req.body.what_you_learn)) : String(existing.what_you_learn_json || '[]'),
      req.body?.prerequisites !== undefined ? JSON.stringify(parseJsonArray(req.body.prerequisites)) : String(existing.prerequisites_json || '[]'),
      req.body?.features !== undefined ? JSON.stringify(parseJsonArray(req.body.features)) : String(existing.features_json || '[]'),
      status,
      isFeatured,
      req.body?.certificate_enabled !== undefined ? (req.body.certificate_enabled ? 1 : 0) : Number(existing.certificate_enabled),
      req.body?.min_completion_percent !== undefined ? Math.min(100, Math.max(10, Number(req.body.min_completion_percent))) : Number(existing.min_completion_percent || 100),
      nextThumb,
      nextBanner,
      String(req.body?.seo_title ?? existing.seo_title ?? ''),
      String(req.body?.seo_description ?? existing.seo_description ?? ''),
      String(req.body?.seo_keywords ?? existing.seo_keywords ?? ''),
      id
    );

    if (Array.isArray(req.body?.subject_ids)) {
      db.prepare('DELETE FROM course_subject_links WHERE course_id = ?').run(id);
      const insLink = db.prepare('INSERT OR IGNORE INTO course_subject_links (course_id, subject_id, sort_order) VALUES (?, ?, ?)');
      req.body.subject_ids.forEach((sid: unknown, idx: number) => {
        if (Number(sid) > 0) insLink.run(id, Number(sid), idx + 1);
      });
    }

    if (req.body?.instructor_user_id) {
      db.prepare('INSERT OR IGNORE INTO instructor_course_assignments (course_id, user_id, assigned_by) VALUES (?, ?, ?)').run(
        id,
        Number(req.body.instructor_user_id),
        req.user!.id
      );
    }

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'lms.course.updated',
      entityType: 'course',
      entityId: id,
      details: `Updated status=${status}, type=${courseType}`,
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true });
  });

  // Duplicate course with full 5-level curriculum structure
  router.post('/admin/lms/courses/:id/duplicate', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const srcId = Number(req.params.id);
    const src = db.prepare('SELECT * FROM courses WHERE id = ?').get(srcId) as Record<string, unknown> | undefined;
    if (!src) return res.status(404).json({ error: 'Course not found.' });

    const newSlug = `${String(src.slug)}-copy-${crypto.randomBytes(2).toString('hex')}`;
    const newCode = `${String(src.course_code || 'TD')}CP`.slice(0, 12);

    db.exec('BEGIN');
    try {
      const ins = db
        .prepare(
          `INSERT INTO courses (
            category_id, exam_id, instructor_profile_id, instructor_user_id, slug, course_code,
            title_en, title_hi, short_description_en, short_description_hi, description_en, description_hi,
            thumbnail_url, banner_url, course_type, course_format, price_inr, discount_price_inr,
            duration_label, validity_days, enrollment_capacity, language, level,
            what_you_learn_json, prerequisites_json, features_json, status, is_featured,
            certificate_enabled, min_completion_percent, seo_title, seo_description, seo_keywords
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, ?, ?, ?, ?)`
        )
        .run(
          Number(src.category_id),
          src.exam_id != null ? Number(src.exam_id) : null,
          src.instructor_profile_id != null ? Number(src.instructor_profile_id) : null,
          src.instructor_user_id != null ? Number(src.instructor_user_id) : null,
          newSlug,
          newCode,
          `${String(src.title_en)} (Copy)`,
          `${String(src.title_hi)} (प्रति)`,
          String(src.short_description_en || ''),
          String(src.short_description_hi || ''),
          String(src.description_en || ''),
          String(src.description_hi || ''),
          String(src.thumbnail_url || ''),
          String(src.banner_url || ''),
          String(src.course_type || 'paid'),
          String(src.course_format || 'recorded'),
          Number(src.price_inr ?? 0),
          Number(src.discount_price_inr ?? 0),
          String(src.duration_label || ''),
          Number(src.validity_days ?? 365),
          src.enrollment_capacity != null ? Number(src.enrollment_capacity) : null,
          String(src.language || 'bilingual'),
          String(src.level || 'beginner'),
          String(src.what_you_learn_json || '[]'),
          String(src.prerequisites_json || '[]'),
          String(src.features_json || '[]'),
          Number(src.certificate_enabled ?? 1),
          Number(src.min_completion_percent ?? 100),
          String(src.seo_title || ''),
          String(src.seo_description || ''),
          String(src.seo_keywords || '')
        );
      const newCourseId = Number(ins.lastInsertRowid);

      const subjects = db.prepare('SELECT * FROM course_subjects WHERE course_id = ? ORDER BY sort_order ASC').all(srcId) as Array<Record<string, unknown>>;
      for (const s of subjects) {
        const sRes = db.prepare('INSERT INTO course_subjects (course_id, canonical_subject_id, title_en, title_hi, description_en, description_hi, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
          newCourseId,
          s.canonical_subject_id != null ? Number(s.canonical_subject_id) : null,
          String(s.title_en || ''),
          String(s.title_hi || ''),
          String(s.description_en || ''),
          String(s.description_hi || ''),
          Number(s.sort_order ?? 0)
        );
        const newSubjId = Number(sRes.lastInsertRowid);
        const mods = db.prepare('SELECT * FROM course_modules WHERE subject_id = ? ORDER BY sort_order ASC').all(Number(s.id)) as Array<Record<string, unknown>>;
        for (const m of mods) {
          const mRes = db.prepare('INSERT INTO course_modules (subject_id, module_number, title_en, title_hi, description_en, description_hi, thumbnail_url, estimated_minutes, learning_objectives_json, prerequisites_text, is_free_preview, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
            newSubjId,
            Number(m.module_number || 1),
            String(m.title_en || ''),
            String(m.title_hi || ''),
            String(m.description_en || ''),
            String(m.description_hi || ''),
            String(m.thumbnail_url || ''),
            Number(m.estimated_minutes || 60),
            String(m.learning_objectives_json || '[]'),
            String(m.prerequisites_text || ''),
            Number(m.is_free_preview || 0),
            String(m.status || 'published'),
            Number(m.sort_order ?? 0)
          );
          const newModId = Number(mRes.lastInsertRowid);
          const chaps = db.prepare('SELECT * FROM course_chapters WHERE module_id = ? ORDER BY sort_order ASC').all(Number(m.id)) as Array<Record<string, unknown>>;
          for (const ch of chaps) {
            const chRes = db.prepare('INSERT INTO course_chapters (module_id, chapter_number, title_en, title_hi, description_en, description_hi, thumbnail_url, estimated_minutes, learning_objectives_json, is_free_preview, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
              newModId,
              Number(ch.chapter_number || 1),
              String(ch.title_en || ''),
              String(ch.title_hi || ''),
              String(ch.description_en || ''),
              String(ch.description_hi || ''),
              String(ch.thumbnail_url || ''),
              Number(ch.estimated_minutes || 30),
              String(ch.learning_objectives_json || '[]'),
              Number(ch.is_free_preview || 0),
              String(ch.status || 'published'),
              Number(ch.sort_order ?? 0)
            );
            const newChapId = Number(chRes.lastInsertRowid);
            const lessons = db.prepare('SELECT * FROM lessons WHERE chapter_id = ? ORDER BY sort_order ASC').all(Number(ch.id)) as Array<Record<string, unknown>>;
            for (const l of lessons) {
              const lSlug = `${String(l.slug)}-${crypto.randomBytes(2).toString('hex')}`;
              const lRes = db.prepare(
                `INSERT INTO lessons (chapter_id, course_id, slug, title_en, title_hi, lesson_type, summary_en, summary_hi, content_en, content_hi, notes_en, notes_hi, duration_seconds, is_preview, is_free, is_mandatory, allow_download, completion_rule, practice_test_id, external_url, sort_order, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              ).run(
                newChapId,
                newCourseId,
                lSlug,
                String(l.title_en || ''),
                String(l.title_hi || ''),
                String(l.lesson_type || 'text'),
                String(l.summary_en || ''),
                String(l.summary_hi || ''),
                String(l.content_en || ''),
                String(l.content_hi || ''),
                String(l.notes_en || ''),
                String(l.notes_hi || ''),
                Number(l.duration_seconds ?? 0),
                Number(l.is_preview ?? 0),
                Number(l.is_free ?? 0),
                Number(l.is_mandatory ?? 1),
                Number(l.allow_download || 0),
                String(l.completion_rule || 'view_or_complete'),
                l.practice_test_id != null ? Number(l.practice_test_id) : null,
                String(l.external_url || ''),
                Number(l.sort_order ?? 0),
                String(l.status || 'published')
              );
              const vid = db.prepare('SELECT * FROM lesson_videos WHERE lesson_id = ?').get(Number(l.id)) as Record<string, unknown> | undefined;
              if (vid) {
                db.prepare('INSERT INTO lesson_videos (lesson_id, provider, video_url, embed_url, duration_seconds, thumbnail_url, allow_preview) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
                  Number(lRes.lastInsertRowid),
                  String(vid.provider || 'youtube'),
                  String(vid.video_url || ''),
                  String(vid.embed_url || ''),
                  Number(vid.duration_seconds ?? 0),
                  String(vid.thumbnail_url || ''),
                  Number(vid.allow_preview || 0)
                );
              }
            }
          }
        }
      }
      db.exec('COMMIT');
      return res.status(201).json({ id: newCourseId, slug: newSlug });
    } catch {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      return res.status(500).json({ error: 'Failed to duplicate course.' });
    }
  });

  // Dependency-protected course deletion
  router.delete('/admin/lms/courses/:id', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const enrollCount = (db.prepare('SELECT COUNT(*) as c FROM course_enrollments WHERE course_id = ?').get(id) as { c: number }).c;
    let orderItemCount = 0;
    try {
      orderItemCount = (db.prepare("SELECT COUNT(*) as c FROM order_items WHERE product_type = 'course' AND product_id = ?").get(id) as { c: number }).c;
    } catch { /* ignore */ }

    if (enrollCount > 0 || orderItemCount > 0) {
      return res.status(409).json({
        error: `Cannot delete course with ${enrollCount} enrollment(s) and ${orderItemCount} order record(s). Archive or unpublish it instead to preserve student records.`,
        enrollCount,
        orderItemCount,
      });
    }
    db.prepare('DELETE FROM courses WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'lms.course.deleted',
      entityType: 'course',
      entityId: id,
      details: 'Dependency-free course deleted',
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.post('/admin/lms/courses/bulk', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const action = String(req.body?.action || '');
    const ids: number[] = Array.isArray(req.body?.ids)
      ? req.body.ids.map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
      : [];
    if (ids.length === 0) return res.status(400).json({ error: 'Select at least one course.' });

    if (['published', 'unpublished', 'draft', 'archived'].includes(action)) {
      const stmt = db.prepare("UPDATE courses SET status = ?, updated_at = datetime('now') WHERE id = ?");
      ids.forEach((id) => stmt.run(action, id));
      return res.json({ ok: true, updated: ids.length });
    }
    if (action === 'delete') {
      let deleted = 0;
      let skipped = 0;
      for (const id of ids) {
        const enrollCount = (db.prepare('SELECT COUNT(*) as c FROM course_enrollments WHERE course_id = ?').get(id) as { c: number }).c;
        if (enrollCount > 0) {
          skipped += 1;
        } else {
          db.prepare('DELETE FROM courses WHERE id = ?').run(id);
          deleted += 1;
        }
      }
      return res.json({ ok: true, deleted, skipped });
    }
    return res.status(400).json({ error: 'Unsupported bulk action.' });
  });

  router.put('/admin/lms/reviews/:id', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const isApproved = req.body?.is_approved ? 1 : 0;
    db.prepare('UPDATE course_reviews SET is_approved = ? WHERE id = ?').run(isApproved, id);
    return res.json({ ok: true });
  });

  router.delete('/admin/lms/reviews/:id', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare('DELETE FROM course_reviews WHERE id = ?').run(Number(req.params.id));
    return res.json({ ok: true });
  });

  router.post('/admin/lms/courses/:id/instructors', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const courseId = Number(req.params.id);
    const instructorUserId = Number(req.body?.user_id);
    if (!courseId || !instructorUserId) {
      return res.status(400).json({ error: 'course_id and instructor user_id are required.' });
    }
    db.prepare(
      `INSERT OR IGNORE INTO instructor_course_assignments (course_id, user_id, role_label, assigned_by)
       VALUES (?, ?, ?, ?)`
    ).run(courseId, instructorUserId, String(req.body?.role_label || 'Lead Instructor'), req.user!.id);
    return res.status(201).json({ ok: true });
  });

  router.delete('/admin/lms/courses/:id/instructors/:userId', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare('DELETE FROM instructor_course_assignments WHERE course_id = ? AND user_id = ?').run(
      Number(req.params.id),
      Number(req.params.userId)
    );
    return res.json({ ok: true });
  });

  // Admin Enrollment Management (Grant / Activate / Suspend / Expire / Refund)
  router.post('/admin/lms/enrollments', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const userId = Number(req.body?.user_id);
    const courseId = Number(req.body?.course_id);
    if (!userId || !courseId) {
      return res.status(400).json({ error: 'Student and Course are required.' });
    }
    const enrollmentType = ['free', 'paid', 'subscription', 'admin_grant'].includes(String(req.body?.enrollment_type))
      ? (String(req.body.enrollment_type) as 'free' | 'paid' | 'subscription' | 'admin_grant')
      : 'admin_grant';
    const enrollment = enrollStudentInCourse({
      userId,
      courseId,
      enrollmentType,
      status: 'active',
      paymentReference: String(req.body?.payment_reference || 'ADMIN-GRANT'),
      amountPaidInr: Number(req.body?.amount_paid_inr || 0),
      expiresAt: req.body?.expires_at ? String(req.body.expires_at) : null,
      grantedBy: req.user!.id,
      notes: String(req.body?.notes || 'Granted via Admin LMS Console'),
    });
    recomputeCourseProgress(userId, courseId);
    return res.status(201).json({ enrollment });
  });

  router.put('/admin/lms/enrollments/:id', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const status = String(req.body?.status || 'active');
    if (!['active', 'expired', 'suspended', 'completed', 'cancelled', 'refunded'].includes(status)) {
      return res.status(400).json({ error: 'Invalid enrollment status.' });
    }
    const refundStatus = ['none', 'requested', 'processed'].includes(String(req.body?.refund_status))
      ? String(req.body.refund_status)
      : status === 'refunded'
      ? 'processed'
      : 'none';

    db.prepare(
      `UPDATE course_enrollments
       SET status = ?, refund_status = ?, expires_at = COALESCE(?, expires_at),
           cancelled_at = CASE WHEN ? IN ('cancelled', 'refunded') THEN datetime('now') ELSE cancelled_at END,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(status, refundStatus, req.body?.expires_at ?? null, status, id);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'lms.enrollment.updated',
      entityType: 'course_enrollment',
      entityId: id,
      details: `Status -> ${status} (refund: ${refundStatus})`,
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true });
  });

  router.delete('/admin/lms/materials/:id', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    db.prepare('UPDATE study_materials SET is_active = 0 WHERE id = ?').run(Number(req.params.id));
    return res.json({ ok: true });
  });

  router.put('/admin/lms/certificates/:id/revoke', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const reason = String(req.body?.reason || 'Revoked by administrator').trim();
    db.prepare("UPDATE certificates SET revoked_at = datetime('now'), revoke_reason = ? WHERE id = ?").run(reason, id);
    return res.json({ ok: true });
  });

  router.put('/admin/lms/settings', requireGlobalLmsAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const allowedKeys = [
      'lms_allow_self_enroll_free',
      'lms_default_cert_min_percent',
      'lms_cron_reminder_hours',
      'lms_video_security_notice',
    ];
    const upsert = db.prepare(
      `INSERT INTO settings (setting_key, setting_group, setting_value, updated_at)
       VALUES (?, 'lms', ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
    );
    for (const key of allowedKeys) {
      if (req.body && key in req.body) {
        upsert.run(key, String(req.body[key]));
      }
    }
    return res.json({ ok: true });
  });

  return router;
}
