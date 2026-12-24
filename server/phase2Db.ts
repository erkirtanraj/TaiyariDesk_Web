import type { DatabaseSync } from 'node:sqlite';
import { computeQuestionContentHash } from './examEngine.ts';

export function initializePhase2Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS scoring_rule_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      positive_default REAL NOT NULL DEFAULT 2.0,
      negative_default REAL NOT NULL DEFAULT 0.5,
      partial_marking INTEGER NOT NULL DEFAULT 0,
      version_number INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      exam_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      topic_id INTEGER DEFAULT NULL,
      chapter_name TEXT DEFAULT '',
      question_type TEXT NOT NULL DEFAULT 'single_mcq',
      question_en TEXT NOT NULL,
      question_hi TEXT NOT NULL,
      passage_en TEXT DEFAULT '',
      passage_hi TEXT DEFAULT '',
      question_image_url TEXT DEFAULT '',
      solution_image_url TEXT DEFAULT '',
      option_a_en TEXT DEFAULT '',
      option_a_hi TEXT DEFAULT '',
      option_b_en TEXT DEFAULT '',
      option_b_hi TEXT DEFAULT '',
      option_c_en TEXT DEFAULT '',
      option_c_hi TEXT DEFAULT '',
      option_d_en TEXT DEFAULT '',
      option_d_hi TEXT DEFAULT '',
      correct_answer TEXT NOT NULL,
      explanation_en TEXT DEFAULT '',
      explanation_hi TEXT DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'Medium',
      marks REAL NOT NULL DEFAULT 2.0,
      negative_marks REAL NOT NULL DEFAULT 0.5,
      language TEXT NOT NULL DEFAULT 'bilingual',
      tags TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'approved',
      version_number INTEGER NOT NULL DEFAULT 1,
      content_hash TEXT NOT NULL,
      created_by INTEGER DEFAULT NULL,
      approved_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (category_id) REFERENCES exam_categories(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS question_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL,
      version_number INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      changed_by_email TEXT DEFAULT 'system',
      change_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS question_import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER DEFAULT NULL,
      actor_email TEXT DEFAULT 'system',
      file_name TEXT NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0,
      imported_rows INTEGER NOT NULL DEFAULT 0,
      failed_rows INTEGER NOT NULL DEFAULT 0,
      duplicate_rows INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS question_import_errors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER NOT NULL,
      row_number INTEGER NOT NULL,
      field_name TEXT NOT NULL,
      error_message TEXT NOT NULL,
      FOREIGN KEY (batch_id) REFERENCES question_import_batches(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_series (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      exam_id INTEGER NOT NULL,
      subject_id INTEGER DEFAULT NULL,
      slug TEXT NOT NULL UNIQUE,
      series_code TEXT DEFAULT '',
      series_type TEXT NOT NULL DEFAULT 'full_mock',
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      instructor_name TEXT DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'Medium',
      passing_percentage REAL NOT NULL DEFAULT 35,
      validity_days INTEGER NOT NULL DEFAULT 365,
      language TEXT NOT NULL DEFAULT 'Bilingual (EN/HI)',
      is_paid INTEGER NOT NULL DEFAULT 0,
      price_inr INTEGER NOT NULL DEFAULT 0,
      discount_price_inr INTEGER NOT NULL DEFAULT 0,
      start_date TEXT DEFAULT NULL,
      end_date TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'published',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT '',
      FOREIGN KEY (category_id) REFERENCES exam_categories(id) ON DELETE CASCADE,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_series_id INTEGER DEFAULT NULL,
      exam_id INTEGER NOT NULL,
      scoring_rule_version_id INTEGER NOT NULL DEFAULT 1,
      slug TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      test_type TEXT NOT NULL DEFAULT 'full_mock',
      instructions_en TEXT DEFAULT '',
      instructions_hi TEXT DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 1800,
      total_marks REAL NOT NULL DEFAULT 20.0,
      passing_marks REAL NOT NULL DEFAULT 8.0,
      negative_marking INTEGER NOT NULL DEFAULT 1,
      randomize_questions INTEGER NOT NULL DEFAULT 0,
      randomize_options INTEGER NOT NULL DEFAULT 0,
      attempt_limit INTEGER NOT NULL DEFAULT 5,
      is_free INTEGER NOT NULL DEFAULT 1,
      is_published INTEGER NOT NULL DEFAULT 1,
      leaderboard_public INTEGER NOT NULL DEFAULT 1,
      leaderboard_finalized INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT DEFAULT NULL,
      ends_at TEXT DEFAULT NULL,
      result_release_at TEXT DEFAULT NULL,
      answer_key_release_at TEXT DEFAULT NULL,
      show_explanations INTEGER NOT NULL DEFAULT 1,
      language_mode TEXT NOT NULL DEFAULT 'bilingual',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (test_series_id) REFERENCES test_series(id) ON DELETE SET NULL,
      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
      FOREIGN KEY (scoring_rule_version_id) REFERENCES scoring_rule_versions(id)
    );

    CREATE TABLE IF NOT EXISTS test_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      section_duration_seconds INTEGER DEFAULT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      section_id INTEGER DEFAULT NULL,
      question_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(test_id, question_id),
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,
      FOREIGN KEY (section_id) REFERENCES test_sections(id) ON DELETE SET NULL,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      scoring_rule_version_id INTEGER NOT NULL DEFAULT 1,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      started_at TEXT NOT NULL,
      server_deadline_at TEXT NOT NULL,
      submitted_at TEXT DEFAULT NULL,
      time_taken_seconds INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress',
      question_order_json TEXT NOT NULL DEFAULT '[]',
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_attempt_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      selected_answer TEXT DEFAULT NULL,
      palette_status TEXT NOT NULL DEFAULT 'not_answered',
      time_spent_seconds INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(attempt_id, question_id),
      FOREIGN KEY (attempt_id) REFERENCES test_attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS test_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL UNIQUE,
      test_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      scoring_rule_version_id INTEGER NOT NULL DEFAULT 1,
      total_questions INTEGER NOT NULL,
      attempted_questions INTEGER NOT NULL,
      correct_answers INTEGER NOT NULL,
      incorrect_answers INTEGER NOT NULL,
      unattempted_questions INTEGER NOT NULL,
      positive_marks REAL NOT NULL,
      negative_marks REAL NOT NULL,
      final_score REAL NOT NULL,
      max_marks REAL NOT NULL,
      accuracy REAL NOT NULL,
      time_taken_seconds INTEGER NOT NULL,
      passed INTEGER NOT NULL DEFAULT 0,
      subject_breakdown_json TEXT NOT NULL DEFAULT '[]',
      section_breakdown_json TEXT NOT NULL DEFAULT '[]',
      strong_subjects_json TEXT NOT NULL DEFAULT '[]',
      weak_subjects_json TEXT NOT NULL DEFAULT '[]',
      question_results_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (attempt_id) REFERENCES test_attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS leaderboard_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_id INTEGER NOT NULL,
      attempt_id INTEGER NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      final_score REAL NOT NULL,
      accuracy REAL NOT NULL,
      time_taken_seconds INTEGER NOT NULL,
      rank_position INTEGER NOT NULL,
      percentile REAL NOT NULL,
      is_final INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,
      FOREIGN KEY (attempt_id) REFERENCES test_attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_questions_exam_subj_status ON questions(exam_id, subject_id, status);
    CREATE INDEX IF NOT EXISTS idx_questions_hash ON questions(content_hash);
    CREATE INDEX IF NOT EXISTS idx_attempts_user_test ON test_attempts(user_id, test_id, status);
    CREATE INDEX IF NOT EXISTS idx_results_user ON test_results(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_leaderboard_test_rank ON leaderboard_entries(test_id, rank_position ASC);
  `);

  // Idempotent migration for existing Phase 2 databases
  const tsCols = db.prepare('PRAGMA table_info(test_series)').all() as Array<{ name: string }>;
  const missingTsCols: Array<[string, string]> = [
    ['subject_id', 'INTEGER DEFAULT NULL'],
    ['series_code', "TEXT DEFAULT ''"],
    ['series_type', "TEXT NOT NULL DEFAULT 'full_mock'"],
    ['thumbnail_url', "TEXT DEFAULT ''"],
    ['instructor_name', "TEXT DEFAULT ''"],
    ['difficulty', "TEXT NOT NULL DEFAULT 'Medium'"],
    ['passing_percentage', 'REAL NOT NULL DEFAULT 35'],
    ['validity_days', 'INTEGER NOT NULL DEFAULT 365'],
    ['updated_at', "TEXT DEFAULT ''"],
  ];
  for (const [col, def] of missingTsCols) {
    if (!tsCols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE test_series ADD COLUMN ${col} ${def}`);
    }
  }
}

export function seedPhase2Database(db: DatabaseSync): void {
  const ruleCount = (db.prepare('SELECT COUNT(*) as c FROM scoring_rule_versions').get() as { c: number }).c;
  if (ruleCount === 0) {
    db.prepare(
      `INSERT INTO scoring_rule_versions (name, positive_default, negative_default, partial_marking, version_number)
       VALUES ('Standard Competitive (+2.0 / -0.5)', 2.0, 0.5, 0, 1),
              ('CTET Qualifying (+1.0 / 0.0)', 1.0, 0.0, 0, 1),
              ('Railway CBT (+1.0 / -0.33)', 1.0, 0.33, 0, 1)`
    ).run();
  }

  const qCount = (db.prepare('SELECT COUNT(*) as c FROM questions').get() as { c: number }).c;
  if (qCount > 0) return;

  // Lookup existing Phase 1 academic entities
  const getExam = (slug: string) =>
    db.prepare('SELECT id, category_id FROM exams WHERE slug = ?').get(slug) as
      | { id: number; category_id: number }
      | undefined;
  const getSubj = (examId: number, slug: string) =>
    db.prepare('SELECT id FROM subjects WHERE exam_id = ? AND slug = ?').get(examId, slug) as
      | { id: number }
      | undefined;
  const getTopic = (subjectId: number, slug: string) =>
    db.prepare('SELECT id FROM topics WHERE subject_id = ? AND slug = ?').get(subjectId, slug) as
      | { id: number }
      | undefined;

  const sscCgl = getExam('ssc-cgl');
  const rrbNtpc = getExam('rrb-ntpc');
  const ctet = getExam('ctet');
  const jsscCgl = getExam('jssc-cgl');
  if (!sscCgl || !rrbNtpc || !ctet || !jsscCgl) return;

  const quant = getSubj(sscCgl.id, 'quantitative-aptitude');
  const reasoning = getSubj(sscCgl.id, 'general-intelligence-reasoning');
  const ga = getSubj(sscCgl.id, 'general-awareness');
  const eng = getSubj(sscCgl.id, 'english-comprehension');
  const rrbMath = getSubj(rrbNtpc.id, 'mathematics');
  const rrbSci = getSubj(rrbNtpc.id, 'general-science-gk');
  const cdp = getSubj(ctet.id, 'child-development-pedagogy');
  const evs = getSubj(ctet.id, 'environmental-studies');
  const jhGk = getSubj(jsscCgl.id, 'jharkhand-gk');
  const comp = getSubj(jsscCgl.id, 'computer-knowledge');

  if (!quant || !reasoning || !ga || !eng || !rrbMath || !rrbSci || !cdp || !evs || !jhGk || !comp) return;

  const insertQ = db.prepare(`
    INSERT INTO questions (
      category_id, exam_id, subject_id, topic_id, chapter_name, question_type,
      question_en, question_hi, passage_en, passage_hi,
      option_a_en, option_a_hi, option_b_en, option_b_hi,
      option_c_en, option_c_hi, option_d_en, option_d_hi,
      correct_answer, explanation_en, explanation_hi,
      difficulty, marks, negative_marks, language, tags, status, content_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bilingual', ?, 'approved', ?)
  `);

  type SeedQ = {
    exam: { id: number; category_id: number };
    subjectId: number;
    topicSlug?: string;
    chapter: string;
    type: string;
    qEn: string;
    qHi: string;
    pEn?: string;
    pHi?: string;
    aEn?: string;
    aHi?: string;
    bEn?: string;
    bHi?: string;
    cEn?: string;
    cHi?: string;
    dEn?: string;
    dHi?: string;
    ans: string;
    expEn: string;
    expHi: string;
    diff: 'Easy' | 'Medium' | 'Hard';
    marks: number;
    neg: number;
    tags: string;
  };

  const seedQuestions: SeedQ[] = [
    // SSC CGL Questions (8 diverse questions across 4 subjects + multiple question types)
    {
      exam: sscCgl,
      subjectId: quant.id,
      topicSlug: 'percentage-profit-loss',
      chapter: 'Profit & Loss',
      type: 'single_mcq',
      qEn: 'A shopkeeper marks an article 25% above its cost price and gives a 20% discount. What is his overall profit or loss percentage?',
      qHi: 'एक दुकानदार किसी वस्तु का अंकित मूल्य क्रय मूल्य से 25% अधिक रखता है और 20% की छूट देता है। उसका कुल लाभ या हानि प्रतिशत क्या है?',
      aEn: '5% Profit',
      aHi: '5% लाभ',
      bEn: '5% Loss',
      bHi: '5% हानि',
      cEn: 'No profit, no loss (0%)',
      cHi: 'न लाभ, न हानि (0%)',
      dEn: '2% Profit',
      dHi: '2% लाभ',
      ans: 'C',
      expEn: 'Let CP = 100. Marked Price = 125. Selling Price = 125 × 0.80 = 100. Hence 0% profit or loss.',
      expHi: 'मान लीजिए क्रय मूल्य = 100, अंकित मूल्य = 125, विक्रय मूल्य = 125 × 0.80 = 100। अतः न लाभ न हानि (0%)।',
      diff: 'Easy',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,profit-loss,pyq',
    },
    {
      exam: sscCgl,
      subjectId: quant.id,
      topicSlug: 'time-work-pipes',
      chapter: 'Time & Work',
      type: 'numerical',
      qEn: 'A can finish a work in 12 days and B can finish the same work in 24 days. In how many days will they complete the work together? (Enter exact integer)',
      qHi: 'A किसी कार्य को 12 दिनों में और B उसी कार्य को 24 दिनों में पूरा कर सकता है। वे दोनों मिलकर उस कार्य को कितने दिनों में पूरा करेंगे? (पूर्णांक दर्ज करें)',
      ans: '8',
      expEn: 'Combined 1-day work = 1/12 + 1/24 = 3/24 = 1/8. Therefore they complete the work in 8 days.',
      expHi: 'दोनों का 1 दिन का कार्य = 1/12 + 1/24 = 3/24 = 1/8। अतः वे मिलकर कार्य 8 दिनों में पूरा करेंगे।',
      diff: 'Easy',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,time-work,numerical',
    },
    {
      exam: sscCgl,
      subjectId: reasoning.id,
      topicSlug: 'coding-decoding',
      chapter: 'Series & Patterns',
      type: 'single_mcq',
      qEn: 'Find the missing number in the series: 7, 15, 31, 63, ?',
      qHi: 'श्रृंखला में लुप्त संख्या ज्ञात कीजिए: 7, 15, 31, 63, ?',
      aEn: '125',
      aHi: '125',
      bEn: '127',
      bHi: '127',
      cEn: '129',
      cHi: '129',
      dEn: '121',
      dHi: '121',
      ans: 'B',
      expEn: 'Each term follows (previous × 2) + 1: 7×2+1=15, 15×2+1=31, 31×2+1=63, 63×2+1=127.',
      expHi: 'प्रत्येक पद (पिछला पद × 2) + 1 का अनुसरण करता है: 63 × 2 + 1 = 127।',
      diff: 'Easy',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,series,reasoning',
    },
    {
      exam: sscCgl,
      subjectId: reasoning.id,
      topicSlug: 'syllogism-venn',
      chapter: 'Assertion & Reason',
      type: 'assertion_reason',
      qEn: 'Assertion (A): Fundamental Rights in Part III of the Indian Constitution are justiciable. Reason (R): Citizens can approach the Supreme Court under Article 32 if Fundamental Rights are violated.',
      qHi: 'अभिकथन (A): भारतीय संविधान के भाग III में मौलिक अधिकार वादयोग्य (न्यायोचित) हैं। कारण (R): मौलिक अधिकारों के उल्लंघन पर नागरिक अनुच्छेद 32 के तहत सर्वोच्च न्यायालय जा सकते हैं।',
      aEn: 'Both A and R are true, and R is the correct explanation of A',
      aHi: 'A और R दोनों सत्य हैं, और R, A की सही व्याख्या है',
      bEn: 'Both A and R are true, but R is NOT the correct explanation of A',
      bHi: 'A और R दोनों सत्य हैं, लेकिन R, A की सही व्याख्या नहीं है',
      cEn: 'A is true, but R is false',
      cHi: 'A सत्य है, लेकिन R असत्य है',
      dEn: 'A is false, but R is true',
      dHi: 'A असत्य है, लेकिन R सत्य है',
      ans: 'A',
      expEn: 'Article 32 grants the Right to Constitutional Remedies, making Fundamental Rights enforceable in courts.',
      expHi: 'अनुच्छेद 32 संवैधानिक उपचारों का अधिकार प्रदान करता है, जिससे मौलिक अधिकार न्यायालय द्वारा प्रवर्तनीय बनते हैं।',
      diff: 'Medium',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,assertion-reason,polity',
    },
    {
      exam: sscCgl,
      subjectId: ga.id,
      topicSlug: 'indian-polity-constitution',
      chapter: 'Constitutional Articles',
      type: 'multi_mcq',
      qEn: 'Which of the following are Constitutional Bodies in India? (Select all correct options)',
      qHi: 'निम्नलिखित में से कौन से भारत में संवैधानिक निकाय (Constitutional Bodies) हैं? (सभी सही विकल्प चुनें)',
      aEn: 'Election Commission of India (Art. 324)',
      aHi: 'भारत निर्वाचन आयोग (अनुच्छेद 324)',
      bEn: 'NITI Aayog',
      bHi: 'नीति आयोग',
      cEn: 'Finance Commission (Art. 280)',
      cHi: 'वित्त आयोग (अनुच्छेद 280)',
      dEn: 'Comptroller and Auditor General (Art. 148)',
      dHi: 'नियंत्रक एवं महालेखा परीक्षक (अनुच्छेद 148)',
      ans: 'A,C,D',
      expEn: 'ECI (Art. 324), Finance Commission (Art. 280), and CAG (Art. 148) are established by the Constitution; NITI Aayog is an executive body.',
      expHi: 'निर्वाचन आयोग, वित्त आयोग और सीएजी संवैधानिक निकाय हैं, जबकि नीति आयोग एक कार्यपालिक निकाय है।',
      diff: 'Medium',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,polity,multi-mcq',
    },
    {
      exam: sscCgl,
      subjectId: ga.id,
      topicSlug: 'modern-indian-history',
      chapter: 'National Movement',
      type: 'match',
      qEn: 'Match the following leaders with their associations: (1) Raja Ram Mohan Roy — Brahmo Samaj, (2) Swami Dayananda — Arya Samaj, (3) Jyotiba Phule — Satyashodhak Samaj. Which option correctly pairs 1-2-3?',
      qHi: 'निम्नलिखित समाज सुधारकों का मिलान करें: (1) राजा राममोहन राय — ब्रह्म समाज, (2) स्वामी दयानंद — आर्य समाज, (3) ज्योतिबा फुले — सत्यशोधक समाज। सही क्रम चुनें:',
      aEn: '1-Brahmo Samaj, 2-Arya Samaj, 3-Satyashodhak Samaj',
      aHi: '1-ब्रह्म समाज, 2-आर्य समाज, 3-सत्यशोधक समाज',
      bEn: '1-Arya Samaj, 2-Brahmo Samaj, 3-Satyashodhak Samaj',
      bHi: '1-आर्य समाज, 2-ब्रह्म समाज, 3-सत्यशोधक समाज',
      cEn: '1-Satyashodhak Samaj, 2-Arya Samaj, 3-Brahmo Samaj',
      cHi: '1-सत्यशोधक समाज, 2-आर्य समाज, 3-ब्रह्म समाज',
      dEn: '1-Brahmo Samaj, 2-Satyashodhak Samaj, 3-Arya Samaj',
      dHi: '1-ब्रह्म समाज, 2-सत्यशोधक समाज, 3-आर्य समाज',
      ans: 'A',
      expEn: 'Brahmo Samaj (1828), Arya Samaj (1875), and Satyashodhak Samaj (1873) match cleanly to 1-2-3.',
      expHi: 'ब्रह्म समाज (1828), आर्य समाज (1875) और सत्यशोधक समाज (1873) का सही मिलान विकल्प A है।',
      diff: 'Easy',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,history,match',
    },
    {
      exam: sscCgl,
      subjectId: eng.id,
      topicSlug: 'cloze-test-rc',
      chapter: 'Reading Comprehension',
      type: 'passage',
      pEn: 'Passage: Digital Public Infrastructure (DPI) in India—including UPI and DigiLocker—has drastically lowered transaction friction for rural citizens, enabling instant verification of educational credentials and direct benefit transfers.',
      pHi: 'गद्यांश: भारत में डिजिटल पब्लिक इंफ्रास्ट्रक्चर (DPI)—जिसमें UPI और डिजिलॉकर शामिल हैं—ने ग्रामीण नागरिकों के लिए लेन-देन की बाधाओं को काफी कम कर दिया है।',
      qEn: 'According to the passage, what is a primary benefit of India’s Digital Public Infrastructure?',
      qHi: 'गद्यांश के अनुसार, भारत के डिजिटल पब्लिक इंफ्रास्ट्रक्चर का मुख्य लाभ क्या है?',
      aEn: 'Increasing manual paperwork in rural branches',
      aHi: 'ग्रामीण शाखाओं में कागजी कार्रवाई बढ़ाना',
      bEn: 'Lowering transaction friction and enabling instant credential verification',
      bHi: 'लेन-देन की बाधाओं को कम करना और प्रमाणपत्रों का त्वरित सत्यापन',
      cEn: 'Replacing public education with private banks',
      cHi: 'सार्वजनिक शिक्षा को निजी बैंकों से बदलना',
      dEn: 'Restricting direct benefit transfers',
      dHi: 'प्रत्यक्ष लाभ हस्तांतरण को सीमित करना',
      ans: 'B',
      expEn: 'The passage explicitly notes that DPI lowers transaction friction and enables instant verification of credentials.',
      expHi: 'गद्यांश में स्पष्ट उल्लेख है कि DPI लेन-देन की बाधाओं को कम करता है और त्वरित सत्यापन संभव बनाता है।',
      diff: 'Easy',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,passage,english',
    },
    {
      exam: sscCgl,
      subjectId: eng.id,
      topicSlug: 'error-spotting-grammar',
      chapter: 'Subject-Verb Agreement',
      type: 'true_false',
      qEn: 'True or False: The sentence "Neither the teacher nor the students was present in the laboratory" is grammatically correct in standard English.',
      qHi: 'सही या गलत: वाक्य "Neither the teacher nor the students was present in the laboratory" मानक अंग्रेजी व्याकरण के अनुसार सही है।',
      aEn: 'True',
      aHi: 'सही (True)',
      bEn: 'False',
      bHi: 'गलत (False)',
      ans: 'FALSE',
      expEn: 'With "neither...nor", the verb agrees with the nearest subject ("students", plural), so "were" must be used.',
      expHi: '"Neither...nor" के साथ क्रिया निकटतम कर्ता ("students", बहुवचन) के अनुसार लगती है, अतः "were" सही होगा।',
      diff: 'Medium',
      marks: 2,
      neg: 0.5,
      tags: 'ssc-cgl,grammar,true-false',
    },

    // RRB NTPC Questions (4 questions)
    {
      exam: rrbNtpc,
      subjectId: rrbMath.id,
      topicSlug: 'speed-time-train',
      chapter: 'Trains & Distance',
      type: 'single_mcq',
      qEn: 'A 150 m long train crosses a standing pole in 10 seconds. What is the speed of the train in km/h?',
      qHi: '150 मीटर लंबी एक रेलगाड़ी एक खंभे को 10 सेकंड में पार करती है। रेलगाड़ी की चाल किमी/घंटा में क्या है?',
      aEn: '45 km/h',
      aHi: '45 किमी/घंटा',
      bEn: '54 km/h',
      bHi: '54 किमी/घंटा',
      cEn: '60 km/h',
      cHi: '60 किमी/घंटा',
      dEn: '72 km/h',
      dHi: '72 किमी/घंटा',
      ans: 'B',
      expEn: 'Speed = 150/10 = 15 m/s. Converting to km/h: 15 × (18/5) = 54 km/h.',
      expHi: 'चाल = 150/10 = 15 मी/से। किमी/घंटा में बदलने पर: 15 × 18/5 = 54 किमी/घंटा।',
      diff: 'Easy',
      marks: 1,
      neg: 0.33,
      tags: 'rrb-ntpc,trains,maths',
    },
    {
      exam: rrbNtpc,
      subjectId: rrbMath.id,
      topicSlug: 'number-system-lcm',
      chapter: 'LCM & HCF',
      type: 'numerical',
      qEn: 'The HCF of two numbers is 12 and their LCM is 180. If one number is 36, find the other number.',
      qHi: 'दो संख्याओं का म.स. (HCF) 12 और ल.स. (LCM) 180 है। यदि एक संख्या 36 है, तो दूसरी संख्या ज्ञात करें।',
      ans: '60',
      expEn: 'Product of two numbers = HCF × LCM => 36 × x = 12 × 180 => x = 2160 / 36 = 60.',
      expHi: 'दो संख्याओं का गुणनफल = म.स. × ल.स. => 36 × x = 12 × 180 => x = 60।',
      diff: 'Easy',
      marks: 1,
      neg: 0.33,
      tags: 'rrb-ntpc,lcm-hcf,numerical',
    },
    {
      exam: rrbNtpc,
      subjectId: rrbSci.id,
      topicSlug: 'physics-optics-electricity',
      chapter: 'Electricity',
      type: 'single_mcq',
      qEn: 'What is the SI unit of electrical resistance?',
      qHi: 'विद्युत प्रतिरोध (Electrical Resistance) का SI मात्रक क्या है?',
      aEn: 'Volt',
      aHi: 'वोल्ट',
      bEn: 'Ampere',
      bHi: 'एम्पियर',
      cEn: 'Ohm',
      cHi: 'ओम (Ohm)',
      dEn: 'Watt',
      dHi: 'वाट',
      ans: 'C',
      expEn: 'By Ohm’s Law (R = V/I), electrical resistance is measured in Ohms (Ω).',
      expHi: 'ओम के नियम (R = V/I) के अनुसार विद्युत प्रतिरोध का मात्रक ओम (Ω) है।',
      diff: 'Easy',
      marks: 1,
      neg: 0.33,
      tags: 'rrb-ntpc,physics,science',
    },
    {
      exam: rrbNtpc,
      subjectId: rrbSci.id,
      topicSlug: 'indian-railways-gk',
      chapter: 'Indian Railways Zones',
      type: 'single_mcq',
      qEn: 'Where is the headquarters of the East Central Railway (ECR) zone located?',
      qHi: 'पूर्व मध्य रेलवे (ECR) जोन का मुख्यालय कहाँ स्थित है?',
      aEn: 'Kolkata',
      aHi: 'कोलकाता',
      bEn: 'Hajipur',
      bHi: 'हाजीपुर',
      cEn: 'Ranchi',
      cHi: 'रांची',
      dEn: 'Prayagraj',
      dHi: 'प्रयागराज',
      ans: 'B',
      expEn: 'East Central Railway (ECR) headquarters is located at Hajipur, Bihar.',
      expHi: 'पूर्व मध्य रेलवे (ECR) का मुख्यालय बिहार के हाजीपुर में स्थित है।',
      diff: 'Medium',
      marks: 1,
      neg: 0.33,
      tags: 'rrb-ntpc,railways-gk',
    },

    // CTET Questions (3 questions)
    {
      exam: ctet,
      subjectId: cdp.id,
      topicSlug: 'piaget-vygotsky',
      chapter: 'Developmental Theories',
      type: 'single_mcq',
      qEn: 'According to Lev Vygotsky, the gap between what a learner can do independently and what they can achieve with guided support is called:',
      qHi: 'लेव वाइगोत्स्की के अनुसार, शिक्षार्थी स्वतंत्र रूप से क्या कर सकता है और मार्गदर्शन के साथ क्या प्राप्त कर सकता है, इसके बीच के अंतर को क्या कहते हैं?',
      aEn: 'Schema Assimilation',
      aHi: 'स्कीमा आत्मसातीकरण',
      bEn: 'Zone of Proximal Development (ZPD)',
      bHi: 'समीपस्थ विकास का क्षेत्र (ZPD)',
      cEn: 'Sensorimotor Stage',
      cHi: 'संवेदी-गामक अवस्था',
      dEn: 'Operant Conditioning',
      dHi: 'क्रिया प्रसूत अनुबंधन',
      ans: 'B',
      expEn: 'Vygotsky defined ZPD as the learning zone where scaffolding from a More Knowledgeable Other enables mastery.',
      expHi: 'वाइगोत्स्की ने ZPD को उस क्षेत्र के रूप में परिभाषित किया जहाँ पाड़ (Scaffolding) के सहयोग से छात्र सीखता है।',
      diff: 'Easy',
      marks: 1,
      neg: 0,
      tags: 'ctet,cdp,vygotsky',
    },
    {
      exam: ctet,
      subjectId: cdp.id,
      topicSlug: 'inclusive-education-nep',
      chapter: 'NEP 2020',
      type: 'single_mcq',
      qEn: 'What new curricular and pedagogical structure is introduced by the National Education Policy (NEP) 2020?',
      qHi: 'राष्ट्रीय शिक्षा नीति (NEP) 2020 द्वारा कौन सी नई पाठ्यचर्या और शैक्षणिक संरचना लागू की गई है?',
      aEn: '10+2',
      aHi: '10+2',
      bEn: '5+3+3+4',
      bHi: '5+3+3+4',
      cEn: '6+3+3',
      cHi: '6+3+3',
      dEn: '4+4+4',
      dHi: '4+4+4',
      ans: 'B',
      expEn: 'NEP 2020 replaces 10+2 with 5 (Foundational) + 3 (Preparatory) + 3 (Middle) + 4 (Secondary).',
      expHi: 'NEP 2020 में 10+2 के स्थान पर 5+3+3+4 संरचना अपनाई गई है।',
      diff: 'Easy',
      marks: 1,
      neg: 0,
      tags: 'ctet,nep-2020',
    },
    {
      exam: ctet,
      subjectId: evs.id,
      topicSlug: 'evs-pedagogy',
      chapter: 'EVS Pedagogy',
      type: 'single_mcq',
      qEn: 'Which of the following is the most effective method for teaching Environmental Studies at the primary level?',
      qHi: 'प्राथमिक स्तर पर पर्यावरण अध्ययन (EVS) पढ़ाने की सबसे प्रभावी विधि कौन सी है?',
      aEn: 'Rote memorization of textbook definitions',
      aHi: 'पाठ्यपुस्तक की परिभाषाओं को रटना',
      bEn: 'Field visits, observation, and hands-on group inquiry',
      bHi: 'क्षेत्र भ्रमण, अवलोकन और सहभागी गतिविधि-आधारित खोज',
      cEn: 'Dictating long notes without discussion',
      cHi: 'बिना चर्चा के लंबे नोट्स लिखवाना',
      dEn: 'Conducting weekly written tests only',
      dHi: 'केवल साप्ताहिक लिखित परीक्षा लेना',
      ans: 'B',
      expEn: 'Constructivist EVS pedagogy emphasizes direct observation, community linkage, and experiential inquiry.',
      expHi: 'रचनावादी पर्यावरण शिक्षणशास्त्र प्रत्यक्ष अवलोकन और अनुभवात्मक खोज को प्राथमिकता देता है।',
      diff: 'Easy',
      marks: 1,
      neg: 0,
      tags: 'ctet,evs,pedagogy',
    },

    // JSSC CGL Questions (3 questions)
    {
      exam: jsscCgl,
      subjectId: jhGk.id,
      topicSlug: 'tribal-movements-jharkhand',
      chapter: 'Jharkhand History',
      type: 'single_mcq',
      qEn: 'In which year did the historic Santhal Hul (Rebellion) led by Sidhu and Kanhu begin?',
      qHi: 'सिदो और कान्हू के नेतृत्व में ऐतिहासिक संथाल हूल (विद्रोह) किस वर्ष प्रारंभ हुआ था?',
      aEn: '1831',
      aHi: '1831',
      bEn: '1855',
      bHi: '1855',
      cEn: '1895',
      cHi: '1895',
      dEn: '1914',
      dHi: '1914',
      ans: 'B',
      expEn: 'The Santhal Hul began on 30 June 1855 at Bhognadih under Sidhu, Kanhu, Chand, and Bhairav Murmu.',
      expHi: 'संथाल हूल 30 जून 1855 को भोगनाडीह में सिदो-कान्हू के नेतृत्व में शुरू हुआ था।',
      diff: 'Easy',
      marks: 3,
      neg: 1,
      tags: 'jssc-cgl,jharkhand-gk,history',
    },
    {
      exam: jsscCgl,
      subjectId: jhGk.id,
      topicSlug: 'jharkhand-geography-minerals',
      chapter: 'Geography of Jharkhand',
      type: 'single_mcq',
      qEn: 'Which is the highest mountain peak in Jharkhand?',
      qHi: 'झारखंड की सबसे ऊंची पर्वत चोटी कौन सी है?',
      aEn: 'Trikut Parvat',
      aHi: 'त्रिकुट पर्वत',
      bEn: 'Parasnath Hill (Sammed Shikharji)',
      bHi: 'पारसनाथ पहाड़ी (सम्मेद शिखरजी)',
      cEn: 'Tagore Hill',
      cHi: 'टैगोर हिल',
      dEn: 'Netarhat Plateau',
      dHi: 'नेतरहाट पठार',
      ans: 'B',
      expEn: 'Parasnath Hill in Giridih district rises to 1,365 meters, the highest peak in Jharkhand.',
      expHi: 'गिरिडीह जिले में स्थित पारसनाथ पहाड़ी (1,365 मीटर) झारखंड की सर्वोच्च चोटी है।',
      diff: 'Easy',
      marks: 3,
      neg: 1,
      tags: 'jssc-cgl,jharkhand-gk,geography',
    },
    {
      exam: jsscCgl,
      subjectId: comp.id,
      topicSlug: 'networking-internet',
      chapter: 'Networking & Security',
      type: 'single_mcq',
      qEn: 'Which protocol is used to securely transfer web pages over an encrypted connection?',
      qHi: 'एन्क्रिप्टेड कनेक्शन के माध्यम से वेब पेजों को सुरक्षित रूप से स्थानांतरित करने के लिए किस प्रोटोकॉल का उपयोग किया जाता है?',
      aEn: 'FTP',
      aHi: 'FTP',
      bEn: 'SMTP',
      bHi: 'SMTP',
      cEn: 'HTTPS',
      cHi: 'HTTPS',
      dEn: 'TELNET',
      dHi: 'TELNET',
      ans: 'C',
      expEn: 'HTTPS (Hypertext Transfer Protocol Secure) encrypts HTTP traffic over TLS/SSL.',
      expHi: 'HTTPS (हाइपरटेक्स्ट ट्रांसफर प्रोटोकॉल सिक्योर) TLS/SSL के माध्यम से डेटा को एन्क्रिप्ट करता है।',
      diff: 'Easy',
      marks: 3,
      neg: 1,
      tags: 'jssc-cgl,computer,networking',
    },
  ];

  const insertedQIdsByExam = new Map<number, Array<{ id: number; subjectId: number; marks: number }>>();

  for (const q of seedQuestions) {
    const topicId = q.topicSlug ? getTopic(q.subjectId, q.topicSlug)?.id ?? null : null;
    const hash = computeQuestionContentHash(q.qEn, q.subjectId);
    const res = insertQ.run(
      q.exam.category_id,
      q.exam.id,
      q.subjectId,
      topicId,
      q.chapter,
      q.type,
      q.qEn,
      q.qHi,
      q.pEn || '',
      q.pHi || '',
      q.aEn || '',
      q.aHi || '',
      q.bEn || '',
      q.bHi || '',
      q.cEn || '',
      q.cHi || '',
      q.dEn || '',
      q.dHi || '',
      q.ans,
      q.expEn,
      q.expHi,
      q.diff,
      q.marks,
      q.neg,
      q.tags,
      hash
    );
    const qId = Number(res.lastInsertRowid);
    const list = insertedQIdsByExam.get(q.exam.id) || [];
    list.push({ id: qId, subjectId: q.subjectId, marks: q.marks });
    insertedQIdsByExam.set(q.exam.id, list);
  }

  // Seed Test Series & Published Mock Tests
  const insSeries = db.prepare(`
    INSERT INTO test_series (
      category_id, exam_id, slug, title_en, title_hi, description_en, description_hi,
      language, is_paid, price_inr, discount_price_inr, status, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Bilingual (EN/HI)', ?, ?, ?, 'published', ?)
  `);

  const sscSeriesId = Number(
    insSeries.run(
      sscCgl.category_id,
      sscCgl.id,
      'ssc-cgl-tier1-2027-series',
      'SSC CGL Tier-I 2027 Complete Test Series',
      'एसएससी सीजीएल टियर-I 2027 संपूर्ण टेस्ट सीरीज़',
      'Full-length bilingual CBT mocks, sectional drills, and previous year question papers with negative marking (+2 / -0.5).',
      'द्विभाषी सीबीटी मॉक टेस्ट, सेक्शनल अभ्यास और विगत वर्ष प्रश्न पत्र (+2 / -0.5 नकारात्मक अंकन के साथ)।',
      0,
      0,
      0,
      1
    ).lastInsertRowid
  );

  const rrbSeriesId = Number(
    insSeries.run(
      rrbNtpc.category_id,
      rrbNtpc.id,
      'rrb-ntpc-cbt1-series',
      'RRB NTPC CBT-1 Rapid Practice Series',
      'आरआरबी एनटीपीसी सीबीटी-1 अभ्यास सीरीज़',
      'Railway CBT-pattern Mathematics & General Science tests with 1/3rd negative marking.',
      'रेलवे सीबीटी पैटर्न पर आधारित गणित और सामान्य विज्ञान टेस्ट सीरीज़।',
      0,
      0,
      0,
      2
    ).lastInsertRowid
  );

  const ctetSeriesId = Number(
    insSeries.run(
      ctet.category_id,
      ctet.id,
      'ctet-paper1-bilingual-series',
      'CTET Paper-I Bilingual Pedagogy Series',
      'सीटीईटी पेपर-I द्विभाषी शिक्षाशास्त्र सीरीज़',
      'Zero negative marking diagnostic and full-length mock tests aligned with NEP 2020 and NCERT.',
      'शून्य नकारात्मक अंकन और एनईपी 2020 पर आधारित सीटीईटी मॉक टेस्ट सीरीज़।',
      0,
      0,
      0,
      3
    ).lastInsertRowid
  );

  const jsscSeriesId = Number(
    insSeries.run(
      jsscCgl.category_id,
      jsscCgl.id,
      'jssc-cgl-paper3-special',
      'JSSC CGL Paper-III Jharkhand Special Series',
      'जेएसएससी सीजीएल पेपर-III झारखंड विशेष सीरीज़',
      'High-yield Jharkhand GK & Computer Knowledge tests designed for JSSC Paper-III (+3 / -1).',
      'झारखंड सामान्य ज्ञान और कंप्यूटर ज्ञान पर आधारित जेएसएससी पेपर-III मॉक टेस्ट।',
      0,
      0,
      0,
      4
    ).lastInsertRowid
  );

  const insTest = db.prepare(`
    INSERT INTO tests (
      test_series_id, exam_id, scoring_rule_version_id, slug, title_en, title_hi,
      test_type, instructions_en, instructions_hi, duration_seconds, total_marks, passing_marks,
      negative_marking, randomize_questions, randomize_options, attempt_limit, is_free, is_published, leaderboard_public
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 10, 1, 1, 1)
  `);

  const insSec = db.prepare(
    'INSERT INTO test_sections (test_id, name_en, name_hi, sort_order) VALUES (?, ?, ?, ?)'
  );
  const insTq = db.prepare(
    'INSERT INTO test_questions (test_id, section_id, question_id, sort_order) VALUES (?, ?, ?, ?)'
  );

  // 1. SSC CGL Free Diagnostic CBT Mock (8 Qs, 4 sections, 15 mins, +2/-0.5)
  const sscTestId = Number(
    insTest.run(
      sscSeriesId,
      sscCgl.id,
      1,
      'ssc-cgl-tier1-free-mock-1',
      'SSC CGL Tier-I Free CBT Mock Test #1',
      'एसएससी सीजीएल टियर-I निःशुल्क सीबीटी मॉक टेस्ट #1',
      'full_mock',
      'All questions are bilingual. Positive marking +2.0, negative marking -0.5 for wrong responses. Timer is synchronized with server.',
      'सभी प्रश्न द्विभाषी हैं। सही उत्तर पर +2.0 अंक और गलत उत्तर पर -0.5 अंक कटेंगे। टाइमर सर्वर से सिंक है।',
      900,
      16,
      6,
      1
    ).lastInsertRowid
  );

  const secQuant = Number(insSec.run(sscTestId, 'Quantitative Aptitude', 'मात्रात्मक अभिरुचि', 1).lastInsertRowid);
  const secReas = Number(insSec.run(sscTestId, 'General Reasoning', 'तर्कशक्ति', 2).lastInsertRowid);
  const secGa = Number(insSec.run(sscTestId, 'General Awareness', 'सामान्य जागरूकता', 3).lastInsertRowid);
  const secEng = Number(insSec.run(sscTestId, 'English Comprehension', 'अंग्रेजी', 4).lastInsertRowid);

  const sscSecBySubj = new Map<number, number>([
    [quant.id, secQuant],
    [reasoning.id, secReas],
    [ga.id, secGa],
    [eng.id, secEng],
  ]);

  let order = 1;
  for (const item of insertedQIdsByExam.get(sscCgl.id) || []) {
    insTq.run(sscTestId, sscSecBySubj.get(item.subjectId) ?? secQuant, item.id, order++);
  }

  // 2. RRB NTPC Free Mock (4 Qs, 10 mins, +1/-0.33)
  const rrbTestId = Number(
    insTest.run(
      rrbSeriesId,
      rrbNtpc.id,
      3,
      'rrb-ntpc-cbt1-free-mock-1',
      'RRB NTPC CBT-1 Free Mini Mock #1',
      'आरआरबी एनटीपीसी सीबीटी-1 निःशुल्क मिनी मॉक #1',
      'sectional',
      'Includes Maths & General Science questions following Railway CBT 1/3rd negative marking.',
      'रेलवे सीबीटी पैटर्न के अनुसार गणित और सामान्य विज्ञान के प्रश्न (1/3 नकारात्मक अंकन)।',
      600,
      4,
      2,
      1
    ).lastInsertRowid
  );
  const rrbSecMain = Number(insSec.run(rrbTestId, 'Maths & General Science', 'गणित एवं विज्ञान', 1).lastInsertRowid);
  order = 1;
  for (const item of insertedQIdsByExam.get(rrbNtpc.id) || []) {
    insTq.run(rrbTestId, rrbSecMain, item.id, order++);
  }

  // 3. CTET Paper-I Free Practice Test (3 Qs, 10 mins, +1/0)
  const ctetTestId = Number(
    insTest.run(
      ctetSeriesId,
      ctet.id,
      2,
      'ctet-cdp-evs-free-diagnostic',
      'CTET Paper-I CDP & EVS Diagnostic Test',
      'सीटीईटी पेपर-I बाल विकास एवं पर्यावरण टेस्ट',
      'subject_test',
      'No negative marking. Every correct answer carries +1 mark.',
      'कोई नकारात्मक अंकन नहीं है। प्रत्येक सही उत्तर के लिए +1 अंक।',
      600,
      3,
      2,
      0
    ).lastInsertRowid
  );
  const ctetSec = Number(insSec.run(ctetTestId, 'CDP & EVS', 'बाल विकास व पर्यावरण', 1).lastInsertRowid);
  order = 1;
  for (const item of insertedQIdsByExam.get(ctet.id) || []) {
    insTq.run(ctetTestId, ctetSec, item.id, order++);
  }

  // 4. JSSC CGL Paper-III Free Mock (3 Qs, 10 mins, +3/-1)
  const jsscTestId = Number(
    insTest.run(
      jsscSeriesId,
      jsscCgl.id,
      1,
      'jssc-cgl-jharkhand-gk-mock-1',
      'JSSC CGL Jharkhand GK & Computer Mock #1',
      'जेएसएससी सीजीएल झारखंड जीके एवं कंप्यूटर मॉक #1',
      'pyq',
      'JSSC Paper-III scoring: +3 marks for correct answer, -1 mark for incorrect answer.',
      'जेएसएससी पेपर-III अंकन: सही उत्तर पर +3 अंक और गलत उत्तर पर -1 अंक।',
      600,
      9,
      3,
      1
    ).lastInsertRowid
  );
  const jsscSec = Number(insSec.run(jsscTestId, 'Jharkhand GK & Computer', 'झारखंड जीके एवं कंप्यूटर', 1).lastInsertRowid);
  order = 1;
  for (const item of insertedQIdsByExam.get(jsscCgl.id) || []) {
    insTq.run(jsscTestId, jsscSec, item.id, order++);
  }
}
