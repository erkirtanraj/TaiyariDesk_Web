import type { DatabaseSync } from 'node:sqlite';

export function initializePhase7Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS live_battles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      test_series_id INTEGER DEFAULT NULL,
      exam_id INTEGER DEFAULT NULL,
      slug TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      access_tier TEXT NOT NULL DEFAULT 'free_weekly',
      badge_label_en TEXT DEFAULT 'All-India Live Mock',
      badge_label_hi TEXT DEFAULT 'अखिल भारतीय लाइव मॉक',
      difficulty TEXT NOT NULL DEFAULT 'Medium',
      prize_xp INTEGER NOT NULL DEFAULT 150,
      estimated_participants INTEGER NOT NULL DEFAULT 240,
      max_participants INTEGER NOT NULL DEFAULT 500,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      is_featured INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,
      FOREIGN KEY (test_series_id) REFERENCES test_series(id) ON DELETE SET NULL,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_live_battles_window ON live_battles(starts_at, ends_at, status);

    CREATE TABLE IF NOT EXISTS live_battle_registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      battle_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      attempt_id INTEGER DEFAULT NULL,
      reminder_enabled INTEGER NOT NULL DEFAULT 1,
      registered_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(battle_id, user_id),
      FOREIGN KEY (battle_id) REFERENCES live_battles(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS instructor_payout_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      revenue_share_percent INTEGER NOT NULL DEFAULT 60,
      payout_method TEXT NOT NULL DEFAULT 'upi',
      payout_handle TEXT DEFAULT '',
      account_holder_name TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS instructor_payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instructor_user_id INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      gross_revenue_paise INTEGER NOT NULL DEFAULT 0,
      net_revenue_paise INTEGER NOT NULL DEFAULT 0,
      share_percent INTEGER NOT NULL DEFAULT 60,
      requested_paise INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      payout_method TEXT NOT NULL DEFAULT 'upi',
      payout_handle TEXT DEFAULT '',
      reference_note TEXT DEFAULT '',
      processed_by INTEGER DEFAULT NULL,
      requested_at TEXT NOT NULL DEFAULT (datetime('now')),
      paid_at TEXT DEFAULT NULL,
      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_instructor_payouts_user ON instructor_payouts(instructor_user_id, status, requested_at DESC);
  `);

  // Backward-compatible additive migration for databases created before arena capacity controls.
  const battleColumns = db.prepare('PRAGMA table_info(live_battles)').all() as Array<{ name: string }>;
  if (!battleColumns.some((column) => column.name === 'max_participants')) {
    db.exec('ALTER TABLE live_battles ADD COLUMN max_participants INTEGER NOT NULL DEFAULT 500');
  }
}

function isoHoursFromNow(hours: number): string {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

export function seedPhase7Database(db: DatabaseSync): void {
  const existingBattles = (db.prepare('SELECT COUNT(*) as c FROM live_battles').get() as { c: number }).c;
  if (existingBattles === 0) {
    const tests = db
      .prepare(
        `SELECT t.id, t.exam_id, t.test_series_id, t.title_en, t.title_hi, t.is_free
         FROM tests t
         WHERE t.is_published = 1
           AND t.test_type != 'custom_drill'
         ORDER BY t.is_free DESC, t.id ASC
         LIMIT 6`
      )
      .all() as Array<{
      id: number;
      exam_id: number;
      test_series_id: number | null;
      title_en: string;
      title_hi: string;
      is_free: number;
    }>;

    if (tests.length > 0) {
      const insertBattle = db.prepare(`
        INSERT OR IGNORE INTO live_battles (
          test_id, test_series_id, exam_id, slug, title_en, title_hi,
          description_en, description_hi, access_tier, badge_label_en, badge_label_hi,
          difficulty, prize_xp, estimated_participants, starts_at, ends_at, is_featured, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const t0 = tests[0];
      const t1 = tests[1] || t0;
      const t2 = tests[2] || t0;
      const paidTest = tests.find((x) => !x.is_free && x.test_series_id) || tests[tests.length - 1];

      // 1. Live RIGHT NOW (Free Weekly All-India Battle)
      insertBattle.run(
        t0.id,
        t0.test_series_id,
        t0.exam_id,
        'weekly-all-india-live-battle-1',
        'Weekly All-India Live Mock Battle',
        'साप्ताहिक अखिल भारतीय लाइव मॉक बैटल',
        'Compete head-to-head with aspirants across India. Instant All-India & State Rank prediction upon submission.',
        'पूरे भारत के अभ्यर्थियों के साथ लाइव मुकाबला करें। सबमिट करते ही अखिल भारतीय और राज्य रैंक अनुमान पाएँ।',
        'free_weekly',
        'Free Weekly Event',
        'निःशुल्क साप्ताहिक इवेंट',
        'Medium',
        150,
        1280,
        isoHoursFromNow(-6),
        isoHoursFromNow(42),
        1,
        'live'
      );

      // 2. Upcoming Free Weekend Marathon
      insertBattle.run(
        t1.id,
        t1.test_series_id,
        t1.exam_id,
        'sunday-grand-challenge-2',
        'Sunday Grand Speed Challenge',
        'रविवार ग्रैंड स्पीड चैलेंज',
        'Timed bilingual speed showdown focused on accuracy, topper pacing, and live state-wise leaderboards.',
        'सटीकता, टॉपर पेस और लाइव राज्य-स्तरीय लीडरबोर्ड पर केंद्रित समयबद्ध द्विभाषी स्पीड चैलेंज।',
        'free_weekly',
        'Free Weekly Event',
        'निःशुल्क साप्ताहिक इवेंट',
        'Medium',
        200,
        940,
        isoHoursFromNow(28),
        isoHoursFromNow(76),
        0,
        'scheduled'
      );

      // 3. Paid Full-Series Championship Battle
      insertBattle.run(
        paidTest.id,
        paidTest.test_series_id,
        paidTest.exam_id,
        'championship-series-battle-3',
        'Pro Series Championship Mock',
        'प्रो सीरीज़ चैंपियनशिप मॉक',
        'Exclusive full-series championship round with deep percentile curves and XP bonus for enrolled students.',
        'नामांकित छात्रों के लिए एक्सक्लूसिव फुल-सीरीज़ चैंपियनशिप राउंड और बोनस XP।',
        paidTest.test_series_id ? 'paid_series' : 'free_weekly',
        paidTest.test_series_id ? 'Full Series Exclusive' : 'Championship Event',
        paidTest.test_series_id ? 'फुल सीरीज़ विशेष' : 'चैंपियनशिप इवेंट',
        'Hard',
        300,
        620,
        isoHoursFromNow(-2),
        isoHoursFromNow(120),
        0,
        'live'
      );

      // 4. Recently Ended Battle (Practice replay + Leaderboard showcase)
      insertBattle.run(
        t2.id,
        t2.test_series_id,
        t2.exam_id,
        'last-week-mega-showdown-4',
        'Previous Mega Live Mock (Replay)',
        'पिछला मेगा लाइव मॉक (रिप्ले)',
        'Window closed — practice replay unlocked with full topper rank predictor curve and solution review.',
        'लाइव विंडो समाप्त — टॉपर रैंक प्रेडिक्टर कर्व और पूर्ण समाधान के साथ रिप्ले अभ्यास उपलब्ध।',
        'free_weekly',
        'Replay Open',
        'रिप्ले उपलब्ध',
        'Easy',
        100,
        1540,
        isoHoursFromNow(-96),
        isoHoursFromNow(-24),
        0,
        'ended'
      );
    }
  }

  // Ensure every instructor user has a default payout profile
  try {
    const instructors = db
      .prepare(
        `SELECT DISTINCT u.id, u.name
         FROM users u
         INNER JOIN user_roles ur ON ur.user_id = u.id
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE r.slug = 'instructor'`
      )
      .all() as Array<{ id: number; name: string }>;
    const insProf = db.prepare(
      `INSERT OR IGNORE INTO instructor_payout_profiles (user_id, revenue_share_percent, payout_method, account_holder_name)
       VALUES (?, 60, 'upi', ?)`
    );
    for (const inst of instructors) {
      insProf.run(inst.id, inst.name || 'Instructor');
    }
  } catch {
    // ignore if roles/users not yet populated
  }
}
