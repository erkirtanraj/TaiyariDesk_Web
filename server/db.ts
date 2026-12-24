import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './security.ts';
import { initializePhase2Schema, seedPhase2Database } from './phase2Db.ts';
import { initializePhase3Schema, seedPhase3Database } from './phase3Db.ts';
import { initializePhase4Schema, seedPhase4Database } from './phase4Db.ts';
import { initializePhase5Schema, seedPhase5Database } from './phase5Db.ts';
import { initializePhase6Schema, seedPhase6Database } from './phase6Db.ts';
import { initializePhase7Schema, seedPhase7Database } from './phase7Db.ts';

let dbInstance: DatabaseSync | null = null;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_LOCATION_FILE = path.join(DATA_DIR, 'db-location.json');
const DEFAULT_DB_PATH = path.join(DATA_DIR, 'taiyaridesk.db');

export function resolveSafeDatabasePath(requestedPath?: string | null): string {
  const trimmed = String(requestedPath || '').trim();
  if (!trimmed) return DEFAULT_DB_PATH;
  const candidate = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(process.cwd(), trimmed);
  if (!candidate.startsWith(DATA_DIR + path.sep) || !candidate.toLowerCase().endsWith('.db')) {
    throw new Error('Database path must reside inside ./data/ and end with .db.');
  }
  return candidate;
}

export function getActiveDatabasePathInfo(): {
  path: string;
  displayPath: string;
  source: 'env' | 'admin' | 'default';
} {
  const envPath = (process.env.DATABASE_PATH || '').trim();
  if (envPath) {
    return { path: envPath, displayPath: envPath, source: 'env' };
  }
  try {
    if (fs.existsSync(DB_LOCATION_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_LOCATION_FILE, 'utf8')) as { databasePath?: string };
      if (parsed?.databasePath) {
        const resolved = resolveSafeDatabasePath(parsed.databasePath);
        const rel = `./${path.relative(process.cwd(), resolved).replace(/\\/g, '/')}`;
        return { path: resolved, displayPath: rel, source: 'admin' };
      }
    }
  } catch {
    // Ignore corrupt pointer and fall back to default path
  }
  return { path: DEFAULT_DB_PATH, displayPath: './data/taiyaridesk.db', source: 'default' };
}

export function switchDatabasePath(requestedPath: string): { displayPath: string; resolvedPath: string } {
  if ((process.env.DATABASE_PATH || '').trim()) {
    throw new Error('DATABASE_PATH is locked by a server environment variable.');
  }
  const targetResolved = resolveSafeDatabasePath(requestedPath);
  const currentInfo = getActiveDatabasePathInfo();
  const relDisplay = `./${path.relative(process.cwd(), targetResolved).replace(/\\/g, '/')}`;

  fs.mkdirSync(path.dirname(targetResolved), { recursive: true });

  if (path.resolve(currentInfo.path) !== targetResolved) {
    if (dbInstance) {
      try {
        dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // ignore checkpoint error
      }
    }
    if (!fs.existsSync(targetResolved) && fs.existsSync(currentInfo.path)) {
      fs.copyFileSync(currentInfo.path, targetResolved);
    }
    if (dbInstance) {
      try {
        dbInstance.close();
      } catch {
        // ignore close error
      }
      dbInstance = null;
    }
    fs.writeFileSync(DB_LOCATION_FILE, JSON.stringify({ databasePath: relDisplay }, null, 2), 'utf8');
    getDb();
  }

  return { displayPath: relDisplay, resolvedPath: targetResolved };
}

let lastRateLimitPruneAt = 0;

function ensureRateLimitAndPerfIndexes(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rate_limit_buckets (
      bucket_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 1,
      reset_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rate_limit_reset ON rate_limit_buckets(reset_at);
  `);

  const safeIndexSql = [
    'CREATE INDEX IF NOT EXISTS idx_login_attempts_lookup ON login_attempts(email, succeeded, attempted_at)',
    'CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_test_attempts_user_test_status ON test_attempts(user_id, test_id, status)',
    'CREATE INDEX IF NOT EXISTS idx_test_results_test_score ON test_results(test_id, final_score DESC)',
    'CREATE INDEX IF NOT EXISTS idx_test_results_user_created ON test_results(user_id, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_orders_user_status ON orders(user_id, status)',
    'CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_type, product_id)',
    'CREATE INDEX IF NOT EXISTS idx_entitlements_lookup ON user_product_entitlements(user_id, product_type, product_id, status)',
    'CREATE INDEX IF NOT EXISTS idx_course_enrollments_course_status ON course_enrollments(course_id, status)',
    'CREATE INDEX IF NOT EXISTS idx_community_doubts_status_created ON community_doubts(status, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_live_battle_reg_user ON live_battle_registrations(user_id, battle_id)',
    'CREATE INDEX IF NOT EXISTS idx_flashcard_progress_user ON flashcard_progress(user_id, next_review_date)',
    'CREATE INDEX IF NOT EXISTS idx_test_results_user_test_created ON test_results(user_id, test_id, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_test_results_test_score_time ON test_results(test_id, final_score DESC, time_taken_seconds ASC)',
    'CREATE INDEX IF NOT EXISTS idx_live_battle_registrations_battle ON live_battle_registrations(battle_id, registered_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_study_activity_date_user ON student_study_activity(activity_date DESC, user_id)',
    'CREATE INDEX IF NOT EXISTS idx_doubt_answers_author ON community_doubt_answers(author_id)',
    'CREATE INDEX IF NOT EXISTS idx_user_roles_role_user ON user_roles(role_id, user_id)',
    'CREATE INDEX IF NOT EXISTS idx_test_questions_test_order ON test_questions(test_id, sort_order, id)',
  ];
  for (const sql of safeIndexSql) {
    try {
      db.exec(sql);
    } catch {
      // Skip if an optional column/table doesn't exist in an older snapshot
    }
  }
}

export const sqliteRateLimitStore = {
  consume(
    bucketKey: string,
    windowMs: number,
    maxRequests: number,
    nowMs = Date.now()
  ): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const db = getDb();
    // Periodically purge expired rate-limit buckets (every 5 minutes max)
    if (nowMs - lastRateLimitPruneAt > 300_000) {
      lastRateLimitPruneAt = nowMs;
      try {
        db.prepare('DELETE FROM rate_limit_buckets WHERE reset_at <= ?').run(nowMs);
      } catch {
        // non-fatal cleanup
      }
    }

    const row = db
      .prepare('SELECT count, reset_at FROM rate_limit_buckets WHERE bucket_key = ?')
      .get(bucketKey) as { count: number; reset_at: number } | undefined;

    if (!row || row.reset_at <= nowMs) {
      const resetAt = nowMs + windowMs;
      db.prepare(
        `INSERT INTO rate_limit_buckets (bucket_key, count, reset_at)
         VALUES (?, 1, ?)
         ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`
      ).run(bucketKey, resetAt);
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        retryAfterSec: 0,
      };
    }

    if (row.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((row.reset_at - nowMs) / 1000)),
      };
    }

    db.prepare('UPDATE rate_limit_buckets SET count = count + 1 WHERE bucket_key = ?').run(bucketKey);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - (row.count + 1)),
      retryAfterSec: 0,
    };
  },
};

export interface SqlitePerformanceConfig {
  busyTimeoutMs: number;
  cacheSizeKiB: number;
  mmapSizeBytes: number;
  walAutoCheckpointPages: number;
  journalSizeLimitBytes: number;
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

/** Apply bounded, environment-configurable SQLite settings for the single-process development/runtime mode. */
export function configureSqliteConnection(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv = process.env
): SqlitePerformanceConfig {
  const config: SqlitePerformanceConfig = {
    busyTimeoutMs: boundedInteger(env.SQLITE_BUSY_TIMEOUT_MS, 10_000, 1_000, 60_000),
    cacheSizeKiB: boundedInteger(env.SQLITE_CACHE_SIZE_KIB, 64 * 1024, 8 * 1024, 256 * 1024),
    mmapSizeBytes: boundedInteger(env.SQLITE_MMAP_SIZE_BYTES, 256 * 1024 * 1024, 0, 1024 * 1024 * 1024),
    walAutoCheckpointPages: boundedInteger(env.SQLITE_WAL_AUTOCHECKPOINT_PAGES, 2_000, 100, 20_000),
    journalSizeLimitBytes: boundedInteger(env.SQLITE_JOURNAL_SIZE_LIMIT_BYTES, 64 * 1024 * 1024, 1024 * 1024, 512 * 1024 * 1024),
  };

  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(`PRAGMA busy_timeout = ${config.busyTimeoutMs};`);
  db.exec(`PRAGMA cache_size = -${config.cacheSizeKiB};`);
  db.exec(`PRAGMA mmap_size = ${config.mmapSizeBytes};`);
  db.exec(`PRAGMA wal_autocheckpoint = ${config.walAutoCheckpointPages};`);
  db.exec(`PRAGMA journal_size_limit = ${config.journalSizeLimitBytes};`);
  db.exec('PRAGMA temp_store = MEMORY;');
  return config;
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const { path: dbPath } = getActiveDatabasePathInfo();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  configureSqliteConnection(db);
  initializeSchema(db);
  seedDatabase(db);
  initializePhase2Schema(db);
  seedPhase2Database(db);
  initializePhase3Schema(db);
  seedPhase3Database(db);
  initializePhase4Schema(db);
  seedPhase4Database(db);
  initializePhase5Schema(db);
  seedPhase5Database(db);
  initializePhase6Schema(db);
  seedPhase6Database(db);
  initializePhase7Schema(db);
  seedPhase7Database(db);
  ensureRateLimitAndPerfIndexes(db);
  dbInstance = db;
  return db;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      preferred_locale TEXT NOT NULL DEFAULT 'en',
      status TEXT NOT NULL DEFAULT 'active',
      email_verified_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      module TEXT NOT NULL,
      label_en TEXT NOT NULL,
      label_hi TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL,
      permission_id INTEGER NOT NULL,
      PRIMARY KEY (role_id, permission_id),
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      user_id INTEGER NOT NULL,
      role_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, role_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      target_exam_id INTEGER DEFAULT NULL,
      city TEXT DEFAULT '',
      state TEXT DEFAULT '',
      qualification TEXT DEFAULT '',
      bio TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS instructors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      specialization_en TEXT NOT NULL,
      specialization_hi TEXT NOT NULL,
      experience_years INTEGER NOT NULL DEFAULT 5,
      qualification TEXT NOT NULL DEFAULT '',
      bio_en TEXT NOT NULL DEFAULT '',
      bio_hi TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      is_featured INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS email_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS login_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      ip_address TEXT DEFAULT '',
      succeeded INTEGER NOT NULL DEFAULT 0,
      attempted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exam_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      short_code TEXT DEFAULT '',
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      conducting_body TEXT DEFAULT '',
      exam_level TEXT DEFAULT 'National',
      upcoming_date TEXT DEFAULT NULL,
      is_popular INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      thumbnail_url TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES exam_categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL,
      slug TEXT NOT NULL,
      subject_code TEXT DEFAULT '',
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      icon_name TEXT DEFAULT 'BookOpen',
      image_url TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(exam_id, slug),
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      slug TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      weightage_note TEXT DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'Medium',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(subject_id, slug),
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      page_type TEXT NOT NULL DEFAULT 'cms',
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      excerpt_en TEXT DEFAULT '',
      excerpt_hi TEXT DEFAULT '',
      body_en TEXT NOT NULL,
      body_hi TEXT NOT NULL,
      meta_title_en TEXT DEFAULT '',
      meta_title_hi TEXT DEFAULT '',
      meta_description_en TEXT DEFAULT '',
      meta_description_hi TEXT DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homepage_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_key TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      subtitle_en TEXT DEFAULT '',
      subtitle_hi TEXT DEFAULT '',
      cta_label_en TEXT DEFAULT '',
      cta_label_hi TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      setting_key TEXT PRIMARY KEY,
      setting_group TEXT NOT NULL DEFAULT 'general',
      setting_value TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS faqs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_en TEXT NOT NULL,
      question_hi TEXT NOT NULL,
      answer_en TEXT NOT NULL,
      answer_hi TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS testimonials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_name TEXT NOT NULL,
      exam_cleared TEXT NOT NULL,
      rank_or_result TEXT NOT NULL,
      exam_score TEXT DEFAULT '',
      state_ranking TEXT DEFAULT '',
      location TEXT NOT NULL,
      photo_url TEXT DEFAULT '',
      course_slug TEXT DEFAULT '',
      course_title_en TEXT DEFAULT '',
      course_title_hi TEXT DEFAULT '',
      course_image_url TEXT DEFAULT '',
      batch_year TEXT DEFAULT '2026',
      quote_en TEXT NOT NULL,
      quote_hi TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS catalog_previews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_type TEXT NOT NULL,
      exam_slug TEXT DEFAULT '',
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      meta_en TEXT NOT NULL,
      meta_hi TEXT NOT NULL,
      access_type TEXT NOT NULL DEFAULT 'Free',
      phase_tag TEXT NOT NULL DEFAULT 'Phase 2',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      body_en TEXT NOT NULL,
      body_hi TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT DEFAULT '',
      exam_interest TEXT DEFAULT '',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER DEFAULT NULL,
      actor_email TEXT DEFAULT 'system',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_exams_category ON exams(category_id);
    CREATE INDEX IF NOT EXISTS idx_subjects_exam ON subjects(exam_id);
    CREATE INDEX IF NOT EXISTS idx_topics_subject ON topics(subject_id);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id);
  `);
}

function seedDatabase(db: DatabaseSync): void {
  const roleCount = (db.prepare('SELECT COUNT(*) as c FROM roles').get() as { c: number }).c;
  if (roleCount === 0) {
    const insertRole = db.prepare(
      'INSERT INTO roles (slug, name_en, name_hi, description, is_system) VALUES (?, ?, ?, ?, 1)'
    );
    const roles = [
      ['super_admin', 'Super Admin', 'सुपर एडमिन', 'Full system governance, RBAC, security, and settings'],
      ['admin', 'Admin', 'एडमिन', 'Operations, academic catalog, users, and CMS management'],
      ['content_manager', 'Content Manager', 'कंटेंट मैनेजर', 'CMS pages, homepage builder, blogs, and study notes'],
      ['instructor', 'Instructor / Faculty', 'शिक्षक / संकाय', 'Subject syllabi, course planning, and student mentorship'],
      ['question_manager', 'Question Manager', 'प्रश्न प्रबंधक', 'Question bank curation, bilingual review, and taxonomy'],
      ['student', 'Student', 'छात्र', 'Learner portal, exam syllabus tracking, and support tickets'],
      ['support_executive', 'Support Executive', 'सहायता कार्यकारी', 'Student ticket resolution and account assistance'],
    ];
    for (const r of roles) insertRole.run(...r);

    const insertPerm = db.prepare(
      'INSERT INTO permissions (slug, module, label_en, label_hi) VALUES (?, ?, ?, ?)'
    );
    const perms = [
      ['dashboard.view', 'Dashboard', 'View Admin Dashboard', 'एडमिन डैशबोर्ड देखें'],
      ['users.view', 'Users', 'View Users', 'उपयोगकर्ता देखें'],
      ['users.manage', 'Users', 'Create, Edit & Suspend Users', 'उपयोगकर्ता प्रबंधित करें'],
      ['roles.view', 'RBAC', 'View Roles & Permissions', 'भूमिकाएं और अनुमतियां देखें'],
      ['roles.manage', 'RBAC', 'Manage Roles & Permissions', 'भूमिकाएं और अनुमतियां प्रबंधित करें'],
      ['academics.view', 'Academics', 'View Exam Taxonomy', 'परीक्षा श्रेणियां देखें'],
      ['academics.manage', 'Academics', 'Manage Categories, Exams, Subjects & Topics', 'परीक्षा, विषय और टॉपिक प्रबंधित करें'],
      ['cms.view', 'CMS', 'View CMS Pages & Sections', 'सीएमएस पेज देखें'],
      ['cms.manage', 'CMS', 'Manage Homepage & CMS Content', 'होमपेज और सीएमएस प्रबंधित करें'],
      ['settings.view', 'Settings', 'View System & Brand Settings', 'सिस्टम सेटिंग्स देखें'],
      ['settings.manage', 'Settings', 'Update Brand, SEO & System Settings', 'ब्रांड और सिस्टम सेटिंग्स बदलें'],
      ['audit.view', 'Security', 'Inspect Security Audit Logs', 'ऑडिट लॉग देखें'],
      ['support.manage', 'Support', 'Manage Student Support Tickets', 'सहायता टिकट प्रबंधित करें'],
      ['questions.manage', 'Examination', 'Manage Question Bank (Phase 2)', 'प्रश्न बैंक प्रबंधित करें (चरण 2)'],
      ['tests.manage', 'Examination', 'Manage Test Series (Phase 2)', 'टेस्ट सीरीज़ प्रबंधित करें (चरण 2)'],
      ['courses.manage', 'LMS', 'Manage Courses & Lessons (Phase 3)', 'कोर्स प्रबंधित करें (चरण 3)'],
      ['payments.manage', 'Monetization', 'Manage Orders & Payments (Phase 4)', 'भुगतान प्रबंधित करें (चरण 4)'],
      ['student.portal', 'Student', 'Access Student Learning Portal', 'छात्र पोर्टल एक्सेस करें'],
    ];
    for (const p of perms) insertPerm.run(...p);

    const roleMap = new Map<string, number>();
    for (const row of db.prepare('SELECT id, slug FROM roles').all() as Array<{ id: number; slug: string }>) {
      roleMap.set(row.slug, row.id);
    }
    const permMap = new Map<string, number>();
    for (const row of db.prepare('SELECT id, slug FROM permissions').all() as Array<{ id: number; slug: string }>) {
      permMap.set(row.slug, row.id);
    }
    const assign = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');

    const rolePermMatrix: Record<string, string[]> = {
      super_admin: Array.from(permMap.keys()),
      admin: [
        'dashboard.view', 'users.view', 'users.manage', 'roles.view',
        'academics.view', 'academics.manage', 'cms.view', 'cms.manage',
        'settings.view', 'audit.view', 'support.manage',
      ],
      content_manager: ['dashboard.view', 'cms.view', 'cms.manage', 'academics.view'],
      instructor: ['dashboard.view', 'academics.view', 'academics.manage', 'courses.manage'],
      question_manager: ['dashboard.view', 'academics.view', 'questions.manage', 'tests.manage'],
      student: ['student.portal'],
      support_executive: ['dashboard.view', 'users.view', 'support.manage'],
    };

    for (const [roleSlug, permSlugs] of Object.entries(rolePermMatrix)) {
      const rId = roleMap.get(roleSlug);
      if (!rId) continue;
      for (const pSlug of permSlugs) {
        const pId = permMap.get(pSlug);
        if (pId) assign.run(rId, pId);
      }
    }
  }

  // Optional env-configured Super Admin bootstrap (never hardcoded)
  const envAdminPass = (process.env.ADMIN_BOOTSTRAP_PASSWORD || '').trim();
  const envAdminEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'admin@taiyaridesk.in').trim().toLowerCase();
  if (envAdminPass.length >= 8) {
    const existingAdmin = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(envAdminEmail) as { id: number } | undefined;
    const superRole = db
      .prepare('SELECT id FROM roles WHERE slug = ?')
      .get('super_admin') as { id: number } | undefined;
    if (!existingAdmin && superRole) {
      const res = db
        .prepare(
          `INSERT INTO users (name, email, phone, password_hash, preferred_locale, status, email_verified_at)
           VALUES (?, ?, ?, ?, 'en', 'active', datetime('now'))`
        )
        .run('TaiyariDesk Super Admin', envAdminEmail, '+91 80024 19000', hashPassword(envAdminPass));
      db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(
        Number(res.lastInsertRowid),
        superRole.id
      );
    }
  }

  // Seed Settings idempotently (preserves existing customized values while adding new appearance keys)
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (setting_key, setting_group, setting_value) VALUES (?, ?, ?)'
  );
  const defaultSettings: Array<[string, string, string]> = [
    ['brand_name', 'branding', 'TaiyariDesk'],
    ['brand_tagline_en', 'branding', 'Learn • Prepare • Succeed'],
    ['brand_tagline_hi', 'branding', 'सीखें • तैयारी करें • सफल हों'],
    ['website_title', 'branding', 'TaiyariDesk — Competitive Exam Preparation Portal'],
    ['domain_name', 'branding', 'taiyaridesk.in'],
    ['logo_url', 'branding', ''],
    ['primary_color', 'branding', '#1d4ed8'],
    ['secondary_color', 'branding', '#0f172a'],
    ['accent_color', 'branding', '#15803d'],
    ['rgb_red_color', 'appearance', '#dc2626'],
    ['rgb_green_color', 'appearance', '#15803d'],
    ['rgb_blue_color', 'appearance', '#1d4ed8'],
    ['canvas_bg_color', 'appearance', '#f8fafc'],
    ['header_bg_color', 'header', '#1e3a8a'],
    ['header_text_color', 'header', '#ffffff'],
    ['header_active_color', 'header', '#fde047'],
    ['header_cta_bg_color', 'header', '#15803d'],
    ['header_cta_text_color', 'header', '#ffffff'],
    ['header_sticky', 'header', '1'],
    ['show_rgb_bar', 'header', '1'],
    ['brand_icon', 'header', 'graduation-cap'],
    ['brand_icon_style', 'header', 'badge'],
    ['show_nav_icons', 'header', '1'],
    ['nav_icon_position', 'header', 'left'],
    ['nav_layout', 'header', 'center'],
    ['nav_items_json', 'header', ''],
    ['show_header_language_switcher', 'header', '1'],
    ['default_locale', 'header', 'en'],
    ['enable_hover_animations', 'appearance', '1'],
    ['enable_page_loading_animation', 'appearance', '1'],
    ['enable_number_countup', 'appearance', '1'],
    ['number_countup_speed', 'appearance', 'fast'],
    ['card_palette_mode', 'appearance', 'rgb_cycle'],
    ['show_card_images', 'appearance', '1'],
    ['show_section_bg_image', 'appearance', '1'],
    ['catalog_bg_image_url', 'appearance', ''],
    ['announcement_enabled', 'header', '0'],
    ['announcement_text_en', 'header', 'New SSC CGL, RRB NTPC & JSSC 2026 Bilingual CBT Mock Tests are now live!'],
    ['announcement_text_hi', 'header', 'नए SSC CGL, RRB NTPC और JSSC 2026 द्विभाषी CBT मॉक टेस्ट अब लाइव हैं!'],
    ['announcement_bg_color', 'header', '#0f172a'],
    ['announcement_text_color', 'header', '#ffffff'],
    ['footer_bg_color', 'footer', '#020617'],
    ['footer_text_color', 'footer', '#cbd5e1'],
    ['admin_sidebar_bg_color', 'appearance', '#0f172a'],
    ['admin_sidebar_text_color', 'appearance', '#e2e8f0'],
    ['admin_sidebar_active_color', 'appearance', '#1d4ed8'],
    ['body_text_align', 'layout', 'justify'],
    ['font_scale', 'layout', 'normal'],
    ['ui_radius', 'layout', 'rounded'],
    ['contact_email', 'contact', 'support@taiyaridesk.in'],
    ['contact_phone', 'contact', '+91 80024 19000'],
    ['contact_address_en', 'contact', 'Kanke Road, Ranchi, Jharkhand 834008 & Mukherjee Nagar, New Delhi'],
    ['contact_address_hi', 'contact', 'कांके रोड, रांची, झारखंड 834008 एवं मुखर्जी नगर, नई दिल्ली'],
    ['smtp_host', 'smtp', 'mail.taiyaridesk.in'],
    ['smtp_port', 'smtp', '587'],
    ['smtp_username', 'smtp', ''],
    ['smtp_from_name', 'smtp', 'TaiyariDesk'],
    ['smtp_from_email', 'smtp', 'noreply@taiyaridesk.in'],
    ['seo_meta_description_en', 'seo', 'Bilingual competitive exam preparation for SSC, Railway, Teaching, JSSC, JPSC, and State Government examinations.'],
    ['seo_meta_description_hi', 'seo', 'SSC, रेलवे, शिक्षण, JSSC, JPSC और राज्य सरकारी परीक्षाओं के लिए द्विभाषी ऑनलाइन तैयारी मंच।'],
  ];
  for (const s of defaultSettings) insertSetting.run(...s);

  // Idempotent column migration for existing databases
  try {
    const examCols = db.prepare('PRAGMA table_info(exams)').all() as Array<{ name: string }>;
    if (!examCols.some((c) => c.name === 'thumbnail_url')) {
      db.exec("ALTER TABLE exams ADD COLUMN thumbnail_url TEXT DEFAULT ''");
    }
    const subjCols = db.prepare('PRAGMA table_info(subjects)').all() as Array<{ name: string }>;
    const missingSubjectCols: Array<[string, string]> = [
      ['subject_code', "TEXT DEFAULT ''"],
      ['icon_name', "TEXT DEFAULT 'BookOpen'"],
      ['image_url', "TEXT DEFAULT ''"],
    ];
    for (const [col, def] of missingSubjectCols) {
      if (!subjCols.some((c) => c.name === col)) {
        db.exec(`ALTER TABLE subjects ADD COLUMN ${col} ${def}`);
      }
    }
    const testimonialCols = db.prepare('PRAGMA table_info(testimonials)').all() as Array<{ name: string }>;
    const missingTestimonialCols: Array<[string, string]> = [
      ['exam_score', "TEXT DEFAULT ''"],
      ['state_ranking', "TEXT DEFAULT ''"],
      ['photo_url', "TEXT DEFAULT ''"],
      ['course_slug', "TEXT DEFAULT ''"],
      ['course_title_en', "TEXT DEFAULT ''"],
      ['course_title_hi', "TEXT DEFAULT ''"],
      ['course_image_url', "TEXT DEFAULT ''"],
      ['batch_year', "TEXT DEFAULT '2026'"],
      ['sort_order', 'INTEGER NOT NULL DEFAULT 0'],
    ];
    for (const [col, def] of missingTestimonialCols) {
      if (!testimonialCols.some((c) => c.name === col)) {
        db.exec(`ALTER TABLE testimonials ADD COLUMN ${col} ${def}`);
      }
    }
    // Backfill empty subject_code values deterministically
    const emptyCodeSubjects = db
      .prepare("SELECT id, slug FROM subjects WHERE subject_code IS NULL OR subject_code = ''")
      .all() as Array<{ id: number; slug: string }>;
    const updCode = db.prepare('UPDATE subjects SET subject_code = ? WHERE id = ?');
    for (const s of emptyCodeSubjects) {
      const code = s.slug.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || `SUB${s.id}`;
      updCode.run(code, s.id);
    }
  } catch {
    // ignore if table not ready
  }

  // Seed Exam Categories, Exams, Subjects, Topics
  const catCount = (db.prepare('SELECT COUNT(*) as c FROM exam_categories').get() as { c: number }).c;
  if (catCount === 0) {
    const insertCat = db.prepare(
      `INSERT INTO exam_categories (slug, name_en, name_hi, description_en, description_hi, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, 1)`
    );
    const categories = [
      ['ssc', 'SSC', 'एसएससी (SSC)', 'Staff Selection Commission central government recruitment examinations.', 'कर्मचारी चयन आयोग की केंद्र सरकार भर्ती परीक्षाएं।', 1],
      ['railway', 'Railway', 'रेलवे (RRB)', 'Indian Railways recruitment board technical and non-technical examinations.', 'भारतीय रेलवे भर्ती बोर्ड की तकनीकी और गैर-तकनीकी परीक्षाएं।', 2],
      ['teaching', 'Teaching', 'शिक्षण (TET/KVS)', 'Central and State Teacher Eligibility Tests and school recruitment exams.', 'केंद्रीय एवं राज्य शिक्षक पात्रता और विद्यालय भर्ती परीक्षाएं।', 3],
      ['jharkhand', 'Jharkhand', 'झारखंड राज्य परीक्षा', 'JSSC, JPSC, Jharkhand Police, and Jharkhand Teacher recruitment exams.', 'जेएसएससी, जेपीएससी, झारखंड पुलिस और शिक्षक भर्ती परीक्षाएं।', 4],
      ['other', 'Other Exams', 'अन्य प्रतियोगी परीक्षाएं', 'Banking, State PSC, Police Recruitment, and Defence examinations.', 'बैंकिंग, राज्य लोक सेवा, पुलिस भर्ती और रक्षा परीक्षाएं।', 5],
    ];
    for (const c of categories) insertCat.run(...c);

    const catMap = new Map<string, number>();
    for (const row of db.prepare('SELECT id, slug FROM exam_categories').all() as Array<{ id: number; slug: string }>) {
      catMap.set(row.slug, row.id);
    }

    const insertExam = db.prepare(
      `INSERT INTO exams (category_id, slug, name_en, name_hi, short_code, description_en, description_hi, conducting_body, exam_level, upcoming_date, is_popular, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );

    const examsData: Array<[string, string, string, string, string, string, string, string, string, string | null, number]> = [
      // SSC
      ['ssc', 'ssc-cgl', 'SSC CGL', 'एसएससी सीजीएल', 'CGL', 'Combined Graduate Level Tier I & II examination for Group B & C central posts.', 'केंद्र सरकार के ग्रुप B और C पदों के लिए संयुक्त स्नातक स्तरीय परीक्षा।', 'Staff Selection Commission', 'National', '2027-02-18', 1],
      ['ssc', 'ssc-chsl', 'SSC CHSL', 'एसएससी सीएचएसएल', 'CHSL', 'Combined Higher Secondary Level (10+2) for LDC, JSA, and DEO posts.', 'एलडीसी, जेएसए और डीईओ पदों के लिए संयुक्त उच्चतर माध्यमिक परीक्षा।', 'Staff Selection Commission', 'National', '2027-03-10', 1],
      ['ssc', 'ssc-mts', 'SSC MTS', 'एसएससी एमटीएस', 'MTS', 'Multi-Tasking (Non-Technical) Staff & Havaldar recruitment examination.', 'मल्टी-टास्किंग (गैर-तकनीकी) स्टाफ और हवलदार भर्ती परीक्षा।', 'Staff Selection Commission', 'National', '2027-04-05', 0],
      ['ssc', 'ssc-gd', 'SSC GD Constable', 'एसएससी जीडी कांस्टेबल', 'GD', 'Constable (GD) in CAPFs, SSF, and Rifleman (GD) in Assam Rifles.', 'केंद्रीय सशस्त्र पुलिस बलों और असम राइफल्स में कांस्टेबल भर्ती।', 'Staff Selection Commission', 'National', '2027-01-25', 1],
      ['ssc', 'ssc-cpo', 'SSC CPO', 'एसएससी सीपीओ', 'CPO', 'Sub-Inspector in Delhi Police and Central Armed Police Forces.', 'दिल्ली पुलिस और सीएपीएफ में उप-निरीक्षक भर्ती परीक्षा।', 'Staff Selection Commission', 'National', null, 0],
      ['ssc', 'ssc-stenographer', 'SSC Stenographer', 'एसएससी स्टेनोग्राफर', 'STENO', 'Stenographer Grade C & D computer-based examination and skill test.', 'स्टेनोग्राफर ग्रेड C और D कंप्यूटर आधारित एवं कौशल परीक्षा।', 'Staff Selection Commission', 'National', null, 0],
      // Railway
      ['railway', 'rrb-ntpc', 'RRB NTPC', 'आरआरबी एनटीपीसी', 'NTPC', 'Non-Technical Popular Categories CBT-1 & CBT-2 for Station Master & Clerks.', 'स्टेशन मास्टर और क्लर्क पदों के लिए गैर-तकनीकी लोकप्रिय श्रेणी परीक्षा।', 'Railway Recruitment Board', 'National', '2027-02-28', 1],
      ['railway', 'rrb-group-d', 'RRB Group D', 'आरआरबी ग्रुप डी', 'GRP-D', 'Level-1 railway track maintainer, assistant, and hospital attendant posts.', 'भारतीय रेलवे लेवल-1 पदों के लिए सीबीटी भर्ती परीक्षा।', 'Railway Recruitment Board', 'National', '2027-03-22', 1],
      ['railway', 'rrb-alp', 'RRB ALP', 'आरआरबी एएलपी', 'ALP', 'Assistant Loco Pilot technical CBT-1, CBT-2, and CBAT aptitude stage.', 'सहायक लोको पायलट तकनीकी एवं अभिरुचि परीक्षा।', 'Railway Recruitment Board', 'National', null, 0],
      ['railway', 'rrb-technician', 'RRB Technician', 'आरआरबी तकनीशियन', 'TECH', 'Technician Grade I Signal and Grade III technical posts across zones.', 'रेलवे जोन में तकनीशियन ग्रेड I और ग्रेड III पदों की भर्ती।', 'Railway Recruitment Board', 'National', null, 0],
      ['railway', 'rpf-constable-si', 'RPF Constable & SI', 'आरपीएफ कांस्टेबल और एसआई', 'RPF', 'Railway Protection Force Sub-Inspector and Constable recruitment.', 'रेलवे सुरक्षा बल उप-निरीक्षक और कांस्टेबल भर्ती परीक्षा।', 'Railway Protection Force', 'National', null, 0],
      // Teaching
      ['teaching', 'ctet', 'CTET', 'सीटीईटी (CTET)', 'CTET', 'Central Teacher Eligibility Test Paper I (Primary) and Paper II (Elementary).', 'केंद्रीय शिक्षक पात्रता परीक्षा पेपर I और पेपर II।', 'CBSE', 'National', '2027-01-31', 1],
      ['teaching', 'jtet', 'JTET', 'जेटीईटी (JTET)', 'JTET', 'Jharkhand Teacher Eligibility Test for Class 1–5 and Class 6–8 teachers.', 'झारखंड शिक्षक पात्रता परीक्षा कक्षा 1-5 और 6-8 के लिए।', 'JAC Jharkhand', 'State', '2027-03-14', 1],
      ['teaching', 'kvs', 'KVS PRT / TGT / PGT', 'केवीएस शिक्षक भर्ती', 'KVS', 'Kendriya Vidyalaya Sangathan national teaching recruitment examination.', 'केंद्रीय विद्यालय संगठन राष्ट्रीय शिक्षक भर्ती परीक्षा।', 'KVS', 'National', null, 0],
      ['teaching', 'dsssb', 'DSSSB', 'डीएसएसएसबी', 'DSSSB', 'Delhi Subordinate Services Selection Board teaching and non-teaching exams.', 'दिल्ली अधीनस्थ सेवा चयन बोर्ड शिक्षक भर्ती परीक्षा।', 'DSSSB', 'State', null, 0],
      ['teaching', 'state-tet', 'State TET', 'राज्य टीईटी', 'STET', 'UPTET, BTET, REET, and HTET bilingual preparation syllabus.', 'यूपीटीईटी, बीटीईटी, रीट और एचटीईटी द्विभाषी तैयारी।', 'State Education Boards', 'State', null, 0],
      // Jharkhand
      ['jharkhand', 'jssc-cgl', 'JSSC CGL', 'जेएसएससी सीजीएल', 'JSSC', 'Jharkhand General Graduate Level Combined Competitive Examination.', 'झारखंड सामान्य स्नातक योग्यताधारी संयुक्त प्रतियोगिता परीक्षा।', 'JSSC', 'State', '2027-02-09', 1],
      ['jharkhand', 'jpsc', 'JPSC Combined Civil Services', 'जेपीएससी सिविल सेवा', 'JPSC', 'Jharkhand Public Service Commission Prelims & Mains civil services.', 'झारखंड लोक सेवा आयोग प्रारंभिक एवं मुख्य सिविल सेवा परीक्षा।', 'JPSC', 'State', '2027-04-12', 1],
      ['jharkhand', 'jharkhand-police', 'Jharkhand Police Constable', 'झारखंड पुलिस कांस्टेबल', 'JHPOL', 'Jharkhand Excise & District Police Constable written and physical test.', 'झारखंड जिला पुलिस एवं उत्पाद सिपाही भर्ती परीक्षा।', 'JSSC', 'State', null, 0],
      ['jharkhand', 'jharkhand-teacher', 'Jharkhand Teacher Recruitment', 'झारखंड सहायक आचार्य', 'JTCHR', 'Jharkhand Trained Primary & Upper Primary Assistant Teacher (Sahayak Acharya).', 'झारखंड प्रशिक्षित प्राथमिक एवं उच्च प्राथमिक सहायक आचार्य भर्ती।', 'JSSC', 'State', null, 0],
      // Other
      ['other', 'banking-ibps-sbi', 'Banking (IBPS / SBI PO & Clerk)', 'बैंकिंग (IBPS / SBI)', 'BANK', 'Public sector bank Probationary Officer and Clerical cadre Prelims & Mains.', 'सार्वजनिक क्षेत्र के बैंकों में पीओ और क्लर्क परीक्षा।', 'IBPS / SBI', 'National', '2027-03-04', 1],
      ['other', 'state-govt-exams', 'State Government Exams', 'राज्य सरकार परीक्षाएं', 'STATE', 'BPSC, UPPSC, MPPSC, and state secretariat recruitment syllabus.', 'बीपीएससी, यूपीपीएससी और राज्य सचिवालय भर्ती पाठ्यक्रम।', 'State PSCs', 'State', null, 0],
      ['other', 'police-recruitment', 'Police Recruitment', 'पुलिस भर्ती परीक्षा', 'POL', 'State Police SI and Constable general awareness, reasoning, and law.', 'राज्य पुलिस दरोगा और सिपाही भर्ती परीक्षा तैयारी।', 'State Police Boards', 'State', null, 0],
      ['other', 'defence-cds-nda', 'Defence (CDS / NDA / AFCAT)', 'रक्षा परीक्षाएं (CDS/NDA)', 'DEF', 'UPSC CDS, NDA, and Air Force Common Admission Test preparation.', 'यूपीएससी सीडीएस, एनडीए और एएफकैट रक्षा परीक्षा तैयारी।', 'UPSC / IAF', 'National', null, 0],
    ];

    for (const e of examsData) {
      const cId = catMap.get(e[0]);
      if (cId) {
        insertExam.run(cId, e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[8], e[9], e[10]);
      }
    }

    const examMap = new Map<string, number>();
    for (const row of db.prepare('SELECT id, slug FROM exams').all() as Array<{ id: number; slug: string }>) {
      examMap.set(row.slug, row.id);
    }

    const insertSubject = db.prepare(
      `INSERT INTO subjects (exam_id, slug, name_en, name_hi, description_en, description_hi, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );
    const insertTopic = db.prepare(
      `INSERT INTO topics (subject_id, slug, name_en, name_hi, weightage_note, difficulty, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );

    const syllabusTree: Array<{
      examSlug: string;
      subjects: Array<{
        slug: string;
        en: string;
        hi: string;
        descEn: string;
        descHi: string;
        topics: Array<[string, string, string, string, string]>;
      }>;
    }> = [
      {
        examSlug: 'ssc-cgl',
        subjects: [
          {
            slug: 'quantitative-aptitude',
            en: 'Quantitative Aptitude',
            hi: 'मात्रात्मक अभिरुचि (गणित)',
            descEn: 'Arithmetic, algebra, geometry, trigonometry, and data interpretation.',
            descHi: 'अंकगणित, बीजगणित, ज्यामिति, त्रिकोणमिति और डेटा व्याख्या।',
            topics: [
              ['percentage-profit-loss', 'Percentage, Profit & Loss', 'प्रतिशत, लाभ और हानि', '4–5 Qs in Tier-I', 'Medium'],
              ['time-work-pipes', 'Time, Work & Pipes', 'समय, कार्य और नल-टंकी', '2–3 Qs in Tier-I', 'Easy'],
              ['trigonometry-identities', 'Trigonometry & Heights', 'त्रिकोणमिति और ऊंचाई-दूरी', '3–4 Qs in Tier-I', 'Hard'],
              ['geometry-mensuration', 'Geometry & Mensuration 2D/3D', 'ज्यामिति और क्षेत्रमिति', '5–6 Qs in Tier-I', 'Hard'],
            ],
          },
          {
            slug: 'general-intelligence-reasoning',
            en: 'General Intelligence & Reasoning',
            hi: 'सामान्य बुद्धिमत्ता एवं तर्कशक्ति',
            descEn: 'Verbal, non-verbal, analytical puzzles, and coding-decoding.',
            descHi: 'शाब्दिक, अशाब्दिक तर्क, कोडिंग-डिकोडिंग और पहेलियां।',
            topics: [
              ['analogy-classification', 'Number & Word Analogy', 'सादृश्यता और वर्गीकरण', '4 Qs per set', 'Easy'],
              ['syllogism-venn', 'Syllogism & Venn Diagrams', 'न्याय निगमन और वेन आरेख', '2–3 Qs per set', 'Medium'],
              ['coding-decoding', 'Coding-Decoding & Series', 'कोडिंग-डिकोडिंग और श्रृंखला', '4–5 Qs per set', 'Medium'],
            ],
          },
          {
            slug: 'general-awareness',
            en: 'General Awareness',
            hi: 'सामान्य जागरूकता',
            descEn: 'Indian Polity, History, Geography, Economics, Static GK, and Current Affairs.',
            descHi: 'भारतीय राजव्यवस्था, इतिहास, भूगोल, अर्थशास्त्र और समसामयिकी।',
            topics: [
              ['indian-polity-constitution', 'Indian Constitution & Articles', 'भारतीय संविधान और अनुच्छेद', '4–5 Qs in Tier-I', 'Medium'],
              ['modern-indian-history', 'Modern Indian History (1857–1947)', 'आधुनिक भारतीय इतिहास', '3–4 Qs in Tier-I', 'Medium'],
              ['science-everyday', 'General Science (Physics, Chemistry, Bio)', 'सामान्य विज्ञान', '4–5 Qs in Tier-I', 'Easy'],
            ],
          },
          {
            slug: 'english-comprehension',
            en: 'English Comprehension',
            hi: 'अंग्रेजी बोधगम्यता',
            descEn: 'Grammar error spotting, vocabulary, cloze test, and reading comprehension.',
            descHi: 'व्याकरण त्रुटि, शब्दावली, क्लोज़ टेस्ट और अपठित गद्यांश।',
            topics: [
              ['error-spotting-grammar', 'Error Spotting & Sentence Improvement', 'वाक्य सुधार और व्याकरण', '5–6 Qs', 'Medium'],
              ['cloze-test-rc', 'Cloze Test & Reading Passage', 'क्लोज़ टेस्ट और गद्यांश', '5 Qs', 'Medium'],
            ],
          },
        ],
      },
      {
        examSlug: 'rrb-ntpc',
        subjects: [
          {
            slug: 'mathematics',
            en: 'Mathematics',
            hi: 'गणित',
            descEn: 'Number system, ratio, simple & compound interest, and elementary statistics.',
            descHi: 'संख्या पद्धति, अनुपात, साधारण एवं चक्रवृद्धि ब्याज और सांख्यिकी।',
            topics: [
              ['number-system-lcm', 'Number System, LCM & HCF', 'संख्या पद्धति, ल.स. और म.स.', '4–5 Qs', 'Easy'],
              ['si-ci', 'Simple & Compound Interest', 'साधारण और चक्रवृद्धि ब्याज', '3 Qs', 'Medium'],
              ['speed-time-train', 'Time, Speed, Distance & Trains', 'समय, चाल, दूरी और रेलगाड़ी', '3–4 Qs', 'Medium'],
            ],
          },
          {
            slug: 'general-science-gk',
            en: 'General Awareness & Science',
            hi: 'सामान्य विज्ञान और जागरूकता',
            descEn: 'NCERT Class 10 Science, Railways GK, and National Current Affairs.',
            descHi: 'एनसीईआरटी कक्षा 10 विज्ञान, रेलवे जीके और समसामयिकी।',
            topics: [
              ['physics-optics-electricity', 'Optics, Force & Electricity', 'प्रकाशिकी, बल और विद्युत', '5 Qs', 'Medium'],
              ['indian-railways-gk', 'Indian Railways Heritage & Zones', 'भारतीय रेलवे जोन और सामान्य ज्ञान', '2–3 Qs', 'Easy'],
            ],
          },
        ],
      },
      {
        examSlug: 'ctet',
        subjects: [
          {
            slug: 'child-development-pedagogy',
            en: 'Child Development & Pedagogy',
            hi: 'बाल विकास एवं शिक्षाशास्त्र',
            descEn: 'Growth stages, Piaget, Vygotsky, Kohlberg, inclusive education, and NEP 2020.',
            descHi: 'विकास के चरण, पियाजे, वाइगोत्स्की, समावेशी शिक्षा और NEP 2020।',
            topics: [
              ['piaget-vygotsky', 'Cognitive & Social Development Theories', 'संज्ञानात्मक और सामाजिक विकास सिद्धांत', '6–8 Qs', 'Medium'],
              ['inclusive-education-nep', 'Inclusive Education & NEP 2020', 'समावेशी शिक्षा और एनईपी 2020', '5 Qs', 'Easy'],
            ],
          },
          {
            slug: 'environmental-studies',
            en: 'Environmental Studies (EVS)',
            hi: 'पर्यावरण अध्ययन (EVS)',
            descEn: 'NCERT Class 3–5 thematic EVS content and pedagogical methods.',
            descHi: 'एनसीईआरटी कक्षा 3-5 पर्यावरण विषयवस्तु और शिक्षण विधियां।',
            topics: [
              ['family-shelter-food', 'Family, Shelter, Food & Water', 'परिवार, आश्रय, भोजन और जल', '8–10 Qs', 'Easy'],
              ['evs-pedagogy', 'EVS Pedagogy & Field Learning', 'पर्यावरण शिक्षणशास्त्र', '10–15 Qs', 'Medium'],
            ],
          },
        ],
      },
      {
        examSlug: 'jssc-cgl',
        subjects: [
          {
            slug: 'jharkhand-gk',
            en: 'Jharkhand General Knowledge',
            hi: 'झारखंड सामान्य ज्ञान',
            descEn: 'History of Jharkhand, tribal movements, CNT/SPT Acts, minerals, and culture.',
            descHi: 'झारखंड का इतिहास, जनजातीय आंदोलन, खनिज संपदा और संस्कृति।',
            topics: [
              ['tribal-movements-jharkhand', 'Santhal Hul, Birsa Ulgulan & Statehood', 'संथाल हूल, बिरसा उलगुलान और राज्य आंदोलन', '8–10 Qs', 'Medium'],
              ['jharkhand-geography-minerals', 'Chotanagpur Plateau, Rivers & Minerals', 'छोटानागपुर पठार, नदियां और खनिज', '6–8 Qs', 'Medium'],
            ],
          },
          {
            slug: 'computer-knowledge',
            en: 'Computer Knowledge',
            hi: 'कंप्यूटर का ज्ञान',
            descEn: 'Computer fundamentals, MS Office, networking, internet, and cybersecurity.',
            descHi: 'कंप्यूटर मूल बातें, एमएस ऑफिस, नेटवर्किंग और साइबर सुरक्षा।',
            topics: [
              ['ms-office-shortcuts', 'MS Word, Excel & PowerPoint Essentials', 'एमएस वर्ड, एक्सेल और शॉर्टकट', '5–6 Qs', 'Easy'],
              ['networking-internet', 'Internet Protocols & Cyber Safety', 'इंटरनेट प्रोटोकॉल और साइबर सुरक्षा', '4–5 Qs', 'Medium'],
            ],
          },
        ],
      },
      {
        examSlug: 'jpsc',
        subjects: [
          {
            slug: 'jpsc-gs-paper-2',
            en: 'Jharkhand Specific GS (Paper II)',
            hi: 'झारखंड विशेष सामान्य अध्ययन (पेपर II)',
            descEn: 'Dedicated 100-question paper on Jharkhand governance, land laws, and economy.',
            descHi: 'झारखंड शासन व्यवस्था, भूमि कानून (CNT/SPT) और अर्थव्यवस्था पर 100 प्रश्न।',
            topics: [
              ['cnt-spt-acts', 'CNT Act 1908 & SPT Act 1949', 'सीएनटी अधिनियम 1908 और एसपीटी अधिनियम 1949', '12 Qs', 'Hard'],
              ['jharkhand-governance', 'Munda, Nagvanshi, Parha & Manjhi Governance', 'पारंपरिक शासन व्यवस्थाएं', '8 Qs', 'Medium'],
            ],
          },
        ],
      },
    ];

    for (const branch of syllabusTree) {
      const eId = examMap.get(branch.examSlug);
      if (!eId) continue;
      let sIdx = 1;
      for (const s of branch.subjects) {
        const res = insertSubject.run(eId, s.slug, s.en, s.hi, s.descEn, s.descHi, sIdx++);
        const subjectId = Number(res.lastInsertRowid);
        let tIdx = 1;
        for (const t of s.topics) {
          insertTopic.run(subjectId, t[0], t[1], t[2], t[3], t[4], tIdx++);
        }
      }
    }
  }

  // Seed Instructors
  const instCount = (db.prepare('SELECT COUNT(*) as c FROM instructors').get() as { c: number }).c;
  if (instCount === 0) {
    const insertInst = db.prepare(
      `INSERT INTO instructors (name_en, name_hi, specialization_en, specialization_hi, experience_years, qualification, bio_en, bio_hi, avatar_url, is_featured, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const faculty = [
      [
        'Prof. Rajeshwar Verma',
        'प्रो. राजेश्वर वर्मा',
        'Quantitative Aptitude & Advanced Maths',
        'मात्रात्मक अभिरुचि एवं उच्च गणित',
        12,
        'M.Sc. Mathematics, Former SSC CGL Mentor',
        'Guided over 18,000 SSC CGL and RRB NTPC aspirants with visual shortcut derivations and structured NCERT-to-Tier-II practice sheets.',
        'विजुअल शॉर्टकट और व्यवस्थित अभ्यास शीट्स के माध्यम से 18,000+ एसएससी सीजीएल और रेलवे छात्रों का मार्गदर्शन।',
        '/src/assets/images/faculty_quant_1796658836948.jpg',
        1,
      ],
      [
        'Dr. Ananya Deshmukh',
        'डॉ. अनन्या देशमुख',
        'Indian Polity, History & Jharkhand GS',
        'भारतीय राजव्यवस्था, इतिहास एवं झारखंड जीएस',
        10,
        'Ph.D. Modern History, State PSC Faculty',
        'Specializes in bilingual General Studies, CNT/SPT Act breakdowns for JPSC/JSSC, and memory-anchored constitutional articles.',
        'द्विभाषी सामान्य अध्ययन, जेपीएससी/जेएसएससी के लिए सीएनटी/एसपीटी अधिनियम और संविधान अनुच्छेदों की विशेषज्ञ।',
        '/src/assets/images/faculty_gk_1796658836411.jpg',
        2,
      ],
      [
        'Arvind Kumar Sinha',
        'अरविंद कुमार सिन्हा',
        'Reasoning, Pedagogy & Exam Strategy',
        'तर्कशक्ति, शिक्षाशास्त्र एवं परीक्षा रणनीति',
        9,
        'M.Ed., B.Tech, CTET & Banking Coach',
        'Designs bilingual reasoning drills, CTET child development modules, and exam-day time management blueprints.',
        'द्विभाषी रीजनिंग अभ्यास, सीटीईटी बाल विकास मॉड्यूल और परीक्षा समय प्रबंधन रणनीति के विशेषज्ञ।',
        '/src/assets/images/faculty_reasoning_1796658841303.jpg',
        3,
      ],
    ];
    for (const f of faculty) insertInst.run(...f);
  }

  // Seed Homepage Sections (CMS controlled)
  const secCount = (db.prepare('SELECT COUNT(*) as c FROM homepage_sections').get() as { c: number }).c;
  if (secCount === 0) {
    const insertSec = db.prepare(
      `INSERT INTO homepage_sections (section_key, title_en, title_hi, subtitle_en, subtitle_hi, cta_label_en, cta_label_hi, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    const sections = [
      [
        'hero',
        'Structured preparation for every government exam in India.',
        'भारत की हर सरकारी परीक्षा के लिए सटीक और व्यवस्थित तैयारी।',
        'Explore database-driven syllabi, bilingual Hindi & English topic roadmaps, test series blueprints, and guided study tracks for SSC, Railway, Teaching, JSSC & JPSC.',
        'एसएससी, रेलवे, शिक्षण, जेएसएससी और जेपीएससी के लिए द्विभाषी पाठ्यक्रम, विषयवार रोडमैप, टेस्ट सीरीज़ और अध्ययन सामग्री एक ही मंच पर।',
        'Start Free Preparation',
        'निःशुल्क तैयारी शुरू करें',
        1,
      ],
      [
        'popular_exams',
        'Popular Examination Categories',
        'लोकप्रिय परीक्षा श्रेणियां',
        'Browse official exam hierarchies, subjects, and high-weightage topics updated from our academic database.',
        'हमारे अकादमिक डेटाबेस से सीधे परीक्षा पाठ्यक्रम, विषय और महत्वपूर्ण टॉपिक देखें।',
        'Explore All Exams',
        'सभी परीक्षाएं देखें',
        2,
      ],
      [
        'featured_catalog',
        'Test Series, Courses & Study Notes Roadmap',
        'टेस्ट सीरीज़, कोर्स और स्टडी नोट्स रोडमैप',
        'Planned free mock tests, structured video batches, and bilingual PDF compendiums aligned to the 2027 exam calendar.',
        '2027 परीक्षा कैलेंडर के अनुसार निःशुल्क मॉक टेस्ट, वीडियो बैच और द्विभाषी पीडीएफ नोट्स।',
        'View Exam Calendar',
        'परीक्षा कैलेंडर देखें',
        3,
      ],
      [
        'upcoming_exams',
        'Upcoming Examination Schedule',
        'आगामी परीक्षा कैलेंडर',
        'Track tentative dates, conducting bodies, and jump directly into subject-wise topic syllabi.',
        'संभावित तिथियां, आयोजक संस्थाएं देखें और सीधे विषयवार पाठ्यक्रम पर जाएं।',
        'Open Syllabus',
        'पाठ्यक्रम खोलें',
        4,
      ],
      [
        'faculty',
        'Meet Your Academic Faculty',
        'हमारे अनुभवी शिक्षक',
        'Subject specialists crafting bilingual explanations, previous-year analyses, and disciplined study plans.',
        'द्विभाषी व्याख्या, विगत वर्षों के प्रश्न विश्लेषण और अनुशासित अध्ययन योजना तैयार करने वाले विशेषज्ञ।',
        'View All Mentors',
        'सभी शिक्षक देखें',
        5,
      ],
      [
        'testimonials',
        'Verified Aspirant Outcomes',
        'सफल अभ्यर्थियों के अनुभव',
        'Real preparation journeys built on daily bilingual practice and syllabus-first discipline.',
        'दैनिक द्विभाषी अभ्यास और पाठ्यक्रम-केंद्रित अनुशासन पर आधारित वास्तविक सफलता की कहानियां।',
        'Join as a Student',
        'छात्र के रूप में जुड़ें',
        6,
      ],
      [
        'faq',
        'Frequently Asked Questions',
        'अक्सर पूछे जाने वाले प्रश्न',
        'Clear answers on bilingual switching, exam categories, student accounts, and upcoming test modules.',
        'द्विभाषी माध्यम, परीक्षा श्रेणियों, छात्र खाते और आगामी मॉक टेस्ट के बारे में स्पष्ट उत्तर।',
        'Contact Support',
        'सहायता से संपर्क करें',
        7,
      ],
    ];
    for (const s of sections) insertSec.run(...s);
  }

  // Seed CMS Pages
  const pageCount = (db.prepare('SELECT COUNT(*) as c FROM pages').get() as { c: number }).c;
  if (pageCount === 0) {
    const insertPage = db.prepare(
      `INSERT INTO pages (slug, page_type, title_en, title_hi, excerpt_en, excerpt_hi, body_en, body_hi, meta_title_en, meta_title_hi, meta_description_en, meta_description_hi, is_published)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    const pages = [
      [
        'about-us',
        'cms',
        'About TaiyariDesk',
        'तैयारीडेस्क के बारे में',
        'Building an accessible, bilingual competitive exam preparation ecosystem for aspirants across India.',
        'भारत भर के अभ्यर्थियों के लिए सुलभ और द्विभाषी प्रतियोगी परीक्षा तैयारी मंच।',
        'TaiyariDesk (Learn • Prepare • Succeed) is engineered for serious aspirants preparing for SSC, Railway (RRB), Teaching (CTET, JTET, KVS, DSSSB), Jharkhand (JSSC, JPSC), Banking, and State Government examinations.\n\nOur Phase 1 foundation establishes a normalized, database-driven academic syllabus across Hindi and English, role-based academic governance, verified student portals, and transparent preparation tracking—architected to scale cleanly to 100,000+ registered learners.',
        'तैयारीडेस्क (सीखें • तैयारी करें • सफल हों) एसएससी, रेलवे (आरआरबी), शिक्षण (सीटीईटी, जेटीईटी, केवीएस), झारखंड (जेएसएससी, जेपीएससी), बैंकिंग और राज्य सरकारी परीक्षाओं की तैयारी करने वाले गंभीर अभ्यर्थियों के लिए बनाया गया है।\n\nहमारा चरण 1 फाउंडेशन हिंदी और अंग्रेजी में पूर्णतः डेटाबेस-आधारित पाठ्यक्रम, भूमिका-आधारित प्रबंधन और सुरक्षित छात्र पोर्टल प्रदान करता है।',
        'About Us — TaiyariDesk',
        'हमारे बारे में — तैयारीडेस्क',
        'Learn about TaiyariDesk mission, bilingual pedagogy, and competitive exam architecture.',
        'तैयारीडेस्क के मिशन और द्विभाषी परीक्षा तैयारी प्रणाली के बारे में जानें।',
      ],
      [
        'current-affairs',
        'article',
        'Current Affairs & Exam Digest',
        'समसामयिकी एवं परीक्षा डाइजेस्ट',
        'Curated monthly national, economic, and state-level updates relevant to SSC, RRB, and JPSC.',
        'एसएससी, रेलवे और जेपीएससी के लिए महत्वपूर्ण राष्ट्रीय, आर्थिक और राज्य स्तरीय समसामयिकी।',
        '1. Union Budget & Economic Survey Highlights: Key fiscal indicators, infrastructure corridors, and digital public infrastructure initiatives commonly tested in SSC CGL and Banking GA.\n\n2. Jharkhand State Updates: Industrial policy revisions, renewable energy parks in Chotanagpur, and tribal heritage conservation milestones relevant to JPSC Paper II and JSSC CGL.\n\n3. Science & Space Missions: ISRO launch calendar, Gaganyaan crew module tests, and National Quantum Mission updates for RRB NTPC and CDS.',
        '1. केंद्रीय बजट और आर्थिक सर्वेक्षण मुख्य बिंदु: राजकोषीय संकेतक, बुनियादी ढांचा परियोजनाएं और डिजिटल पब्लिक इंफ्रास्ट्रक्चर जो एसएससी सीजीएल और बैंकिंग में पूछे जाते हैं।\n\n2. झारखंड राज्य अपडेट: औद्योगिक नीति संशोधन, नवीकरणीय ऊर्जा पहल और जनजातीय विरासत संरक्षण जो जेपीएससी और जेएसएससी के लिए उपयोगी हैं।\n\n3. विज्ञान और अंतरिक्ष: इसरो प्रक्षेपण कैलेंडर, गगनयान परीक्षण और राष्ट्रीय क्वांटम मिशन।',
        'Current Affairs — TaiyariDesk',
        'समसामयिकी — तैयारीडेस्क',
        'Bilingual current affairs digest for SSC, Railway, and State PSC exams.',
        'एसएससी, रेलवे और राज्य पीएससी के लिए द्विभाषी समसामयिकी।',
      ],
      [
        'privacy-policy',
        'legal',
        'Privacy Policy',
        'गोपनीयता नीति',
        'How TaiyariDesk protects student accounts, academic progress, and personal information.',
        'तैयारीडेस्क छात्र खातों, शैक्षणिक प्रगति और व्यक्तिगत जानकारी की सुरक्षा कैसे करता है।',
        'We collect only the information required to operate your TaiyariDesk learning account: name, email address, optional phone number, language preference, and target exam selection.\n\nPasswords are stored exclusively using salted cryptographic hashing (scrypt / bcrypt). We never sell student contact details to third-party advertisers, and private study materials are restricted to authorized accounts.',
        'हम केवल आपके तैयारीडेस्क खाते को संचालित करने के लिए आवश्यक जानकारी एकत्र करते हैं: नाम, ईमेल पता, वैकल्पिक फोन नंबर, भाषा प्राथमिकता और लक्षित परीक्षा।\n\nपासवर्ड सुरक्षित क्रिप्टोग्राफिक हैशिंग के साथ संग्रहीत किए जाते हैं। हम कभी भी छात्रों का डेटा तीसरे पक्ष को नहीं बेचते।',
        'Privacy Policy — TaiyariDesk',
        'गोपनीयता नीति — तैयारीडेस्क',
        'TaiyariDesk student data privacy and security policy.',
        'तैयारीडेस्क छात्र डेटा गोपनीयता और सुरक्षा नीति।',
      ],
      [
        'terms-and-conditions',
        'legal',
        'Terms & Conditions',
        'नियम एवं शर्तें',
        'Platform usage rules, academic integrity standards, and account governance.',
        'प्लेटफ़ॉर्म उपयोग नियम, अकादमिक ईमानदारी और खाता संचालन शर्तें।',
        'By registering on TaiyariDesk, learners agree to maintain single-user account integrity, refrain from automated scraping or unauthorized redistribution of question banks and study PDFs, and abide by examination conduct rules during scheduled assessments.\n\nAdministrative privileges are strictly audited and enforced through role-based access controls.',
        'तैयारीडेस्क पर पंजीकरण करके, छात्र एकल-उपयोगकर्ता खाते की अखंडता बनाए रखने, प्रश्न बैंक या पीडीएफ के अनधिकृत वितरण से बचने और परीक्षा नियमों का पालन करने के लिए सहमत होते हैं।',
        'Terms & Conditions — TaiyariDesk',
        'नियम एवं शर्तें — तैयारीडेस्क',
        'Terms of service for TaiyariDesk competitive examination portal.',
        'तैयारीडेस्क प्रतियोगी परीक्षा पोर्टल की सेवा शर्तें।',
      ],
      [
        'refund-policy',
        'legal',
        'Refund Policy',
        'रिफंड नीति',
        'Transparent refund guidelines for upcoming paid test series, courses, and digital study packs.',
        'आगामी सशुल्क टेस्ट सीरीज़, कोर्स और डिजिटल नोट्स के लिए पारदर्शी रिफंड दिशानिर्देश।',
        'All Phase 1 foundation syllabus exploration and student account features are completely free.\n\nWhen paid Test Series, Courses, and PDF Bundles launch in Phase 4 with Razorpay server-verified checkout, duplicate payments or unconsumed packages requested within 7 days of purchase will be eligible for full reconciliation and refund through the original payment method.',
        'चरण 1 के सभी पाठ्यक्रम और छात्र खाता सुविधाएं पूर्णतः निःशुल्क हैं।\n\nचरण 4 में सशुल्क कोर्स और टेस्ट सीरीज़ शुरू होने पर, डुप्लिकेट भुगतान या 7 दिनों के भीतर बिना उपयोग किए गए पैकेज पर पारदर्शी रिफंड प्रदान किया जाएगा।',
        'Refund Policy — TaiyariDesk',
        'रिफंड नीति — तैयारीडेस्क',
        'Refund and payment reconciliation policy at TaiyariDesk.',
        'तैयारीडेस्क की रिफंड और भुगतान नीति।',
      ],
      [
        'disclaimer',
        'legal',
        'Disclaimer',
        'अस्वीकरण',
        'Independent educational portal notice regarding government examination bodies.',
        'सरकारी परीक्षा संस्थाओं के संबंध में स्वतंत्र शैक्षणिक पोर्टल सूचना।',
        'TaiyariDesk is an independent online educational and examination preparation platform. We are not affiliated with, endorsed by, or officially connected to SSC, RRB, CBSE, JSSC, JPSC, IBPS, UPSC, or any government agency.\n\nAll official exam notifications, admit cards, and final results should always be verified on the respective official government portals.',
        'तैयारीडेस्क एक स्वतंत्र ऑनलाइन शिक्षा और परीक्षा तैयारी मंच है। हम एसएससी, आरआरबी, सीबीएसई, जेएसएससी, जेपीएससी, आईबीपीएस या किसी भी सरकारी संस्था से आधिकारिक रूप से संबद्ध नहीं हैं।\n\nसभी आधिकारिक अधिसूचनाएं और परिणाम संबंधित सरकारी वेबसाइटों पर सत्यापित करें।',
        'Disclaimer — TaiyariDesk',
        'अस्वीकरण — तैयारीडेस्क',
        'Official disclaimer for TaiyariDesk educational portal.',
        'तैयारीडेस्क शैक्षणिक पोर्टल का आधिकारिक अस्वीकरण।',
      ],
    ];
    for (const p of pages) insertPage.run(...p);
  }

  // Seed FAQs
  const faqCount = (db.prepare('SELECT COUNT(*) as c FROM faqs').get() as { c: number }).c;
  if (faqCount === 0) {
    const insertFaq = db.prepare(
      'INSERT INTO faqs (question_en, question_hi, answer_en, answer_hi, sort_order, is_active) VALUES (?, ?, ?, ?, ?, 1)'
    );
    const faqs = [
      [
        'Can I switch between Hindi and English anytime without losing my account?',
        'क्या मैं अपना खाता खोए बिना कभी भी हिंदी और अंग्रेजी के बीच स्विच कर सकता/सकती हूं?',
        'Yes. TaiyariDesk uses a unified bilingual database so a single student account seamlessly switches between English and Hindi across navigation, exam syllabi, and dashboards.',
        'हां। तैयारीडेस्क एक एकीकृत द्विभाषी डेटाबेस का उपयोग करता है, जिससे एक ही छात्र खाते से आप अंग्रेजी और हिंदी के बीच कभी भी स्विच कर सकते हैं।',
        1,
      ],
      [
        'Which competitive examinations are included in Phase 1?',
        'चरण 1 में कौन सी प्रतियोगी परीक्षाएं शामिल हैं?',
        'Phase 1 ships with complete structured categories and syllabi for SSC (CGL, CHSL, MTS, GD, CPO, Stenographer), Railway (RRB NTPC, Group D, ALP, Technician, RPF), Teaching (CTET, JTET, KVS, DSSSB, State TET), Jharkhand (JSSC, JPSC, Police, Teacher), Banking, and Defence.',
        'चरण 1 में एसएससी, रेलवे (आरआरबी), शिक्षण (सीटीईटी, जेटीईटी, केवीएस), झारखंड (जेएसएससी, जेपीएससी, पुलिस, शिक्षक), बैंकिंग और रक्षा परीक्षाओं की पूरी संरचना शामिल है।',
        2,
      ],
      [
        'When will the CBT Mock Test Engine and Video Courses activate?',
        'सीबीटी मॉक टेस्ट इंजन और वीडियो कोर्स कब सक्रिय होंगे?',
        'Phase 1 establishes the core authentication, RBAC, academic taxonomy, CMS, and student/admin dashboards. Phase 2 activates the full CBT examination engine and question bank; Phase 3 activates video courses and protected PDFs; Phase 4 adds Razorpay checkout.',
        'चरण 1 में प्रमाणीकरण, आरबीएसी, परीक्षा पाठ्यक्रम, सीएमएस और डैशबोर्ड तैयार हैं। चरण 2 में सीबीटी मॉक टेस्ट इंजन, चरण 3 में वीडियो कोर्स व पीडीएफ और चरण 4 में रेज़रपे भुगतान सक्रिय होंगे।',
        3,
      ],
      [
        'How is my student account secured?',
        'मेरा छात्र खाता कैसे सुरक्षित रहता है?',
        'All passwords are cryptographically hashed using salted scrypt, sessions are verified server-side, administrative endpoints enforce strict role permissions, and critical actions are logged in the security audit trail.',
        'सभी पासवर्ड सुरक्षित क्रिप्टोग्राफिक हैशिंग से संरक्षित हैं, सत्र सर्वर पर सत्यापित होते हैं और सभी एडमिन कार्यों पर सख्त अनुमति नियंत्रण लागू है।',
        4,
      ],
    ];
    for (const f of faqs) insertFaq.run(...f);
  }

  // Seed & Backfill Testimonials with Student Photos, Exam Scores, State Rankings & Linked Course Cards
  const seededStories = [
    {
      student_name: 'Saurabh Kumar Mahto',
      exam_cleared: 'SSC CGL',
      rank_or_result: 'Selected — Tax Assistant (CBIC)',
      exam_score: '186.5 / 200 Marks (Tier II)',
      state_ranking: 'Jharkhand State Rank #04 · AIR 118',
      location: 'Ranchi, Jharkhand',
      photo_url: '/src/assets/images/student_topper_saurabh_1797510910446.jpg',
      course_slug: 'ssc-cgl-2027-foundation-starter',
      course_title_en: 'SSC CGL 2027 Foundation Starter Batch',
      course_title_hi: 'एसएससी सीजीएल 2027 फाउंडेशन स्टार्टर बैच',
      course_image_url: '/src/assets/images/exam_ssc_prep_1797252798240.jpg',
      batch_year: '2026',
      quote_en:
        'Switching between Hindi and English topic breakdowns helped me cut Quantitative Aptitude revision time by 40% over 4 months of structured study.',
      quote_hi:
        'हिंदी और अंग्रेजी टॉपिक ब्रेकडाउन के बीच स्विच करने से मुझे 4 महीनों में गणित के रिवीज़न समय को 40% कम करने में मदद मिली।',
      sort_order: 1,
    },
    {
      student_name: 'Priya Kumari',
      exam_cleared: 'CTET Paper I & II',
      rank_or_result: 'Qualified — 134 / 150 Marks',
      exam_score: '134 / 150 Marks (89.3%)',
      state_ranking: 'Bihar State Rank #07',
      location: 'Patna, Bihar',
      photo_url: '/src/assets/images/student_topper_priya_1797510911362.jpg',
      course_slug: 'ctet-bilingual-pedagogy-intensive',
      course_title_en: 'CTET Paper I & II Bilingual Pedagogy Intensive',
      course_title_hi: 'सीटीईटी पेपर I व II द्विभाषी शिक्षाशास्त्र बैच',
      course_image_url: '/src/assets/images/exam_teaching_prep_1797252796956.jpg',
      batch_year: '2026',
      quote_en:
        'Having Child Development & Pedagogy mapped directly to NCERT weightage removed all guesswork from my final 6-week preparation schedule.',
      quote_hi:
        'बाल विकास और शिक्षाशास्त्र को सीधे एनसीईआरटी वेटेज से जोड़कर पढ़ने से मेरी अंतिम 6 सप्ताह की तैयारी बेहद सटीक रही।',
      sort_order: 2,
    },
    {
      student_name: 'Deepak Oraon',
      exam_cleared: 'RRB NTPC',
      rank_or_result: 'Selected — Senior Commercial Clerk',
      exam_score: '91.8 / 100 CBT-2 Score',
      state_ranking: 'Ranchi Zone Rank #02 · Railway Board',
      location: 'Dhanbad, Jharkhand',
      photo_url: '/src/assets/images/student_topper_deepak_1797510910005.jpg',
      course_slug: 'rrb-ntpc-cbt-master-batch',
      course_title_en: 'RRB NTPC CBT-1 & CBT-2 Master Coaching Batch',
      course_title_hi: 'आरआरबी एनटीपीसी सीबीटी-1 व सीबीटी-2 मास्टर बैच',
      course_image_url: '/src/assets/images/exam_railway_prep_1797252795019.jpg',
      batch_year: '2026',
      quote_en:
        'The clean syllabus hierarchy kept General Science and Reasoning organized so I could finish every weak chapter before attempting full mocks.',
      quote_hi:
        'साफ पाठ्यक्रम संरचना से सामान्य विज्ञान और रीजनिंग के सभी कमजोर अध्यायों को समय पर पूरा करना आसान हो गया।',
      sort_order: 3,
    },
    {
      student_name: 'Anita Devi',
      exam_cleared: 'JPSC & JSSC CGL',
      rank_or_result: 'Recommended — Assistant Section Officer',
      exam_score: '312 / 400 Mains Score',
      state_ranking: 'Jharkhand State Rank #11',
      location: 'Hazaribagh, Jharkhand',
      photo_url: '/src/assets/images/student_topper_anita_1797510912720.jpg',
      course_slug: 'jssc-jpsc-jharkhand-special-track',
      course_title_en: 'JSSC CGL & JPSC Paper II Jharkhand Special Subscription',
      course_title_hi: 'जेएसएससी सीजीएल व जेपीएससी पेपर II झारखंड विशेष बैच',
      course_image_url: '/src/assets/images/exam_jharkhand_prep_1797252798734.jpg',
      batch_year: '2026',
      quote_en:
        'Jharkhand Paper II regional history notes and daily bilingual CBT mock drills pushed my score from 68% to 78% within six weeks.',
      quote_hi:
        'झारखंड पेपर II के क्षेत्रीय इतिहास नोट्स और दैनिक द्विभाषी सीबीटी मॉक ड्रिल ने छह सप्ताह में मेरा स्कोर 68% से 78% तक पहुंचाया।',
      sort_order: 4,
    },
  ];

  const insertTest = db.prepare(
    `INSERT INTO testimonials
     (student_name, exam_cleared, rank_or_result, exam_score, state_ranking, location, photo_url, course_slug, course_title_en, course_title_hi, course_image_url, batch_year, quote_en, quote_hi, sort_order, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  const updateLegacyTest = db.prepare(
    `UPDATE testimonials
     SET exam_score = COALESCE(NULLIF(exam_score, ''), ?),
         state_ranking = COALESCE(NULLIF(state_ranking, ''), ?),
         photo_url = COALESCE(NULLIF(photo_url, ''), ?),
         course_slug = COALESCE(NULLIF(course_slug, ''), ?),
         course_title_en = COALESCE(NULLIF(course_title_en, ''), ?),
         course_title_hi = COALESCE(NULLIF(course_title_hi, ''), ?),
         course_image_url = COALESCE(NULLIF(course_image_url, ''), ?),
         batch_year = COALESCE(NULLIF(batch_year, ''), ?),
         sort_order = CASE WHEN sort_order = 0 THEN ? ELSE sort_order END
     WHERE id = ?`
  );

  for (const s of seededStories) {
    const existingRow = db
      .prepare('SELECT id FROM testimonials WHERE student_name = ? LIMIT 1')
      .get(s.student_name) as { id: number } | undefined;
    if (!existingRow) {
      insertTest.run(
        s.student_name,
        s.exam_cleared,
        s.rank_or_result,
        s.exam_score,
        s.state_ranking,
        s.location,
        s.photo_url,
        s.course_slug,
        s.course_title_en,
        s.course_title_hi,
        s.course_image_url,
        s.batch_year,
        s.quote_en,
        s.quote_hi,
        s.sort_order
      );
    } else {
      updateLegacyTest.run(
        s.exam_score,
        s.state_ranking,
        s.photo_url,
        s.course_slug,
        s.course_title_en,
        s.course_title_hi,
        s.course_image_url,
        s.batch_year,
        s.sort_order,
        existingRow.id
      );
    }
  }

  // Seed Catalog Previews (database-driven roadmap cards for homepage)
  const catPrevCount = (db.prepare('SELECT COUNT(*) as c FROM catalog_previews').get() as { c: number }).c;
  if (catPrevCount === 0) {
    const insertPrev = db.prepare(
      `INSERT INTO catalog_previews (item_type, exam_slug, title_en, title_hi, meta_en, meta_hi, access_type, phase_tag, sort_order, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    const previews = [
      ['test_series', 'ssc-cgl', 'SSC CGL Tier I & II Complete Test Series', 'एसएससी सीजीएल टियर I एवं II टेस्ट सीरीज़', '60 Full Mocks · 40 Sectional · Bilingual', '60 पूर्ण मॉक · 40 सेक्शनल · द्विभाषी', 'Free + Paid', 'Phase 2', 1],
      ['test_series', 'rrb-ntpc', 'RRB NTPC CBT-1 & CBT-2 Practice Pack', 'आरआरबी एनटीपीसी सीबीटी-1 एवं 2 प्रैक्टिस पैक', '45 Full Mocks · PYQ Sets · Hindi & English', '45 पूर्ण मॉक · विगत वर्ष पेपर · द्विभाषी', 'Free + Paid', 'Phase 2', 2],
      ['test_series', 'jssc-cgl', 'JSSC CGL & Jharkhand GK Special Series', 'जेएसएससी सीजीएल एवं झारखंड जीके सीरीज़', '30 Paper-III Mocks · State GK Focus', '30 पेपर-III मॉक · राज्य जीके विशेष', 'Free + Paid', 'Phase 2', 3],
      ['course', 'ssc-cgl', 'SSC Foundation Batch (Maths + Reasoning + GS)', 'एसएससी फाउंडेशन बैच (गणित + रीजनिंग + जीएस)', '240 Lessons · Recorded + Live Doubt Classes', '240 पाठ · रिकॉर्डेड + लाइव डाउट कक्षाएं', 'Paid', 'Phase 3', 1],
      ['course', 'ctet', 'CTET Paper I & II Bilingual Pedagogy Batch', 'सीटीईटी पेपर I एवं II द्विभाषी बैच', '120 Lessons · NCERT EVS & CDP Complete', '120 पाठ · एनसीईआरटी व बाल विकास पूर्ण', 'Free + Paid', 'Phase 3', 2],
      ['course', 'jpsc', 'JPSC Paper II Jharkhand Special Intensive', 'जेपीएससी पेपर II झारखंड विशेष बैच', '95 Lessons · CNT/SPT & Governance Notes', '95 पाठ · सीएनटी/एसपीटी और शासन व्यवस्था', 'Paid', 'Phase 3', 3],
      ['free_mock', 'ssc-gd', 'SSC GD All-India Free Weekly Mock', 'एसएससी जीडी निःशुल्क साप्ताहिक मॉक', '80 Questions · 60 Mins · Bilingual', '80 प्रश्न · 60 मिनट · द्विभाषी', 'Free', 'Phase 2', 1],
      ['free_mock', 'ctet', 'CTET CDP 30-Question Diagnostic Test', 'सीटीईटी बाल विकास 30-प्रश्न निदान टेस्ट', '30 Questions · 30 Mins · Instant Key', '30 प्रश्न · 30 मिनट · त्वरित व्याख्या', 'Free', 'Phase 2', 2],
      ['study_material', 'ssc-cgl', 'SSC CGL Previous Year Paper Compendium (2019–2026)', 'एसएससी सीजीएल विगत वर्ष प्रश्न संकलन (2019–2026)', 'PDF Handbook · Bilingual Solutions', 'पीडीएफ पुस्तिका · द्विभाषी हल', 'Free', 'Phase 3', 1],
      ['study_material', 'jpsc', 'Jharkhand CNT & SPT Act Revision Digest', 'झारखंड सीएनटी एवं एसपीटी अधिनियम रिवीज़न नोट्स', 'Protected PDF · High-Yield Tables', 'सुरक्षित पीडीएफ · महत्वपूर्ण तालिकाएं', 'Paid', 'Phase 3', 2],
    ];
    for (const p of previews) insertPrev.run(...p);
  }
}

export function logAudit(
  db: DatabaseSync,
  params: {
    actorUserId?: number | null;
    actorEmail?: string;
    action: string;
    entityType: string;
    entityId?: string | number;
    details?: string;
    ipAddress?: string;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.actorUserId ?? null,
    params.actorEmail ?? 'system',
    params.action,
    params.entityType,
    params.entityId !== undefined ? String(params.entityId) : '',
    params.details ?? '',
    params.ipAddress ?? ''
  );
}
