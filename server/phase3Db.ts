import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { extractYouTubeEmbedUrl, generateStudyNotePdf } from './lmsEngine.ts';

export const PRIVATE_VAULT_ROOT = path.resolve(process.cwd(), 'private_storage');
export const PRIVATE_MATERIALS_DIR = path.join(PRIVATE_VAULT_ROOT, 'materials');
export const PRIVATE_ASSIGNMENTS_DIR = path.join(PRIVATE_VAULT_ROOT, 'assignments');

export function ensurePrivateVaultDirs(): void {
  fs.mkdirSync(PRIVATE_MATERIALS_DIR, { recursive: true });
  fs.mkdirSync(PRIVATE_ASSIGNMENTS_DIR, { recursive: true });
}

export function initializePhase3Schema(db: DatabaseSync): void {
  ensurePrivateVaultDirs();

  db.exec(`
    CREATE TABLE IF NOT EXISTS course_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_category_id INTEGER DEFAULT NULL,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (exam_category_id) REFERENCES exam_categories(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      exam_id INTEGER DEFAULT NULL,
      instructor_profile_id INTEGER DEFAULT NULL,
      instructor_user_id INTEGER DEFAULT NULL,
      slug TEXT NOT NULL UNIQUE,
      course_code TEXT NOT NULL DEFAULT 'TDLMS',
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      short_description_en TEXT DEFAULT '',
      short_description_hi TEXT DEFAULT '',
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      banner_url TEXT DEFAULT '',
      course_type TEXT NOT NULL DEFAULT 'free',
      course_format TEXT NOT NULL DEFAULT 'recorded',
      price_inr REAL NOT NULL DEFAULT 0,
      discount_price_inr REAL NOT NULL DEFAULT 0,
      duration_label TEXT DEFAULT '12 Weeks',
      validity_days INTEGER DEFAULT NULL,
      enrollment_capacity INTEGER DEFAULT NULL,
      scheduled_publish_at TEXT DEFAULT NULL,
      language TEXT NOT NULL DEFAULT 'bilingual',
      level TEXT NOT NULL DEFAULT 'Beginner',
      what_you_learn_json TEXT DEFAULT '[]',
      prerequisites_json TEXT DEFAULT '[]',
      features_json TEXT DEFAULT '[]',
      starts_at TEXT DEFAULT NULL,
      ends_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      is_featured INTEGER NOT NULL DEFAULT 0,
      certificate_enabled INTEGER NOT NULL DEFAULT 1,
      min_completion_percent INTEGER NOT NULL DEFAULT 100,
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      seo_keywords TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES course_categories(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL,
      FOREIGN KEY (instructor_profile_id) REFERENCES instructors(id) ON DELETE SET NULL,
      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS course_translations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      locale TEXT NOT NULL,
      title TEXT NOT NULL,
      short_description TEXT DEFAULT '',
      description TEXT DEFAULT '',
      seo_title TEXT DEFAULT '',
      seo_description TEXT DEFAULT '',
      seo_keywords TEXT DEFAULT '',
      UNIQUE(course_id, locale),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_subject_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 1,
      UNIQUE(course_id, subject_id),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      canonical_subject_id INTEGER DEFAULT NULL,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_modules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      module_number INTEGER NOT NULL DEFAULT 1,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      estimated_minutes INTEGER NOT NULL DEFAULT 60,
      learning_objectives_json TEXT DEFAULT '[]',
      prerequisites_text TEXT DEFAULT '',
      is_free_preview INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'published',
      sort_order INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (subject_id) REFERENCES course_subjects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      module_id INTEGER NOT NULL,
      chapter_number INTEGER NOT NULL DEFAULT 1,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      estimated_minutes INTEGER NOT NULL DEFAULT 30,
      learning_objectives_json TEXT DEFAULT '[]',
      is_free_preview INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'published',
      sort_order INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chapter_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      slug TEXT NOT NULL,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      lesson_type TEXT NOT NULL DEFAULT 'video',
      summary_en TEXT DEFAULT '',
      summary_hi TEXT DEFAULT '',
      content_en TEXT DEFAULT '',
      content_hi TEXT DEFAULT '',
      notes_en TEXT DEFAULT '',
      notes_hi TEXT DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 600,
      is_preview INTEGER NOT NULL DEFAULT 0,
      is_free INTEGER NOT NULL DEFAULT 0,
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      allow_download INTEGER NOT NULL DEFAULT 0,
      completion_rule TEXT NOT NULL DEFAULT 'view_or_complete',
      drip_release_at TEXT DEFAULT NULL,
      practice_test_id INTEGER DEFAULT NULL,
      external_url TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'published',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(course_id, slug),
      FOREIGN KEY (chapter_id) REFERENCES course_chapters(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (practice_test_id) REFERENCES tests(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_translations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL,
      locale TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT DEFAULT '',
      content TEXT DEFAULT '',
      UNIQUE(lesson_id, locale),
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS lesson_videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL UNIQUE,
      provider TEXT NOT NULL DEFAULT 'youtube',
      video_url TEXT NOT NULL,
      embed_url TEXT DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 600,
      thumbnail_url TEXT DEFAULT '',
      security_note TEXT DEFAULT 'Protected by TaiyariDesk enrollment verification. External YouTube embeds do not provide hardware DRM.',
      allow_preview INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS study_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER DEFAULT NULL,
      exam_id INTEGER DEFAULT NULL,
      category_id INTEGER DEFAULT NULL,
      subject_name TEXT DEFAULT '',
      chapter_name TEXT DEFAULT '',
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      access_type TEXT NOT NULL DEFAULT 'enrolled',
      file_name TEXT NOT NULL,
      stored_key TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      download_count INTEGER NOT NULL DEFAULT 0,
      uploaded_by INTEGER DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL,
      FOREIGN KEY (category_id) REFERENCES material_categories(id) ON DELETE SET NULL,
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lesson_id INTEGER NOT NULL,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      material_id INTEGER DEFAULT NULL,
      external_url TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS material_download_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_id INTEGER NOT NULL,
      user_id INTEGER DEFAULT NULL,
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      downloaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS instructor_course_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role_label TEXT NOT NULL DEFAULT 'Lead Instructor',
      assigned_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(course_id, user_id),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS course_enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      enrollment_type TEXT NOT NULL DEFAULT 'free',
      status TEXT NOT NULL DEFAULT 'active',
      payment_reference TEXT DEFAULT '',
      amount_paid_inr REAL NOT NULL DEFAULT 0,
      enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
      starts_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT DEFAULT NULL,
      completed_at TEXT DEFAULT NULL,
      cancelled_at TEXT DEFAULT NULL,
      refund_status TEXT NOT NULL DEFAULT 'none',
      notes TEXT DEFAULT '',
      granted_by INTEGER DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, course_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS lesson_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      lesson_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'not_started',
      watch_position_seconds INTEGER NOT NULL DEFAULT 0,
      watched_seconds INTEGER NOT NULL DEFAULT 0,
      max_position_seconds INTEGER NOT NULL DEFAULT 0,
      completion_percent REAL NOT NULL DEFAULT 0,
      started_at TEXT DEFAULT NULL,
      last_accessed_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT DEFAULT NULL,
      UNIQUE(user_id, lesson_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      total_lessons INTEGER NOT NULL DEFAULT 0,
      completed_lessons INTEGER NOT NULL DEFAULT 0,
      required_lessons INTEGER NOT NULL DEFAULT 0,
      completed_required_lessons INTEGER NOT NULL DEFAULT 0,
      completion_percent REAL NOT NULL DEFAULT 0,
      total_study_seconds INTEGER NOT NULL DEFAULT 0,
      last_lesson_id INTEGER DEFAULT NULL,
      last_accessed_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT DEFAULT NULL,
      UNIQUE(user_id, course_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (last_lesson_id) REFERENCES lessons(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      lesson_id INTEGER DEFAULT NULL,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      instructions_en TEXT NOT NULL,
      instructions_hi TEXT DEFAULT '',
      max_marks REAL NOT NULL DEFAULT 20,
      passing_marks REAL NOT NULL DEFAULT 8,
      due_at TEXT DEFAULT NULL,
      allow_late INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS assignment_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assignment_id INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      stored_key TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assignment_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      assignment_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      submission_text TEXT DEFAULT '',
      file_name TEXT DEFAULT '',
      stored_key TEXT DEFAULT '',
      mime_type TEXT DEFAULT '',
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'submitted',
      submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS assignment_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      submission_id INTEGER NOT NULL UNIQUE,
      instructor_user_id INTEGER NOT NULL,
      marks_awarded REAL NOT NULL DEFAULT 0,
      grade_label TEXT DEFAULT '',
      feedback_text TEXT DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (submission_id) REFERENCES assignment_submissions(id) ON DELETE CASCADE,
      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS live_classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      instructor_user_id INTEGER DEFAULT NULL,
      instructor_name TEXT DEFAULT '',
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      scheduled_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      meeting_url TEXT NOT NULL,
      recording_url TEXT DEFAULT '',
      language TEXT NOT NULL DEFAULT 'bilingual',
      status TEXT NOT NULL DEFAULT 'upcoming',
      reminder_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS certificate_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      header_text TEXT NOT NULL,
      subtitle_text TEXT NOT NULL,
      signature_name TEXT NOT NULL,
      signature_title TEXT NOT NULL,
      accent_color TEXT NOT NULL DEFAULT '#1d4ed8',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      certificate_number TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      template_id INTEGER DEFAULT NULL,
      student_name_snapshot TEXT NOT NULL,
      course_title_snapshot TEXT NOT NULL,
      completion_percent REAL NOT NULL DEFAULT 100,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT DEFAULT NULL,
      revoke_reason TEXT DEFAULT '',
      UNIQUE(user_id, course_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_courses_status_featured ON courses(status, is_featured);
    CREATE INDEX IF NOT EXISTS idx_courses_category ON courses(category_id);
    CREATE INDEX IF NOT EXISTS idx_course_subjects_order ON course_subjects(course_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_course_modules_order ON course_modules(subject_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_course_chapters_order ON course_chapters(module_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_lessons_chapter_order ON lessons(chapter_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_lessons_course ON lessons(course_id, status);
    CREATE INDEX IF NOT EXISTS idx_enrollments_user_status ON course_enrollments(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_enrollments_course_status ON course_enrollments(course_id, status);
    CREATE INDEX IF NOT EXISTS idx_lesson_progress_user_course ON lesson_progress(user_id, course_id);
    CREATE INDEX IF NOT EXISTS idx_course_progress_user ON course_progress(user_id, last_accessed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_materials_course ON study_materials(course_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_material_logs_mat ON material_download_logs(material_id, downloaded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_assignments_course ON assignments(course_id, due_at);
    CREATE INDEX IF NOT EXISTS idx_submissions_assign_user ON assignment_submissions(assignment_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_live_classes_course_date ON live_classes(course_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_certificates_number ON certificates(certificate_number);

    CREATE TABLE IF NOT EXISTS course_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      rating INTEGER NOT NULL DEFAULT 5,
      title TEXT DEFAULT '',
      comment TEXT DEFAULT '',
      is_approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(course_id, user_id),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      author_user_id INTEGER DEFAULT NULL,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      body_en TEXT NOT NULL,
      body_hi TEXT DEFAULT '',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS student_bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      item_type TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, item_type, item_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      lesson_id INTEGER DEFAULT NULL,
      user_id INTEGER NOT NULL,
      question_text TEXT NOT NULL,
      answer_text TEXT DEFAULT '',
      answered_by INTEGER DEFAULT NULL,
      answered_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (answered_by) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  // Idempotent column migrations for existing Phase 3 LMS databases
  const ensureCol = (table: string, col: string, def: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    }
  };
  ensureCol('courses', 'course_format', "TEXT NOT NULL DEFAULT 'recorded'");
  ensureCol('courses', 'validity_days', 'INTEGER DEFAULT NULL');
  ensureCol('courses', 'enrollment_capacity', 'INTEGER DEFAULT NULL');
  ensureCol('courses', 'scheduled_publish_at', 'TEXT DEFAULT NULL');
  ensureCol('course_subjects', 'canonical_subject_id', 'INTEGER DEFAULT NULL');
  ensureCol('course_modules', 'module_number', 'INTEGER NOT NULL DEFAULT 1');
  ensureCol('course_modules', 'thumbnail_url', "TEXT DEFAULT ''");
  ensureCol('course_modules', 'estimated_minutes', 'INTEGER NOT NULL DEFAULT 60');
  ensureCol('course_modules', 'learning_objectives_json', "TEXT DEFAULT '[]'");
  ensureCol('course_modules', 'prerequisites_text', "TEXT DEFAULT ''");
  ensureCol('course_modules', 'is_free_preview', 'INTEGER NOT NULL DEFAULT 0');
  ensureCol('course_modules', 'status', "TEXT NOT NULL DEFAULT 'published'");
  ensureCol('course_chapters', 'chapter_number', 'INTEGER NOT NULL DEFAULT 1');
  ensureCol('course_chapters', 'thumbnail_url', "TEXT DEFAULT ''");
  ensureCol('course_chapters', 'estimated_minutes', 'INTEGER NOT NULL DEFAULT 30');
  ensureCol('course_chapters', 'learning_objectives_json', "TEXT DEFAULT '[]'");
  ensureCol('course_chapters', 'is_free_preview', 'INTEGER NOT NULL DEFAULT 0');
  ensureCol('course_chapters', 'status', "TEXT NOT NULL DEFAULT 'published'");
  ensureCol('lessons', 'allow_download', 'INTEGER NOT NULL DEFAULT 0');
  ensureCol('lessons', 'completion_rule', "TEXT NOT NULL DEFAULT 'view_or_complete'");
  ensureCol('lessons', 'drip_release_at', 'TEXT DEFAULT NULL');
  ensureCol('lessons', 'notes_en', "TEXT DEFAULT ''");
  ensureCol('lessons', 'notes_hi', "TEXT DEFAULT ''");
}

function writeSeededPrivatePdf(fileKey: string, title: string, examLabel: string, subjectLabel: string, keyPoints: string[]): number {
  const fullPath = path.join(PRIVATE_VAULT_ROOT, fileKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  const pdfBuf = generateStudyNotePdf({ title, examLabel, subjectLabel, keyPoints });
  fs.writeFileSync(fullPath, pdfBuf);
  return pdfBuf.length;
}

export function seedPhase3Database(db: DatabaseSync): void {
  // 1. Additive LMS Permissions (idempotent, never removes Phase 1/2 permissions)
  const additivePerms: Array<[string, string, string, string]> = [
    ['lms.instructor', 'LMS', 'Access Scoped Instructor Course Workspace', 'शिक्षक कोर्स कार्यक्षेत्र एक्सेस करें'],
    ['enrollments.manage', 'LMS', 'Manage Student Course Enrollments', 'छात्र कोर्स नामांकन प्रबंधित करें'],
    ['certificates.manage', 'LMS', 'Manage Certificates & Templates', 'प्रमाणपत्र और टेम्पलेट प्रबंधित करें'],
  ];
  const insertPerm = db.prepare(
    'INSERT OR IGNORE INTO permissions (slug, module, label_en, label_hi) VALUES (?, ?, ?, ?)'
  );
  for (const p of additivePerms) insertPerm.run(...p);

  const roleMap = new Map<string, number>();
  for (const r of db.prepare('SELECT id, slug FROM roles').all() as Array<{ id: number; slug: string }>) {
    roleMap.set(r.slug, r.id);
  }
  const permMap = new Map<string, number>();
  for (const p of db.prepare('SELECT id, slug FROM permissions').all() as Array<{ id: number; slug: string }>) {
    permMap.set(p.slug, p.id);
  }
  const assignPerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');

  const lmsRoleGrants: Record<string, string[]> = {
    super_admin: ['courses.manage', 'lms.instructor', 'enrollments.manage', 'certificates.manage'],
    admin: ['courses.manage', 'enrollments.manage', 'certificates.manage'],
    instructor: ['lms.instructor', 'courses.manage'],
  };
  for (const [roleSlug, perms] of Object.entries(lmsRoleGrants)) {
    const rId = roleMap.get(roleSlug);
    if (!rId) continue;
    for (const pSlug of perms) {
      const pId = permMap.get(pSlug);
      if (pId) assignPerm.run(rId, pId);
    }
  }

  // 2. Additive LMS Settings
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (setting_key, setting_group, setting_value) VALUES (?, ?, ?)'
  );
  const lmsSettings: Array<[string, string, string]> = [
    ['lms_allow_self_enroll_free', 'lms', '1'],
    ['lms_default_cert_min_percent', 'lms', '100'],
    ['lms_cron_reminder_hours', 'lms', '24'],
    ['lms_video_security_notice', 'lms', 'Videos use authenticated enrollment checks with YouTube privacy-enhanced embeds or external live URLs. Unlisted YouTube streams are not hardware DRM.'],
  ];
  for (const s of lmsSettings) insertSetting.run(...s);

  // 3. Seed Material Categories
  const matCatCount = (db.prepare('SELECT COUNT(*) as c FROM material_categories').get() as { c: number }).c;
  if (matCatCount === 0) {
    const insMc = db.prepare('INSERT INTO material_categories (slug, name_en, name_hi, sort_order) VALUES (?, ?, ?, ?)');
    const cats: Array<[string, string, string, number]> = [
      ['chapter-notes', 'Chapter-wise PDF Notes', 'अध्याय-वार पीडीएफ नोट्स', 1],
      ['pyq-papers', 'Previous Year Papers (PYQ)', 'विगत वर्ष के प्रश्न पत्र', 2],
      ['formula-sheets', 'Formula & Revision Sheets', 'सूत्र एवं रिवीज़न शीट', 3],
      ['worksheets', 'Practice Worksheets', 'अभ्यास वर्कशीट', 4],
    ];
    for (const c of cats) insMc.run(...c);
  }

  // 4. Seed Certificate Templates
  const tmplCount = (db.prepare('SELECT COUNT(*) as c FROM certificate_templates').get() as { c: number }).c;
  if (tmplCount === 0) {
    db.prepare(`
      INSERT INTO certificate_templates (slug, name, header_text, subtitle_text, signature_name, signature_title, accent_color, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'taiyaridesk-classic',
      'TaiyariDesk Official Completion Certificate',
      'TAIYARIDESK  |  LEARN . PREPARE . SUCCEED',
      'CERTIFICATE OF COURSE COMPLETION',
      'Dr. Rajesh Kumar Verma',
      'Academic Director, TaiyariDesk (taiyaridesk.in)',
      '#1d4ed8',
      1
    );
    db.prepare(`
      INSERT INTO certificate_templates (slug, name, header_text, subtitle_text, signature_name, signature_title, accent_color, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'taiyaridesk-merit',
      'TaiyariDesk Honours & Merit Distinction',
      'TAIYARIDESK ACADEMIC COUNCIL  |  HONOURS EDITION',
      'CERTIFICATE OF MERIT & MASTERY',
      'Prof. Sunita Mishra',
      'Dean of Competitive Examinations, TaiyariDesk',
      '#0f172a',
      0
    );
  }

  // 5. Seed Course Categories
  const ccCount = (db.prepare('SELECT COUNT(*) as c FROM course_categories').get() as { c: number }).c;
  if (ccCount === 0) {
    const examCatRows = db.prepare('SELECT id, slug FROM exam_categories').all() as Array<{ id: number; slug: string }>;
    const examCatMap = new Map(examCatRows.map((r) => [r.slug, r.id]));
    const insCat = db.prepare(`
      INSERT INTO course_categories (exam_category_id, slug, name_en, name_hi, description_en, description_hi, sort_order, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const courseCats: Array<[string | null, string, string, string, string, string, number]> = [
      ['ssc', 'ssc', 'SSC Coaching', 'एसएससी कोचिंग', 'SSC CGL, CHSL, MTS, GD & CPO structured bilingual courses.', 'एसएससी सीजीएल, सीएचएसएल, एमटीएस और जीडी द्विभाषी बैच।', 1],
      ['railway', 'railway', 'Railway (RRB)', 'रेलवे (RRB)', 'RRB NTPC, Group D, ALP & Technician online coaching batches.', 'आरआरबी एनटीपीसी, ग्रुप डी और एएलपी ऑनलाइन कोचिंग।', 2],
      ['teaching', 'ctet-jtet', 'CTET & JTET', 'सीटीईटी और जेटीईटी', 'Child Development, Pedagogy & NCERT Paper I/II batches.', 'बाल विकास, शिक्षाशास्त्र और एनसीईआरटी पेपर I/II बैच।', 3],
      ['jharkhand', 'jssc-jpsc', 'JSSC & JPSC', 'जेएसएससी और जेपीएससी', 'Jharkhand state civil services, CGL & special GK courses.', 'झारखंड सिविल सेवा, सीजीएल और झारखंड विशेष जीके कोर्स।', 4],
      ['other', 'banking', 'Banking (IBPS/SBI)', 'बैंकिंग (IBPS/SBI)', 'Prelims & Mains quantitative, reasoning & banking awareness.', 'प्रीलिम्स और मेन्स गणित, रीजनिंग एवं बैंकिंग जागरूकता।', 5],
      ['other', 'state-govt', 'State Government Exams', 'राज्य सरकारी परीक्षाएं', 'State PSC, Secretariat and clerical recruitment coaching.', 'राज्य पीएससी और सचिवालय भर्ती ऑनलाइन बैच।', 6],
      ['other', 'police-defence', 'Police & Defence', 'पुलिस एवं रक्षा परीक्षा', 'SI, Constable, CDS, NDA & CAPF structured courses.', 'दरोगा, सिपाही, सीडीएस और एनडीए कोचिंग।', 7],
      ['other', 'other-competitive', 'Other Competitive Exams', 'अन्य प्रतियोगी परीक्षाएं', 'General awareness, static GK and current affairs bootcamps.', 'सामान्य ज्ञान, स्टैटिक जीके और समसामयिकी कोर्स।', 8],
    ];
    for (const c of courseCats) {
      insCat.run(c[0] ? (examCatMap.get(c[0]) ?? null) : null, c[1], c[2], c[3], c[4], c[5], c[6]);
    }
  }

  // 6. Seed Full Bilingual Courses, 5-Level Hierarchy, Protected PDFs, Assignments & Live Classes
  const courseCount = (db.prepare('SELECT COUNT(*) as c FROM courses').get() as { c: number }).c;
  if (courseCount > 0) {
    return;
  }

  const ccMap = new Map(
    (db.prepare('SELECT id, slug FROM course_categories').all() as Array<{ id: number; slug: string }>).map((r) => [r.slug, r.id])
  );
  const examMap = new Map(
    (db.prepare('SELECT id, slug FROM exams').all() as Array<{ id: number; slug: string }>).map((r) => [r.slug, r.id])
  );
  const matCatMap = new Map(
    (db.prepare('SELECT id, slug FROM material_categories').all() as Array<{ id: number; slug: string }>).map((r) => [r.slug, r.id])
  );
  const instructorProfiles = db.prepare('SELECT id, name_en FROM instructors ORDER BY sort_order ASC, id ASC').all() as Array<{
    id: number;
    name_en: string;
  }>;
  const phase2Tests = db.prepare('SELECT id, slug FROM tests').all() as Array<{ id: number; slug: string }>;
  const testBySlug = new Map(phase2Tests.map((t) => [t.slug, t.id]));
  const firstTestId = phase2Tests[0]?.id ?? null;

  const insCourse = db.prepare(`
    INSERT INTO courses (
      category_id, exam_id, instructor_profile_id, slug, course_code,
      title_en, title_hi, short_description_en, short_description_hi,
      description_en, description_hi, thumbnail_url, banner_url,
      course_type, price_inr, discount_price_inr, duration_label,
      language, level, what_you_learn_json, prerequisites_json, features_json,
      starts_at, ends_at, status, is_featured, certificate_enabled, min_completion_percent,
      seo_title, seo_description, seo_keywords
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, 1, 100, ?, ?, ?)
  `);

  const insCourseTr = db.prepare(`
    INSERT OR IGNORE INTO course_translations (course_id, locale, title, short_description, description, seo_title, seo_description, seo_keywords)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insSubj = db.prepare(`
    INSERT INTO course_subjects (course_id, title_en, title_hi, description_en, description_hi, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insMod = db.prepare(`
    INSERT INTO course_modules (subject_id, title_en, title_hi, description_en, description_hi, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insChap = db.prepare(`
    INSERT INTO course_chapters (module_id, title_en, title_hi, description_en, description_hi, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insLesson = db.prepare(`
    INSERT INTO lessons (
      chapter_id, course_id, slug, title_en, title_hi, lesson_type,
      summary_en, summary_hi, content_en, content_hi, duration_seconds,
      is_preview, is_free, is_mandatory, practice_test_id, external_url, sort_order, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published')
  `);
  const insLessonTr = db.prepare(`
    INSERT OR IGNORE INTO lesson_translations (lesson_id, locale, title, summary, content)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insVideo = db.prepare(`
    INSERT INTO lesson_videos (lesson_id, provider, video_url, embed_url, duration_seconds, allow_preview)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insMat = db.prepare(`
    INSERT INTO study_materials (
      course_id, exam_id, category_id, subject_name, chapter_name,
      title_en, title_hi, description_en, description_hi,
      access_type, file_name, stored_key, mime_type, file_size_bytes, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'application/pdf', ?, 1)
  `);
  const insAttach = db.prepare(`
    INSERT INTO lesson_attachments (lesson_id, title_en, title_hi, material_id, external_url, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insAssign = db.prepare(`
    INSERT INTO assignments (
      course_id, lesson_id, title_en, title_hi, instructions_en, instructions_hi,
      max_marks, passing_marks, due_at, allow_late, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'published')
  `);
  const insLive = db.prepare(`
    INSERT INTO live_classes (
      course_id, instructor_name, title_en, title_hi, description_en, description_hi,
      scheduled_date, start_time, end_time, meeting_url, recording_url, language, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // ---- COURSE 1: SSC CGL 2027 Free Starter Foundation (4 mandatory lessons -> fast completion & certificate testing) ----
  const c1Res = insCourse.run(
    ccMap.get('ssc')!,
    examMap.get('ssc-cgl') ?? null,
    instructorProfiles[0]?.id ?? null,
    'ssc-cgl-2027-foundation-starter',
    'SSCCGL',
    'SSC CGL 2027 Foundation Starter Batch',
    'एसएससी सीजीएल 2027 फाउंडेशन स्टार्टर बैच',
    'Complete bilingual Quantitative Aptitude & Reasoning starter course with video lectures, protected PDF handbooks, assignments, and live CBT mock practice.',
    'वीडियो लेक्चर, सुरक्षित पीडीएफ नोट्स, असाइनमेंट और सीबीटी मॉक टेस्ट के साथ संपूर्ण द्विभाषी एसएससी सीजीएल स्टार्टर कोर्स।',
    'Designed for SSC CGL Tier I & II aspirants who want disciplined concept clarity from Day 1. Covers high-weightage Arithmetic shortcuts, Syllogism & Number Series reasoning frameworks, downloadable bilingual formula sheets, and direct practice inside the TaiyariDesk CBT Mock Engine.',
    'यह कोर्स एसएससी सीजीएल टियर I और II के अभ्यर्थियों के लिए पहले दिन से मजबूत अवधारणा बनाने हेतु तैयार किया गया है। इसमें अंकगणित शॉर्टकट्स, रीजनिंग फ्रेमवर्क, सुरक्षित पीडीएफ फॉर्मूला शीट और सीबीटी अभ्यास टेस्ट शामिल हैं।',
    '',
    '',
    'free',
    0,
    0,
    '8 Weeks · Self-Paced + Live',
    'bilingual',
    'Beginner',
    JSON.stringify([
      'Master Percentage, Ratio & Profit-Loss shortcuts used in 45% of Tier I Quant',
      'Solve Syllogism & Coding-Decoding under 35 seconds with zero negative marking',
      'Download structured chapter-wise bilingual PDF revision sheets',
      'Benchmark readiness with integrated Phase 2 All-India CBT Mock Tests',
    ]),
    JSON.stringify([
      'Basic Class 10 Mathematics familiarity',
      'Consistent 90-minute daily study schedule',
    ]),
    JSON.stringify([
      'Bilingual Hindi & English Content',
      'Protected Chapter PDF Handbooks',
      'Integrated Phase 2 CBT Practice Test',
      'Verified PDF Completion Certificate',
    ]),
    '2026-12-01',
    '2027-06-30',
    1,
    'SSC CGL 2027 Foundation Starter Course (Free) | TaiyariDesk',
    'Join the free bilingual SSC CGL 2027 Foundation course on TaiyariDesk with video lectures, protected PDF notes, assignments, and CBT mock tests.',
    'SSC CGL 2027 course, free SSC coaching, bilingual SSC CGL notes, TaiyariDesk LMS'
  );
  const c1Id = Number(c1Res.lastInsertRowid);
  insCourseTr.run(c1Id, 'en', 'SSC CGL 2027 Foundation Starter Batch', 'Complete bilingual Quant & Reasoning starter track.', 'Full SSC CGL starter batch.', 'SSC CGL 2027 Foundation | TaiyariDesk', 'Free bilingual SSC CGL coaching.', 'SSC CGL, Quant, Reasoning');
  insCourseTr.run(c1Id, 'hi', 'एसएससी सीजीएल 2027 फाउंडेशन स्टार्टर बैच', 'संपूर्ण द्विभाषी गणित एवं रीजनिंग बैच।', 'एसएससी सीजीएल टियर I व II तैयारी कोर्स।', 'एसएससी सीजीएल 2027 कोर्स | TaiyariDesk', 'निःशुल्क द्विभाषी एसएससी सीजीएल कोचिंग।', 'एसएससी सीजीएल, गणित, रीजनिंग');

  // Seed private PDF for Course 1
  const pdf1Key = 'materials/ssc-cgl-quant-percentage-handbook.pdf';
  const pdf1Size = writeSeededPrivatePdf(
    pdf1Key,
    'SSC CGL Quantitative Aptitude: Percentage & Ratio Formula Handbook',
    'SSC CGL Tier I & II',
    'Quantitative Aptitude',
    [
      'Fraction-to-Percentage Mastery: 1/6 = 16.67%, 1/7 = 14.28%, 1/8 = 12.5%, 1/12 = 8.33%.',
      'Successive Percentage Change Formula: Net % = x + y + (xy / 100).',
      'Price-Consumption Invariance: If price rises by R%, reduce consumption by [R / (100 + R)] x 100%.',
      'Ratio Compounding: Combine A:B and B:C via LCM alignment to avoid fraction arithmetic.',
      'Mixture & Alligation Rule: Mean quantity splits inversely to deviation from component values.',
      'Previous Year Weightage: 5-7 questions per Tier I paper come directly from Percentage, Ratio & Profit-Loss.',
    ]
  );
  const m1Id = Number(
    insMat.run(
      c1Id,
      examMap.get('ssc-cgl') ?? null,
      matCatMap.get('formula-sheets') ?? null,
      'Quantitative Aptitude',
      'Percentage & Ratio',
      'SSC CGL Percentage & Ratio Formula Handbook (PDF)',
      'एसएससी सीजीएल प्रतिशत एवं अनुपात सूत्र पुस्तिका (पीडीएफ)',
      'High-yield fraction conversions, successive percentage formulas, and solved SSC PYQ patterns.',
      'प्रतिशत रूपांतरण, क्रमिक प्रतिशत सूत्र और विगत वर्ष के हल किए गए पैटर्न।',
      'enrolled',
      'SSC-CGL-Percentage-Ratio-Handbook.pdf',
      pdf1Key,
      pdf1Size
    ).lastInsertRowid
  );

  // 5-Level Hierarchy for Course 1: Course -> Subject -> Module -> Chapter -> 4 Lessons
  const c1Subj1 = Number(insSubj.run(c1Id, 'Quantitative Aptitude', 'मात्रात्मक अभिरुचि (गणित)', 'Core arithmetic and speed calculation foundation.', 'अंकगणित और तीव्र गणना की मूलभूत नींव।', 1).lastInsertRowid);
  const c1Mod1 = Number(insMod.run(c1Subj1, 'Module 1: Arithmetic Foundations', 'मॉड्यूल 1: अंकगणित आधार', 'Percentage, Ratio and exam-speed calculation methods.', 'प्रतिशत, अनुपात और परीक्षा गति विधियां।', 1).lastInsertRowid);
  const c1Chap1 = Number(insChap.run(c1Mod1, 'Chapter 1: Percentage & Fraction Mastery', 'अध्याय 1: प्रतिशत एवं भिन्न दक्षता', 'Fast fraction conversions and successive change tricks.', 'त्वरित भिन्न रूपांतरण और क्रमिक परिवर्तन नियम।', 1).lastInsertRowid);

  const l1Url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
  const c1L1 = Number(
    insLesson.run(
      c1Chap1,
      c1Id,
      'ssc-percentage-video-lecture',
      'Video Lecture: Percentage Fraction Ratios & Exam Shortcuts',
      'वीडियो लेक्चर: प्रतिशत भिन्न अनुपात और परीक्षा शॉर्टकट्स',
      'youtube',
      'Learn how toppers convert complex percentages into single-step mental fractions in SSC CGL.',
      'सीखें कि टॉपर्स एसएससी सीजीएल में जटिल प्रतिशत को एक-चरण भिन्नों में कैसे बदलते हैं।',
      'In this introductory session we cover the 15 essential fraction equivalents (1/2 to 1/16), successive percentage increase/decrease, and expenditure-invariance shortcuts with 2024-2026 Tier I examples.',
      'इस परिचयात्मक सत्र में हम 15 आवश्यक भिन्न समकक्ष, क्रमिक प्रतिशत वृद्धि/कमी और व्यय-स्थिरता शॉर्टकट्स को 2024-2026 टियर I उदाहरणों के साथ सीखेंगे।',
      780,
      1,
      1,
      1,
      null,
      l1Url,
      1
    ).lastInsertRowid
  );
  insLessonTr.run(c1L1, 'en', 'Video Lecture: Percentage Fraction Ratios & Exam Shortcuts', 'Topper percentage shortcuts.', 'Full bilingual lesson notes.');
  insLessonTr.run(c1L1, 'hi', 'वीडियो लेक्चर: प्रतिशत भिन्न अनुपात और परीक्षा शॉर्टकट्स', 'टॉपर प्रतिशत शॉर्टकट्स।', 'संपूर्ण द्विभाषी पाठ नोट्स।');
  insVideo.run(c1L1, 'youtube', l1Url, extractYouTubeEmbedUrl(l1Url) || '', 780, 1);
  insAttach.run(c1L1, 'Percentage & Ratio Formula Handbook (Protected PDF)', 'प्रतिशत एवं अनुपात सूत्र पुस्तिका (सुरक्षित पीडीएफ)', m1Id, '', 1);

  const c1L2 = Number(
    insLesson.run(
      c1Chap1,
      c1Id,
      'ssc-percentage-protected-notes',
      'Protected PDF Notes & Bilingual Revision Digest',
      'सुरक्षित पीडीएफ नोट्स एवं द्विभाषी रिवीज़न डाइजेस्ट',
      'pdf',
      'Download the enrollment-protected PDF formula sheet and review solved Tier I PYQ templates.',
      'नामांकन-सुरक्षित पीडीएफ फॉर्मूला शीट डाउनलोड करें और हल किए गए प्रश्न देखें।',
      'Key Takeaways:\n1. Always convert mixed percentages (e.g., 16 2/3% = 1/6, 37.5% = 3/8) before multiplying.\n2. For net change x% and y%, apply x + y + xy/100 only when both changes occur sequentially on the same base.\n3. Use the protected download button below to save your official TaiyariDesk PDF copy.',
      'मुख्य बिंदु:\n1. गुणा करने से पहले मिश्रित प्रतिशत (जैसे 16 2/3% = 1/6, 37.5% = 3/8) को भिन्न में बदलें।\n2. क्रमिक परिवर्तन के लिए x + y + xy/100 सूत्र लागू करें।\n3. अपनी आधिकारिक पीडीएफ प्रति सहेजने के लिए नीचे दिए गए सुरक्षित डाउनलोड बटन का उपयोग करें।',
      480,
      0,
      0,
      1,
      null,
      '',
      2
    ).lastInsertRowid
  );
  insAttach.run(c1L2, 'Download Official SSC Percentage Handbook (PDF)', 'आधिकारिक एसएससी प्रतिशत पुस्तिका डाउनलोड करें (पीडीएफ)', m1Id, '', 1);

  const c1L3 = Number(
    insLesson.run(
      c1Chap1,
      c1Id,
      'ssc-ratio-assignment',
      'Graded Assignment: 5 Speed Arithmetic Drill Problems',
      'ग्रेडेड असाइनमेंट: 5 गति अंकगणित अभ्यास प्रश्न',
      'assignment',
      'Submit your step-by-step solutions for faculty review and score feedback.',
      'शिक्षक मूल्यांकन और फीडबैक के लिए अपने चरण-दर-चरण उत्तर जमा करें।',
      'Complete the 5 speed arithmetic drill problems listed in the Assignment tab below. You may type your solution steps directly or upload a clean PDF worksheet for instructor evaluation.',
      'नीचे दिए गए असाइनमेंट टैब में सूचीबद्ध 5 गति अंकगणित प्रश्नों को हल करें। आप अपने उत्तर टाइप कर सकते हैं या पीडीएफ अपलोड कर सकते हैं।',
      900,
      0,
      0,
      1,
      null,
      '',
      3
    ).lastInsertRowid
  );

  insAssign.run(
    c1Id,
    c1L3,
    'Assignment 1: Percentage & Ratio Speed Drill',
    'असाइनमेंट 1: प्रतिशत एवं अनुपात गति अभ्यास',
    'Solve the following and submit concise steps:\n1) If sugar price rises by 25%, by what % must a family reduce consumption to keep spend unchanged?\n2) A:B = 3:4 and B:C = 6:7. Find A:B:C.\n3) Successive discounts of 20% and 10% equal what single discount?',
    'निम्नलिखित प्रश्नों को संक्षिप्त चरणों के साथ हल करके जमा करें:\n1) यदि चीनी का मूल्य 25% बढ़ जाए तो खपत कितने % कम करनी होगी?\n2) A:B = 3:4 और B:C = 6:7 है, तो A:B:C ज्ञात करें।\n3) 20% और 10% की क्रमिक छूट किस एकल छूट के बराबर है?',
    20,
    10,
    '2027-02-15T18:00:00Z'
  );

  const sscTestId = testBySlug.get('ssc-cgl-tier1-full-mock-1') ?? firstTestId;
  insLesson.run(
    c1Chap1,
    c1Id,
    'ssc-cbt-practice-test',
    'Integrated Practice Test: SSC CGL CBT Mock (Phase 2 Engine)',
    'एकीकृत अभ्यास टेस्ट: एसएससी सीजीएल सीबीटी मॉक (फेज 2 इंजन)',
    'practice_test',
    'Launch the official server-timed TaiyariDesk CBT exam room directly from this lesson.',
    'इस पाठ से सीधे आधिकारिक सर्वर-टाइम्ड TaiyariDesk सीबीटी परीक्षा कक्ष प्रारंभ करें।',
    'This lesson connects directly to the Phase 2 Computer Based Test (CBT) engine—preserving server-side negative marking, bilingual switching, question palette states, and All-India leaderboard rankings.',
    'यह पाठ सीधे फेज 2 सीबीटी परीक्षा इंजन से जुड़ा है—जिसमें सर्वर-साइड नेगेटिव मार्किंग, द्विभाषी विकल्प और अखिल भारतीय रैंकिंग शामिल हैं।',
    1200,
    0,
    0,
    1,
    sscTestId,
    '',
    4
  );

  insLive.run(
    c1Id,
    instructorProfiles[0]?.name_en || 'Prof. Rajesh Verma',
    'Live Doubt Clearing: SSC CGL Tier I Quant Strategy',
    'लाइव डाउट क्लास: एसएससी सीजीएल टियर I गणित रणनीति',
    'Interactive live problem-solving session covering Tier I time allocation and arithmetic shortcuts.',
    'टियर I समय प्रबंधन और अंकगणित शॉर्टकट्स पर लाइव इंटरैक्टिव सत्र।',
    '2027-01-12',
    '19:00',
    '20:30',
    'https://meet.google.com/tdk-ssc-quant-live',
    '',
    'bilingual',
    'upcoming'
  );

  // ---- COURSE 2: RRB NTPC CBT-1 & CBT-2 Master Coaching (Paid Course — Ready for Phase 4 Razorpay) ----
  const c2Res = insCourse.run(
    ccMap.get('railway')!,
    examMap.get('rrb-ntpc') ?? null,
    instructorProfiles[1]?.id ?? instructorProfiles[0]?.id ?? null,
    'rrb-ntpc-cbt-master-batch',
    'RRBNTPC',
    'RRB NTPC CBT-1 & CBT-2 Master Coaching Batch',
    'आरआरबी एनटीपीसी सीबीटी-1 एवं सीबीटी-2 मास्टर कोचिंग बैच',
    'Comprehensive Railway NTPC preparation with General Science videos, bilingual PYQ PDFs, weekly live sessions, and CBT mock series.',
    'सामान्य विज्ञान वीडियो, द्विभाषी विगत वर्ष पीडीएफ, साप्ताहिक लाइव क्लास और सीबीटी मॉक के साथ संपूर्ण रेलवे एनटीपीसी बैच।',
    'Structured coaching track for Indian Railways NTPC Station Master, Goods Guard, and Senior Clerk aspirants. Includes Physics/Chemistry/Biology NCERT visual lectures, protected PYQ compendiums, and server-timed CBT mocks.',
    'भारतीय रेलवे एनटीपीसी स्टेशन मास्टर, गुड्स गार्ड और क्लर्क पदों के लिए संरचित ऑनलाइन कोचिंग। इसमें एनसीईआरटी विज्ञान लेक्चर, सुरक्षित पीडीएफ और सीबीटी मॉक शामिल हैं।',
    '',
    '',
    'paid',
    1999,
    999,
    '16 Weeks · Full Syllabus',
    'bilingual',
    'Intermediate',
    JSON.stringify([
      'Complete General Science (Physics, Chemistry, Biology) tailored to RRB CBT-1 & 2',
      'High-speed Railway Reasoning & Data Sufficiency mastery',
      'Downloadable 2016–2025 RRB NTPC PYQ PDF compilations',
    ]),
    JSON.stringify(['Class 12 or Graduate eligibility for RRB NTPC']),
    JSON.stringify([
      '1 Free Preview Video Lecture',
      'Protected Railway Science PDF Vault',
      'Live Weekly Doubt Sessions',
      'Phase 4 Razorpay Checkout Ready',
    ]),
    '2026-12-10',
    '2027-08-31',
    1,
    'RRB NTPC CBT-1 & CBT-2 Master Coaching Batch | TaiyariDesk',
    'Prepare for Railway RRB NTPC CBT-1 and CBT-2 with bilingual General Science video lectures, protected PDF notes, and CBT mocks.',
    'RRB NTPC coaching, Railway online course, RRB Science PDF, TaiyariDesk'
  );
  const c2Id = Number(c2Res.lastInsertRowid);

  const pdf2Key = 'materials/rrb-ntpc-general-science-digest.pdf';
  const pdf2Size = writeSeededPrivatePdf(
    pdf2Key,
    'RRB NTPC General Science: High-Yield Physics & Chemistry Digest',
    'RRB NTPC CBT-1 & CBT-2',
    'General Science',
    [
      'SI Units Quick Table: Force (Newton), Power (Watt), Resistance (Ohm), Frequency (Hertz), Magnetic Flux (Weber).',
      'Optics & Mirrors: Concave mirrors used in headlights/dentists; Convex mirrors used in rear-view mirrors.',
      'Periodic Table Trends: Electronegativity increases across a period and decreases down a group.',
      'Common Chemical Formulas: Baking Soda (NaHCO3), Washing Soda (Na2CO3.10H2O), Bleaching Powder (CaOCl2).',
      'Human Biology Focus: Vitamin deficiency diseases, blood groups (universal donor O-, recipient AB+), endocrine glands.',
    ]
  );
  const m2Id = Number(
    insMat.run(
      c2Id,
      examMap.get('rrb-ntpc') ?? null,
      matCatMap.get('chapter-notes') ?? null,
      'General Science',
      'Physics & Chemistry Core',
      'RRB NTPC General Science High-Yield Digest (Protected PDF)',
      'आरआरबी एनटीपीसी सामान्य विज्ञान महत्वपूर्ण नोट्स (सुरक्षित पीडीएफ)',
      'Protected bilingual NCERT Class 9–10 Physics & Chemistry revision pack for enrolled Railway batch learners.',
      'नामांकित रेलवे बैच छात्रों के लिए सुरक्षित एनसीईआरटी भौतिकी एवं रसायन रिवीज़न पैक।',
      'enrolled',
      'RRB-NTPC-General-Science-Digest.pdf',
      pdf2Key,
      pdf2Size
    ).lastInsertRowid
  );

  const c2Subj1 = Number(insSubj.run(c2Id, 'General Science (NCERT)', 'सामान्य विज्ञान (एनसीईआरटी)', 'Physics, Chemistry & Biology for RRB CBT.', 'रेलवे सीबीटी हेतु भौतिकी, रसायन और जीवविज्ञान।', 1).lastInsertRowid);
  const c2Mod1 = Number(insMod.run(c2Subj1, 'Module 1: Mechanics, Units & Optics', 'मॉड्यूल 1: यांत्रिकी, मात्रक एवं प्रकाशिकी', 'Most frequently asked RRB Physics chapters.', 'रेलवे परीक्षा में सर्वाधिक पूछे जाने वाले भौतिकी अध्याय।', 1).lastInsertRowid);
  const c2Chap1 = Number(insChap.run(c2Mod1, 'Chapter 1: SI Units & Laws of Motion', 'अध्याय 1: एसआई मात्रक एवं गति के नियम', 'Exam-focused laws of motion & numericals.', 'परीक्षा-केंद्रित गति के नियम और आंकिक प्रश्न।', 1).lastInsertRowid);

  const rrbVidUrl = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
  const c2L1 = Number(
    insLesson.run(
      c2Chap1,
      c2Id,
      'rrb-si-units-preview',
      'Free Preview: SI Units, Dimensional Analysis & Railway PYQs',
      'निःशुल्क प्रीव्यू: एसआई मात्रक एवं रेलवे विगत वर्ष प्रश्न',
      'youtube',
      'Watch this free sample lecture before enrolling in the full RRB NTPC Master Batch.',
      'संपूर्ण आरआरबी एनटीपीसी बैच में नामांकन से पहले यह निःशुल्क डेमो लेक्चर देखें।',
      'Covers fundamental vs derived SI units, vector vs scalar traps, and 15 repeated RRB NTPC CBT-1 questions.',
      'मूल एवं व्युत्पन्न एसआई मात्रक, सदिश बनाम अदिश राशियां और 15 दोहराए गए एनटीपीसी प्रश्न।',
      660,
      1,
      1,
      1,
      null,
      rrbVidUrl,
      1
    ).lastInsertRowid
  );
  insVideo.run(c2L1, 'youtube', rrbVidUrl, extractYouTubeEmbedUrl(rrbVidUrl) || '', 660, 1);

  const c2L2 = Number(
    insLesson.run(
      c2Chap1,
      c2Id,
      'rrb-science-protected-pdf',
      'Protected Study Pack: NCERT Physics & Chemistry Digest',
      'सुरक्षित अध्ययन पैक: एनसीईआरटी भौतिकी व रसायन नोट्स',
      'pdf',
      'Enrollment-locked PDF notes covering mirrors, lenses, chemical formulas, and alloys.',
      'दर्पण, लेंस, रासायनिक सूत्र और मिश्रधातुओं पर नामांकन-सुरक्षित पीडीएफ नोट्स।',
      'Only active RRB NTPC Master Batch enrolled learners or assigned instructors can download this protected PDF handbook.',
      'केवल सक्रिय नामांकित आरआरबी एनटीपीसी छात्र या शिक्षक इस सुरक्षित पीडीएफ को डाउनलोड कर सकते हैं।',
      540,
      0,
      0,
      1,
      null,
      '',
      2
    ).lastInsertRowid
  );
  insAttach.run(c2L2, 'RRB General Science Protected Handbook (PDF)', 'आरआरबी सामान्य विज्ञान सुरक्षित पुस्तिका (पीडीएफ)', m2Id, '', 1);

  const rrbTestId = testBySlug.get('rrb-ntpc-cbt1-practice-1') ?? firstTestId;
  insLesson.run(
    c2Chap1,
    c2Id,
    'rrb-cbt-practice-bridge',
    'Practice Test: RRB NTPC CBT-1 Mock (Phase 2 Engine)',
    'अभ्यास टेस्ट: आरआरबी एनटीपीसी सीबीटी-1 मॉक (फेज 2 इंजन)',
    'practice_test',
    'Test your speed and accuracy inside the live TaiyariDesk CBT runner.',
    'लाइव TaiyariDesk सीबीटी परीक्षा कक्ष में अपनी गति और सटीकता जांचें।',
    'Direct bridge to the Phase 2 RRB NTPC CBT-1 mock paper.',
    'फेज 2 आरआरबी एनटीपीसी सीबीटी-1 मॉक पेपर से सीधा जुड़ाव।',
    1200,
    0,
    0,
    1,
    rrbTestId,
    '',
    3
  );

  insLive.run(
    c2Id,
    instructorProfiles[1]?.name_en || 'Dr. Amitabh Sinha',
    'Live Marathon: 50 Most Expected Railway Science Questions',
    'लाइव मैराथन: 50 सर्वाधिक संभावित रेलवे विज्ञान प्रश्न',
    'Rapid-fire bilingual revision with live Q&A for enrolled RRB NTPC learners.',
    'नामांकित आरआरबी एनटीपीसी छात्रों के लिए त्वरित द्विभाषी विज्ञान रिवीज़न।',
    '2027-01-18',
    '20:00',
    '21:30',
    'https://meet.google.com/tdk-rrb-science-live',
    '',
    'bilingual',
    'upcoming'
  );

  // ---- COURSE 3: CTET Paper I & II Bilingual Pedagogy Intensive (Free Course) ----
  const c3Res = insCourse.run(
    ccMap.get('ctet-jtet')!,
    examMap.get('ctet') ?? null,
    instructorProfiles[2]?.id ?? instructorProfiles[0]?.id ?? null,
    'ctet-bilingual-pedagogy-intensive',
    'CTETPD',
    'CTET Paper I & II Bilingual Pedagogy Intensive',
    'सीटीईटी पेपर I एवं II द्विभाषी शिक्षाशास्त्र बैच',
    'Master Child Development & Pedagogy (Piaget, Vygotsky, Kohlberg, NEP 2020) with bilingual lessons, audio revision notes, and CBT practice.',
    'बाल विकास एवं शिक्षाशास्त्र (पियाजे, वाइगोत्स्की, कोहलबर्ग, एनईपी 2020) का संपूर्ण द्विभाषी अध्ययन।',
    'Focused free coaching course for CTET & JTET teacher eligibility candidates. Includes concise pedagogy frameworks, NEP 2020 classroom application notes, downloadable NCERT PDF handbook, and live CBT diagnostic mock.',
    'सीटीईटी एवं जेटीईटी शिक्षक पात्रता अभ्यर्थियों के लिए निःशुल्क द्विभाषी कोचिंग कोर्स।',
    '',
    '',
    'free',
    0,
    0,
    '6 Weeks · Bilingual',
    'bilingual',
    'Beginner',
    JSON.stringify([
      'Compare Piaget, Vygotsky & Kohlberg theories with real CTET classroom scenarios',
      'Apply NEP 2020 & NCF 2023 inclusive education principles accurately',
      'Practice with verified CTET CBT diagnostic mocks',
    ]),
    JSON.stringify(['D.El.Ed / B.Ed pursuing or completed candidates']),
    JSON.stringify([
      'Free Full Enrollment',
      'Audio & Text Revision Capsules',
      'NEP 2020 Protected PDF Notes',
      'Verifiable Completion Certificate',
    ]),
    '2026-12-05',
    '2027-05-31',
    1,
    'CTET Paper I & II Bilingual Pedagogy Course (Free) | TaiyariDesk',
    'Free bilingual CTET & JTET Child Development and Pedagogy course with NEP 2020 notes and CBT practice tests.',
    'CTET coaching, Child Development Pedagogy Hindi English, JTET course'
  );
  const c3Id = Number(c3Res.lastInsertRowid);

  const pdf3Key = 'materials/ctet-cdp-piaget-vygotsky-nep2020.pdf';
  const pdf3Size = writeSeededPrivatePdf(
    pdf3Key,
    'CTET Child Development & Pedagogy: Piaget, Vygotsky & NEP 2020 Notes',
    'CTET & JTET Paper I / II',
    'Child Development & Pedagogy',
    [
      'Jean Piaget Stages: Sensorimotor (0-2), Preoperational (2-7), Concrete Operational (7-11), Formal Operational (11+).',
      'Lev Vygotsky Sociocultural Theory: Zone of Proximal Development (ZPD), Scaffolding, More Knowledgeable Other (MKO).',
      'Lawrence Kohlberg Moral Development: Pre-conventional, Conventional, Post-conventional (6 sub-stages).',
      'NEP 2020 Structure: 5+3+3+4 curricular architecture (Foundational, Preparatory, Middle, Secondary).',
      'Inclusive Education Rule: Focus on Equity & Differentiated Instruction rather than segregated labeling.',
    ]
  );
  const m3Id = Number(
    insMat.run(
      c3Id,
      examMap.get('ctet') ?? null,
      matCatMap.get('chapter-notes') ?? null,
      'Child Development & Pedagogy',
      'Constructivism & NEP 2020',
      'CTET CDP Piaget, Vygotsky & NEP 2020 Revision PDF',
      'सीटीईटी बाल विकास: पियाजे, वाइगोत्स्की एवं एनईपी 2020 पीडीएफ',
      'Bilingual high-yield summary chart of major educational psychologists and NEP 2020 exam points.',
      'प्रमुख शिक्षा मनोवैज्ञानिकों और एनईपी 2020 परीक्षा बिंदुओं का द्विभाषी संक्षिप्त चार्ट।',
      'free',
      'CTET-CDP-NEP2020-Revision.pdf',
      pdf3Key,
      pdf3Size
    ).lastInsertRowid
  );

  const c3Subj1 = Number(insSubj.run(c3Id, 'Child Development & Pedagogy', 'बाल विकास एवं शिक्षाशास्त्र', 'Core constructivist theories and inclusive pedagogy.', 'रचनावादी सिद्धांत और समावेशी शिक्षाशास्त्र।', 1).lastInsertRowid);
  const c3Mod1 = Number(insMod.run(c3Subj1, 'Module 1: Cognitive & Moral Development', 'मॉड्यूल 1: संज्ञानात्मक एवं नैतिक विकास', 'Piaget, Vygotsky & Kohlberg comparison.', 'पियाजे, वाइगोत्स्की और कोहलबर्ग तुलना।', 1).lastInsertRowid);
  const c3Chap1 = Number(insChap.run(c3Mod1, 'Chapter 1: Constructivism in the Classroom', 'अध्याय 1: कक्षा में रचनावाद', 'ZPD, Scaffolding, Assimilation and Accommodation.', 'जेडपीडी, पाड़ (स्कैफोल्डिंग), आत्मसातीकरण और समायोजन।', 1).lastInsertRowid);

  const c3L1 = Number(
    insLesson.run(
      c3Chap1,
      c3Id,
      'ctet-piaget-vygotsky-text',
      'Text Lesson: Piaget vs Vygotsky — High-Yield Comparison Matrix',
      'पाठ्य पाठ: पियाजे बनाम वाइगोत्स्की — तुलनात्मक सारणी',
      'text',
      'Clear side-by-side framework answering 6–8 direct CTET Paper I & II questions every cycle.',
      'प्रत्येक सीटीईटी चक्र में पूछे जाने वाले 6-8 प्रश्नों के लिए स्पष्ट तुलनात्मक ढांचा।',
      'Jean Piaget emphasizes individual cognitive discovery across four universal stages (Assimilation -> Disequilibrium -> Accommodation -> Equilibration).\n\nLev Vygotsky emphasizes social interaction, culture, and language first—introducing the Zone of Proximal Development (ZPD) and temporary instructional support known as Scaffolding.\n\nExam Tip: When a CTET option highlights peer collaboration, guided hints, or cultural tools, choose Vygotsky; when it highlights age-linked stages like Conservation or Object Permanence, choose Piaget.',
      'जीन पियाजे चार सार्वभौमिक अवस्थाओं में व्यक्तिगत संज्ञानात्मक खोज पर बल देते हैं (आत्मसातीकरण -> समायोजन -> संतुलन)।\n\nलेव वाइगोत्स्की सामाजिक अंतःक्रिया, संस्कृति और भाषा को प्राथमिकता देते हैं—समीपस्थ विकास का क्षेत्र (ZPD) और पाड़ (Scaffolding) इनके प्रमुख सिद्धांत हैं।\n\nपरीक्षा टिप: जब प्रश्न में सहपाठी सहयोग या निर्देशित सहायता हो तो वाइगोत्स्की चुनें; जब संरक्षण या वस्तु स्थायित्व हो तो पियाजे चुनें।',
      420,
      1,
      1,
      1,
      null,
      '',
      1
    ).lastInsertRowid
  );
  insAttach.run(c3L1, 'CTET CDP & NEP 2020 Revision PDF', 'सीटीईटी बाल विकास एवं एनईपी 2020 पीडीएफ', m3Id, '', 1);

  const ctetTestId = testBySlug.get('ctet-cdp-diagnostic-test') ?? firstTestId;
  insLesson.run(
    c3Chap1,
    c3Id,
    'ctet-cdp-practice-test',
    'Practice Test: CTET CDP Bilingual Diagnostic Mock',
    'अभ्यास टेस्ट: सीटीईटी बाल विकास द्विभाषी निदान मॉक',
    'practice_test',
    'Attempt the integrated Phase 2 CTET CBT mock test with instant bilingual explanations.',
    'त्वरित द्विभाषी व्याख्या के साथ एकीकृत फेज 2 सीटीईटी सीबीटी मॉक टेस्ट दें।',
    'Launches the official Phase 2 CBT exam runner for CTET Child Development & Pedagogy.',
    'सीटीईटी बाल विकास एवं शिक्षाशास्त्र के लिए आधिकारिक फेज 2 सीबीटी परीक्षा कक्ष खोलता है।',
    900,
    0,
    0,
    1,
    ctetTestId,
    '',
    2
  );

  insLive.run(
    c3Id,
    instructorProfiles[2]?.name_en || 'Prof. Meera Kumari',
    'Live Pedagogy Workshop: Solving Assertion-Reason CTET Items',
    'लाइव शिक्षाशास्त्र कार्यशाला: सीटीईटी अभिकथन-कारण प्रश्न हल करना',
    'Learn how to eliminate distractor statements in CTET NEP 2020 assertion-reason items.',
    'सीटीईटी एनईपी 2020 अभिकथन-कारण प्रश्नों में गलत विकल्प हटाने की तकनीक सीखें।',
    '2027-01-15',
    '18:00',
    '19:15',
    'https://meet.google.com/tdk-ctet-pedagogy-live',
    '',
    'bilingual',
    'upcoming'
  );

  // ---- COURSE 4: JSSC CGL & JPSC Jharkhand Special Subscription Track ----
  const c4Res = insCourse.run(
    ccMap.get('jssc-jpsc')!,
    examMap.get('jpsc') ?? null,
    instructorProfiles[0]?.id ?? null,
    'jssc-jpsc-jharkhand-special-track',
    'JHPSC',
    'JSSC CGL & JPSC Paper II Jharkhand Special Subscription',
    'जेएसएससी सीजीएल एवं जेपीएससी पेपर II झारखंड विशेष बैच',
    'Subscription coaching track covering Jharkhand History, CNT & SPT Acts, Tribal Governance, and State Economic Survey.',
    'झारखंड इतिहास, सीएनटी एवं एसपीटी अधिनियम, जनजातीय शासन व्यवस्था और आर्थिक सर्वेक्षण पर विशेष बैच।',
    'Complete bilingual preparation for JPSC Prelims Paper II (100 questions) and JSSC CGL Paper III Jharkhand GK section. Features concise CNT/SPT chapter summaries, protected revision PDFs, and weekly current affairs updates.',
    'जेपीएससी प्रारंभिक पेपर II और जेएसएससी सीजीएल पेपर III झारखंड जीके के लिए संपूर्ण द्विभाषी तैयारी।',
    '',
    '',
    'subscription',
    1499,
    799,
    '6 Months Subscription',
    'bilingual',
    'Advanced',
    JSON.stringify([
      'Master Chotanagpur Tenancy (CNT) Act 1908 & Santhal Pargana Tenancy (SPT) Act 1949',
      'Revise Munda, Nagvanshi, Parha Panchayat & Manjhi Pargana governance systems',
      'Stay updated on Jharkhand Budget & Industrial Policies',
    ]),
    JSON.stringify(['Graduate degree for JSSC CGL / JPSC Civil Services']),
    JSON.stringify([
      'Free Preview Lesson Available',
      'Protected CNT/SPT Revision Digest PDF',
      'Monthly Live State Current Affairs Briefings',
    ]),
    '2026-12-01',
    '2027-12-31',
    0,
    'JSSC CGL & JPSC Paper II Jharkhand Special Course | TaiyariDesk',
    'Bilingual JPSC Paper II & JSSC CGL Jharkhand GK subscription course covering CNT/SPT Acts, Tribal Governance, and PDF notes.',
    'JPSC Paper II course, JSSC CGL Jharkhand GK, CNT SPT Act notes'
  );
  const c4Id = Number(c4Res.lastInsertRowid);

  const pdf4Key = 'materials/jpsc-cnt-spt-revision-digest.pdf';
  const pdf4Size = writeSeededPrivatePdf(
    pdf4Key,
    'JPSC Paper II: CNT Act 1908 & SPT Act 1949 Key Sections Digest',
    'JPSC & JSSC CGL',
    'Jharkhand Land Laws & Governance',
    [
      'CNT Act 1908: Enacted on 11 November 1908; consists of 19 Chapters and 271 Sections.',
      'CNT Section 46: Restricts transfer of Raiyati land belonging to ST/SC/BC without Deputy Commissioner sanction.',
      'CNT Section 71A: Empowers restoration of unlawfully transferred tribal land.',
      'SPT Act 1949: Applies to Santhal Pargana Division (6 districts: Dumka, Deoghar, Godda, Jamtara, Pakur, Sahibganj).',
      'SPT Section 20: Prohibits transfer of Raiyati holding except as explicitly permitted in record-of-rights.',
    ]
  );
  const m4Id = Number(
    insMat.run(
      c4Id,
      examMap.get('jpsc') ?? null,
      matCatMap.get('chapter-notes') ?? null,
      'Jharkhand Special',
      'CNT & SPT Land Laws',
      'JPSC CNT & SPT Act High-Yield Revision Digest (Protected PDF)',
      'जेपीएससी सीएनटी एवं एसपीटी अधिनियम महत्वपूर्ण रिवीज़न पीडीएफ',
      'Enrollment-protected Jharkhand land law section-by-section summary for JPSC Paper II.',
      'जेपीएससी पेपर II के लिए धारा-वार सीएनटी एवं एसपीटी अधिनियम संक्षिप्त नोट्स।',
      'enrolled',
      'JPSC-CNT-SPT-Act-Digest.pdf',
      pdf4Key,
      pdf4Size
    ).lastInsertRowid
  );

  const c4Subj1 = Number(insSubj.run(c4Id, 'Jharkhand Land Laws & Governance', 'झारखंड भूमि कानून एवं शासन व्यवस्था', 'CNT Act, SPT Act & Traditional Tribal Governance.', 'सीएनटी, एसपीटी और पारंपरिक जनजातीय शासन।', 1).lastInsertRowid);
  const c4Mod1 = Number(insMod.run(c4Subj1, 'Module 1: CNT Act 1908 & SPT Act 1949', 'मॉड्यूल 1: सीएनटी 1908 एवं एसपीटी 1949', 'Section-wise exam focus for 12 guaranteed JPSC questions.', 'जेपीएससी के 12 महत्वपूर्ण प्रश्नों हेतु धारा-वार अध्ययन।', 1).lastInsertRowid);
  const c4Chap1 = Number(insChap.run(c4Mod1, 'Chapter 1: Section 46, 49 & 71A Essentials', 'अध्याय 1: धारा 46, 49 एवं 71A का सार', 'Transfer restrictions and restoration provisions.', 'भूमि हस्तांतरण प्रतिबंध और पुनर्स्थापना प्रावधान।', 1).lastInsertRowid);

  const c4L1 = Number(
    insLesson.run(
      c4Chap1,
      c4Id,
      'jpsc-cnt-overview-preview',
      'Free Preview: CNT Act 1908 Architecture & Key Sections',
      'निःशुल्क प्रीव्यू: सीएनटी अधिनियम 1908 की संरचना एवं प्रमुख धाराएं',
      'text',
      'Understand the 19-chapter blueprint of the Chotanagpur Tenancy Act 1908 in 10 minutes.',
      '10 मिनट में छोटानागपुर काश्तकारी अधिनियम 1908 के 19 अध्यायों का स्पष्ट खाका समझें।',
      'The Chotanagpur Tenancy (CNT) Act of 1908 was drafted by John Hoffmann to protect tribal land rights after the Birsa Munda movement (Ulgulan). It spans 19 chapters and 271 sections, with Sections 46, 48, 49, and 71A carrying the highest JPSC Prelims weightage.',
      'छोटानागपुर काश्तकारी (CNT) अधिनियम 1908 बिरसा मुंडा उलगुलान के बाद आदिवासी भूमि अधिकारों की रक्षा हेतु बनाया गया था। इसमें 19 अध्याय और 271 धाराएं हैं, जिनमें धारा 46, 48, 49 और 71A परीक्षा हेतु सर्वाधिक महत्वपूर्ण हैं।',
      600,
      1,
      1,
      1,
      null,
      '',
      1
    ).lastInsertRowid
  );
  insAttach.run(c4L1, 'JPSC CNT & SPT Protected Revision Digest (PDF)', 'जेपीएससी सीएनटी एवं एसपीटी सुरक्षित रिवीज़न पीडीएफ', m4Id, '', 1);

  // Link seeded courses to canonical exam subjects & add sample pinned announcement
  try {
    const allCourses = db.prepare('SELECT id, exam_id FROM courses').all() as Array<{ id: number; exam_id: number | null }>;
    const insLink = db.prepare('INSERT OR IGNORE INTO course_subject_links (course_id, subject_id, sort_order) VALUES (?, ?, ?)');
    for (const c of allCourses) {
      if (!c.exam_id) continue;
      const examSubjs = db
        .prepare('SELECT id FROM subjects WHERE exam_id = ? ORDER BY sort_order ASC, id ASC LIMIT 4')
        .all(c.exam_id) as Array<{ id: number }>;
      examSubjs.forEach((s, idx) => insLink.run(c.id, s.id, idx + 1));
    }
    const annCount = (db.prepare('SELECT COUNT(*) as c FROM course_announcements').get() as { c: number }).c;
    if (annCount === 0 && allCourses.length > 0) {
      db.prepare(
        `INSERT INTO course_announcements (course_id, title_en, title_hi, body_en, body_hi, is_pinned)
         VALUES (?, ?, ?, ?, ?, 1)`
      ).run(
        c1Id,
        '2027 Batch Orientation & Weekly Bilingual Mock Schedule',
        '2027 बैच ओरिएंटेशन और साप्ताहिक द्विभाषी मॉक शेड्यूल',
        'Download the Percentage & Ratio Formula Handbook first, complete the graded speed drill assignment, and benchmark your score inside the integrated CBT room.',
        'पहले प्रतिशत एवं अनुपात सूत्र पुस्तिका डाउनलोड करें, ग्रेडेड असाइनमेंट हल करें और एकीकृत सीबीटी परीक्षा कक्ष में अपना स्कोर जांचें।'
      );
    }
  } catch {
    // non-fatal seed enhancement
  }
}
