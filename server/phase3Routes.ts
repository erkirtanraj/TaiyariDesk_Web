import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Response } from 'express';
import { getDb, logAudit } from './db.ts';
import {
  buildCourseJsonLd,
  canAccessLesson,
  checkCertificateEligibility,
  clampWatchDeltaSeconds,
  computeAssignmentStatus,
  computeCourseCompletion,
  extractYouTubeEmbedUrl,
  generateCertificateNumber,
  generateCertificatePdf,
  isEnrollmentAccessible,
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
              l.is_mandatory, l.practice_test_id, l.sort_order, l.status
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
    });
    const prog = progressMap.get(Number(l.id));
    const enriched = {
      ...l,
      can_access: access.allowed,
      access_reason: access.reason,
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
    const language = String(req.query.language || 'all').trim();
    const level = String(req.query.level || 'all').trim();
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 24)));
    const offset = (page - 1) * limit;

    const categories = db
      .prepare(
        `SELECT cc.*,
                (SELECT COUNT(*) FROM courses c WHERE c.category_id = cc.id AND c.status = 'published') as course_count
         FROM course_categories cc
         WHERE cc.is_active = 1
         ORDER BY cc.sort_order ASC, cc.id ASC`
      )
      .all();

    const where: string[] = ["c.status = 'published'"];
    const params: Array<string | number> = [];

    if (category && category !== 'all') {
      where.push('cc.slug = ?');
      params.push(category);
    }
    if (type && type !== 'all') {
      where.push('c.course_type = ?');
      params.push(type);
    }
    if (language && language !== 'all') {
      where.push('c.language = ?');
      params.push(language);
    }
    if (level && level !== 'all') {
      where.push('c.level = ?');
      params.push(level);
    }
    if (q) {
      where.push(
        '(LOWER(c.title_en) LIKE ? OR LOWER(c.title_hi) LIKE ? OR LOWER(c.short_description_en) LIKE ? OR LOWER(cc.name_en) LIKE ?)'
      );
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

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
                e.name_en as exam_name_en, e.name_hi as exam_name_hi,
                COALESCE(u.name, ip.name_en, 'TaiyariDesk Faculty') as instructor_name_en,
                COALESCE(ip.name_hi, u.name, 'TaiyariDesk संकाय') as instructor_name_hi,
                (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.status = 'published') as lesson_count,
                (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id AND ce.status IN ('active', 'completed')) as enrolled_count,
                (SELECT COUNT(*) FROM study_materials sm WHERE sm.course_id = c.id AND sm.is_active = 1) as material_count,
                (SELECT COUNT(*) FROM live_classes lc WHERE lc.course_id = c.id AND lc.status IN ('upcoming', 'live')) as live_class_count
         FROM courses c
         INNER JOIN course_categories cc ON cc.id = c.category_id
         LEFT JOIN exams e ON e.id = c.exam_id
         LEFT JOIN users u ON u.id = c.instructor_user_id
         LEFT JOIN instructors ip ON ip.id = c.instructor_profile_id
         WHERE ${whereSql}
         ORDER BY c.is_featured DESC, c.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const enrollmentByCourse = new Map<number, string>();
    if (user) {
      const myEnroll = db
        .prepare('SELECT course_id, status FROM course_enrollments WHERE user_id = ?')
        .all(user.id) as Array<{ course_id: number; status: string }>;
      for (const e of myEnroll) enrollmentByCourse.set(e.course_id, e.status);
    }

    const courses = rows.map((r) => ({
      ...r,
      what_you_learn: parseJsonArray(r.what_you_learn_json),
      prerequisites: parseJsonArray(r.prerequisites_json),
      features: parseJsonArray(r.features_json),
      my_enrollment_status: enrollmentByCourse.get(Number(r.id)) || null,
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
    if (course.status !== 'published' && !canManageSpecificCourse(user, courseId)) {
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

    // Security rule: Never activate paid/subscription access from client requests or redirect URLs
    if (course.course_type !== 'free') {
      return res.status(402).json({
        error:
          'Paid and subscription courses require server-verified payment (Razorpay checkout in Phase 4) or an Administrator enrollment grant. Direct URL/client activation is disabled.',
        requiresPayment: true,
        price_inr: course.price_inr,
        discount_price_inr: course.discount_price_inr,
      });
    }

    const enrollment = enrollStudentInCourse({
      userId: req.user!.id,
      courseId,
      enrollmentType: 'free',
      status: 'active',
      amountPaidInr: 0,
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

    return res.json({
      enrolledCourses,
      continueLearning: enrolledCourses.filter((e) => e.status === 'active' && Number(e.completion_percent || 0) < 100),
      recentLessons,
      upcomingLiveClasses,
      assignments,
      studyMaterials,
      completedCourses,
      certificates,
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
    });

    if (!access.allowed) {
      return res.status(403).json({
        error: 'Enrollment required to access this lesson.',
        code: 'ENROLLMENT_REQUIRED',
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
      accessReason: access.reason,
    });
  });

  // Progress heartbeat & completion endpoint (anti-inflation protected)
  router.post('/student/lessons/:lessonId/progress', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const lessonId = Number(req.params.lessonId);
    const lesson = db
      .prepare('SELECT id, course_id, duration_seconds, is_preview, is_free FROM lessons WHERE id = ?')
      .get(lessonId) as
      | { id: number; course_id: number; duration_seconds: number; is_preview: number; is_free: number }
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

    const reportedDelta = Number(req.body?.delta_seconds || 0);
    const positionSec = Math.max(0, Math.floor(Number(req.body?.watch_position_seconds ?? existing?.watch_position_seconds ?? 0)));
    const markCompleted = Boolean(req.body?.mark_completed);

    const safeDelta = clampWatchDeltaSeconds({
      reportedDeltaSec: reportedDelta,
      lastHeartbeatAtIso: existing?.last_accessed_at || null,
    });

    const newWatched = Number(existing?.watched_seconds || 0) + safeDelta;
    const newMaxPos = Math.max(Number(existing?.max_position_seconds || 0), positionSec);
    const dur = Math.max(60, Number(lesson.duration_seconds || 600));
    const computedPct = markCompleted
      ? 100
      : Math.min(100, Math.max(Number(existing?.completion_percent || 0), Math.round((newMaxPos / dur) * 100)));

    const nextStatus =
      markCompleted || existing?.status === 'completed' || computedPct >= 95 ? 'completed' : 'in_progress';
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
      nextStatus === 'completed' ? 100 : computedPct,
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
    let paidEntitlementIdToIncrement: number | undefined;

    if (!isFree) {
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
      const cleanedB64 = rawFileBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(cleanedB64, 'base64');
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
      fs.writeFileSync(absTarget, buf);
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

    // If linked to a lesson, mark lesson completed upon submission
    if (assignment.lesson_id) {
      const lessonId = Number(assignment.lesson_id);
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
      const ins = db
        .prepare(
          'INSERT INTO course_subjects (course_id, title_en, title_hi, description_en, description_hi, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(courseId, titleEn, titleHi, String(req.body?.description_en || ''), String(req.body?.description_hi || ''), maxOrder + 1);
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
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
          'INSERT INTO course_modules (subject_id, title_en, title_hi, description_en, description_hi, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(subjectId, titleEn, titleHi, String(req.body?.description_en || ''), String(req.body?.description_hi || ''), maxOrder + 1);
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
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
          'INSERT INTO course_chapters (module_id, title_en, title_hi, description_en, description_hi, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .run(moduleId, titleEn, titleHi, String(req.body?.description_en || ''), String(req.body?.description_hi || ''), maxOrder + 1);
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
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

      const lessonType = String(req.body?.lesson_type || 'video').trim();
      const slugBase = sanitizeSlug(titleEn) || 'lesson';
      const slug = `${slugBase}-${crypto.randomBytes(2).toString('hex')}`;
      const durationSeconds = Math.max(60, Number(req.body?.duration_seconds || 600));
      const isPreview = req.body?.is_preview ? 1 : 0;
      const isFree = req.body?.is_free ? 1 : 0;
      const isMandatory = req.body?.is_mandatory === false ? 0 : 1;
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
            summary_en, summary_hi, content_en, content_hi, duration_seconds,
            is_preview, is_free, is_mandatory, practice_test_id, external_url, sort_order, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')`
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
          durationSeconds,
          isPreview,
          isFree,
          isMandatory,
          practiceTestId,
          externalUrl,
          maxOrder + 1
        );

      const lessonId = Number(ins.lastInsertRowid);
      if ((lessonType === 'video' || lessonType === 'youtube') && externalUrl) {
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
        const cleaned = rawBase64.replace(/^data:[^;]+;base64,/, '');
        pdfBuffer = Buffer.from(cleaned, 'base64');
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
      fs.writeFileSync(absTarget, pdfBuffer);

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
    const priceInr = courseType === 'free' ? 0 : Math.max(0, Number(req.body?.price_inr || 0));
    const discountInr = courseType === 'free' ? 0 : Math.max(0, Number(req.body?.discount_price_inr || 0));
    const status = ['draft', 'published', 'archived'].includes(String(req.body?.status))
      ? String(req.body.status)
      : 'published';

    const rawThumb = String(req.body?.thumbnail_url || '').trim();
    const thumbnailUrl = rawThumb && (rawThumb.startsWith('/') || /^https?:\/\//i.test(rawThumb)) ? rawThumb.slice(0, 400) : '';

    const ins = db
      .prepare(
        `INSERT INTO courses (
          category_id, exam_id, instructor_user_id, slug, course_code,
          title_en, title_hi, short_description_en, short_description_hi,
          description_en, description_hi, course_type, price_inr, discount_price_inr,
          duration_label, language, level, what_you_learn_json, prerequisites_json, features_json,
          starts_at, ends_at, status, is_featured, certificate_enabled, min_completion_percent,
          thumbnail_url, seo_title, seo_description, seo_keywords
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        categoryId,
        req.body?.exam_id ? Number(req.body.exam_id) : null,
        req.body?.instructor_user_id ? Number(req.body.instructor_user_id) : null,
        slug,
        String(req.body?.course_code || 'TDLMS').toUpperCase().slice(0, 8),
        titleEn,
        titleHi,
        String(req.body?.short_description_en || ''),
        String(req.body?.short_description_hi || ''),
        String(req.body?.description_en || ''),
        String(req.body?.description_hi || ''),
        courseType,
        priceInr,
        discountInr,
        String(req.body?.duration_label || '12 Weeks'),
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

    const status = ['draft', 'published', 'archived'].includes(String(req.body?.status))
      ? String(req.body.status)
      : String(existing.status);
    const isFeatured = req.body?.is_featured !== undefined ? (req.body.is_featured ? 1 : 0) : Number(existing.is_featured);
    let nextThumb = String(existing.thumbnail_url || '');
    if (req.body?.thumbnail_url !== undefined) {
      const rawThumb = String(req.body.thumbnail_url || '').trim();
      nextThumb = rawThumb && (rawThumb.startsWith('/') || /^https?:\/\//i.test(rawThumb)) ? rawThumb.slice(0, 400) : '';
    }

    db.prepare(
      `UPDATE courses
       SET title_en = ?, title_hi = ?, status = ?, is_featured = ?,
           price_inr = ?, discount_price_inr = ?, thumbnail_url = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      String(req.body?.title_en || existing.title_en),
      String(req.body?.title_hi || existing.title_hi),
      status,
      isFeatured,
      req.body?.price_inr !== undefined ? Number(req.body.price_inr) : Number(existing.price_inr),
      req.body?.discount_price_inr !== undefined ? Number(req.body.discount_price_inr) : Number(existing.discount_price_inr),
      nextThumb,
      id
    );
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
