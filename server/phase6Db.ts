import type { DatabaseSync } from 'node:sqlite';

export function initializePhase6Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS community_doubts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_id INTEGER NOT NULL,
      subject_id INTEGER DEFAULT NULL,
      exam_id INTEGER DEFAULT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      tags TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      upvotes INTEGER NOT NULL DEFAULT 0,
      views INTEGER NOT NULL DEFAULT 0,
      accepted_answer_id INTEGER DEFAULT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_doubts_status_created ON community_doubts(status, is_pinned DESC, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_doubts_subject ON community_doubts(subject_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS community_doubt_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doubt_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      body TEXT NOT NULL,
      is_instructor_verified INTEGER NOT NULL DEFAULT 0,
      is_accepted INTEGER NOT NULL DEFAULT 0,
      upvotes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (doubt_id) REFERENCES community_doubts(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_doubt_answers_doubt ON community_doubt_answers(doubt_id, is_accepted DESC, is_instructor_verified DESC, upvotes DESC);

    CREATE TABLE IF NOT EXISTS community_doubt_votes (
      user_id INTEGER NOT NULL,
      target_type TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, target_type, target_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flashcard_decks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      subject_id INTEGER DEFAULT NULL,
      description_en TEXT NOT NULL DEFAULT '',
      description_hi TEXT NOT NULL DEFAULT '',
      is_system INTEGER NOT NULL DEFAULT 0,
      is_public INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER DEFAULT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS flashcards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deck_id INTEGER NOT NULL,
      front_en TEXT NOT NULL,
      front_hi TEXT NOT NULL,
      back_en TEXT NOT NULL,
      back_hi TEXT NOT NULL,
      tag TEXT NOT NULL DEFAULT '',
      source_ref TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (deck_id) REFERENCES flashcard_decks(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_flashcards_deck ON flashcards(deck_id, sort_order ASC);

    CREATE TABLE IF NOT EXISTS flashcard_progress (
      user_id INTEGER NOT NULL,
      flashcard_id INTEGER NOT NULL,
      ease_factor REAL NOT NULL DEFAULT 2.5,
      interval_days INTEGER NOT NULL DEFAULT 0,
      repetitions INTEGER NOT NULL DEFAULT 0,
      next_review_date TEXT NOT NULL,
      last_quality INTEGER NOT NULL DEFAULT 0,
      last_reviewed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, flashcard_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (flashcard_id) REFERENCES flashcards(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_fc_progress_due ON flashcard_progress(user_id, next_review_date);

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      status TEXT NOT NULL DEFAULT 'sent',
      provider_host TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_email_logs_created ON email_logs(created_at DESC);
  `);
}

export function seedPhase6Database(db: DatabaseSync): void {
  // 1. Seed Flashcard Decks & Cards (idempotent)
  const deckCount = (db.prepare('SELECT COUNT(*) as c FROM flashcard_decks').get() as { c: number }).c;
  if (deckCount === 0) {
    const insertDeck = db.prepare(`
      INSERT OR IGNORE INTO flashcard_decks
        (slug, title_en, title_hi, category, description_en, description_hi, is_system, is_public, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)
    `);
    const insertCard = db.prepare(`
      INSERT INTO flashcards (deck_id, front_en, front_hi, back_en, back_hi, tag, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const decks = [
      {
        slug: 'current-affairs-dec-2026',
        title_en: 'Daily Current Affairs Rapid Recall',
        title_hi: 'दैनिक करेंट अफेयर्स त्वरित रिविज़न',
        category: 'current-affairs',
        desc_en: 'High-yield national schemes, RBI updates, ISRO milestones, and Jharkhand news.',
        desc_hi: 'राष्ट्रीय योजनाएँ, RBI अपडेट, ISRO उपलब्धियाँ और झारखंड समाचार।',
        cards: [
          [
            'Which institution publishes the National Strategy for Financial Education in India?',
            'भारत में वित्तीय शिक्षा के लिए राष्ट्रीय रणनीति कौन सी संस्था जारी करती है?',
            'Reserve Bank of India (RBI), in coordination with SEBI, IRDAI, and PFRDA.',
            'भारतीय रिज़र्व बैंक (RBI), SEBI, IRDAI और PFRDA के समन्वय से।',
            'Economy',
          ],
          [
            'What is the main advantage of Digital Public Infrastructure (DPI) in rural districts?',
            'ग्रामीण जिलों में डिजिटल सार्वजनिक अवसंरचना (DPI) का मुख्य लाभ क्या है?',
            'Interoperable registries connect cooperative banks, agri-advisories, and skill verification platforms seamlessly.',
            'इंटरऑपरेबल रजिस्ट्री सहकारी बैंकों, कृषि सलाह और कौशल सत्यापन मंचों को जोड़ती हैं।',
            'National',
          ],
          [
            'Why are compact Earth observation satellites vital for flood mapping?',
            'बाढ़ मानचित्रण के लिए कॉम्पैक्ट पृथ्वी अवलोकन उपग्रह क्यों महत्वपूर्ण हैं?',
            'Higher revisit rates provide faster disaster tracking and precise crop advisory updates.',
            'तेज़ पुनरावृत्ति अंतराल से आपदा निगरानी और सटीक कृषि सलाह तुरंत मिलती है।',
            'Science & Tech',
          ],
          [
            'How do Dedicated Freight Corridors improve Indian Railways efficiency?',
            'डेडिकेटेड फ्रेट कॉरिडोर भारतीय रेलवे की दक्षता कैसे बढ़ाते हैं?',
            'They separate freight from passenger lines, cutting average transit time and diesel usage.',
            'वे मालगाड़ियों को यात्री ट्रेनों से अलग करते हैं, जिससे समय और डीजल की बचत होती है।',
            'Infrastructure',
          ],
          [
            'What is the focus of Jharkhand Multilingual Heritage & Science Reading Corners?',
            'झारखंड बहुभाषी विरासत और विज्ञान पठन कोनों का मुख्य उद्देश्य क्या है?',
            'Foundational literacy in regional languages alongside Hindi and English in middle schools.',
            'मध्य विद्यालयों में हिंदी व अंग्रेज़ी के साथ क्षेत्रीय भाषाओं में बुनियादी साक्षरता बढ़ाना।',
            'Jharkhand GK',
          ],
          [
            'Which initiative expands district-level sports coaching ahead of Asian multi-sport cycles?',
            'एशियाई बहु-खेल चक्र से पहले जिला स्तरीय कोचिंग केंद्र कौन सी पहल बढ़ाती है?',
            'Khelo India district youth centers supporting grassroots talent and sports science.',
            'खेलो इंडिया जिला युवा केंद्र, जो जमीनी प्रतिभा और खेल विज्ञान को बढ़ावा देते हैं।',
            'Sports',
          ],
        ],
      },
      {
        slug: 'quant-formulas-shortcuts',
        title_en: 'Quant Formulas & Exam Shortcuts',
        title_hi: 'गणित सूत्र और त्वरित ट्रिक्स',
        category: 'quant',
        desc_en: 'Must-memorize SSC CGL & Railway NTPC arithmetic and algebra identities.',
        desc_hi: 'SSC CGL और रेलवे NTPC के लिए अनिवार्य अंकगणित व बीजगणित सूत्र।',
        cards: [
          [
            'Successive percentage change formula for +a% followed by +b%?',
            '+a% और फिर +b% के क्रमिक प्रतिशत परिवर्तन का सूत्र क्या है?',
            'Net % change = a + b + (a × b) / 100.',
            'कुल प्रतिशत परिवर्तन = a + b + (a × b) / 100।',
            'Percentage',
          ],
          [
            'Difference between Compound Interest and Simple Interest for 2 years?',
            '2 वर्षों के चक्रवृद्धि ब्याज और साधारण ब्याज का अंतर क्या है?',
            'CI − SI (2 yrs) = P × (R / 100)².',
            'CI − SI (2 वर्ष) = P × (R / 100)²।',
            'CI & SI',
          ],
          [
            'Average speed when equal distances are covered at speeds x and y?',
            'जब समान दूरी x और y गति से तय की जाए, तो औसत गति क्या होगी?',
            'Average Speed = 2xy / (x + y).',
            'औसत गति = 2xy / (x + y)।',
            'Time & Distance',
          ],
          [
            'Algebraic identity for a³ + b³?',
            'a³ + b³ का बीजगणितीय सूत्र क्या है?',
            'a³ + b³ = (a + b)(a² − ab + b²).',
            'a³ + b³ = (a + b)(a² − ab + b²) ।',
            'Algebra',
          ],
          [
            'Ratio of areas of two similar triangles with corresponding sides a and b?',
            'a और b संगत भुजाओं वाले दो समरूप त्रिभुजों के क्षेत्रफलों का अनुपात?',
            'Area₁ : Area₂ = a² : b².',
            'क्षेत्रफल₁ : क्षेत्रफल₂ = a² : b²।',
            'Geometry',
          ],
          [
            'If x + 1/x = k, what is the value of x² + 1/x²?',
            'यदि x + 1/x = k हो, तो x² + 1/x² का मान क्या होगा?',
            'x² + 1/x² = k² − 2.',
            'x² + 1/x² = k² − 2।',
            'Algebra',
          ],
        ],
      },
      {
        slug: 'indian-polity-constitution',
        title_en: 'Indian Polity Key Articles',
        title_hi: 'भारतीय राजव्यवस्था मुख्य अनुच्छेद',
        category: 'polity',
        desc_en: 'Frequently asked Constitutional Articles, Schedules, and Amendments.',
        desc_hi: 'परीक्षाओं में बार-बार पूछे जाने वाले अनुच्छेद, अनुसूचियाँ और संशोधन।',
        cards: [
          [
            'Which Article empowers the Supreme Court to issue writs for Fundamental Rights?',
            'कौन सा अनुच्छेद सर्वोच्च न्यायालय को मौलिक अधिकारों हेतु रिट जारी करने की शक्ति देता है?',
            'Article 32 (described by Dr. B. R. Ambedkar as the Heart and Soul of the Constitution).',
            'अनुच्छेद 32 (डॉ. आंबेडकर द्वारा संविधान की आत्मा कहा गया)।',
            'Fundamental Rights',
          ],
          [
            'Which Amendment added the words Socialist, Secular, and Integrity to the Preamble?',
            'किस संशोधन द्वारा प्रस्तावना में समाजवादी, पंथनिरपेक्ष और अखंडता शब्द जोड़े गए?',
            '42nd Constitutional Amendment Act, 1976.',
            '42वाँ संविधान संशोधन अधिनियम, 1976।',
            'Amendments',
          ],
          [
            'Which Article deals with the Finance Commission of India?',
            'भारत के वित्त आयोग से कौन सा अनुच्छेद संबंधित है?',
            'Article 280 (constituted by the President every 5 years).',
            'अनुच्छेद 280 (राष्ट्रपति द्वारा प्रत्येक 5 वर्ष में गठित)।',
            'Constitutional Bodies',
          ],
          [
            'Which Article prohibits Untouchability in India?',
            'भारत में अस्पृश्यता का उन्मूलन किस अनुच्छेद में है?',
            'Article 17 (Right to Equality).',
            'अनुच्छेद 17 (समानता का अधिकार)।',
            'Fundamental Rights',
          ],
          [
            'Which Schedule of the Constitution contains the Anti-Defection Law?',
            'दल-बदल विरोधी कानून संविधान की किस अनुसूची में है?',
            '10th Schedule (added by the 52nd Amendment Act, 1985).',
            '10वीं अनुसूची (52वाँ संशोधन अधिनियम, 1985 द्वारा जोड़ा गया)।',
            'Schedules',
          ],
          [
            'What is the maximum gap allowed between two sessions of Parliament?',
            'संसद के दो सत्रों के बीच अधिकतम कितने समय का अंतर हो सकता है?',
            'Six months (Article 85).',
            'छह महीने (अनुच्छेद 85)।',
            'Parliament',
          ],
        ],
      },
    ];

    decks.forEach((d, idx) => {
      const info = insertDeck.run(d.slug, d.title_en, d.title_hi, d.category, d.desc_en, d.desc_hi, idx + 1);
      const deckId = Number(info.lastInsertRowid);
      d.cards.forEach((c, cIdx) => {
        insertCard.run(deckId, c[0], c[1], c[2], c[3], c[4], cIdx + 1);
      });
    });
  }

  seedCommunityDoubtsIfEmpty(db);
}

export function seedCommunityDoubtsIfEmpty(db: DatabaseSync): void {
  const doubtCount = (db.prepare('SELECT COUNT(*) as c FROM community_doubts').get() as { c: number }).c;
  if (doubtCount > 0) return;

  const anyUser = db.prepare('SELECT id FROM users ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
  if (!anyUser) return;

  const subjects = db.prepare('SELECT id, name_en FROM subjects').all() as Array<{ id: number; name_en: string }>;
  const findSub = (kw: string) => subjects.find((s) => s.name_en.toLowerCase().includes(kw))?.id ?? null;

  const insDoubt = db.prepare(`
    INSERT INTO community_doubts
      (author_id, subject_id, title, body, tags, status, upvotes, views, is_pinned)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insAnswer = db.prepare(`
    INSERT INTO community_doubt_answers
      (doubt_id, author_id, body, is_instructor_verified, is_accepted, upvotes)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const seedItems = [
    {
      subjectId: findSub('math') || findSub('quant'),
      title: 'Fastest trick for 2-year vs 3-year CI − SI difference in SSC CGL?',
      body: 'I keep wasting over 90 seconds calculating compound interest manually in mock tests. What is the shortest formula for 2-year and 3-year CI − SI difference?',
      tags: 'SSC CGL,CI & SI,Shortcut',
      status: 'solved',
      upvotes: 14,
      views: 112,
      pinned: 1,
      answer:
        'Use these two direct formulas:\n• 2 Years: D = P × (R/100)²\n• 3 Years: D = P × (R/100)² × (300 + R)/100\n\nFor example, if P = ₹10,000 and R = 10%, 2-yr diff = ₹100 and 3-yr diff = ₹100 × 3.1 = ₹310. Saves over a minute per question!',
    },
    {
      subjectId: findSub('jharkhand') || findSub('general'),
      title: 'Which Jharkhand festivals are asked most frequently in JSSC CGL Paper 3?',
      body: 'Could someone summarize the key tribal festivals of Jharkhand with their month and deity/significance for quick revision?',
      tags: 'JSSC CGL,Jharkhand GK',
      status: 'solved',
      upvotes: 9,
      views: 84,
      pinned: 0,
      answer:
        'High-yield list for JSSC CGL:\n1. Sarhul (Chaitra Shukla Tritiya) — worship of Sal tree & Earth.\n2. Karma (Bhadrapada Shukla Ekadashi) — brother-sister & harvest festival.\n3. Sohrai (Kartik Amavasya) — cattle worship & wall art.\n4. Tusu / Makar (Pausha/January) — winter harvest in Singhbhum & Panchpargana.',
    },
    {
      subjectId: findSub('reason'),
      title: 'Syllogism: Is "Some A are not B" valid when "All A are C" and "No C is B"?',
      body: 'Always confused between definite conclusion and possibility cases in Railway NTPC syllogism questions.',
      tags: 'Railway NTPC,Syllogism,Reasoning',
      status: 'open',
      upvotes: 5,
      views: 49,
      pinned: 0,
      answer:
        'Yes, it is definitely true! Since all A sit completely inside C, and C has zero overlap with B, NO A can be B. And whenever "No A is B" is definitely true, "Some A are not B" automatically follows.',
    },
    {
      subjectId: findSub('child') || findSub('general'),
      title: 'Difference between Piaget Assimilation and Accommodation for CTET?',
      body: 'I mix these two terms up under exam pressure. Any crisp everyday example to remember them permanently?',
      tags: 'CTET,CDP,Piaget',
      status: 'open',
      upvotes: 7,
      views: 63,
      pinned: 0,
      answer: '',
    },
  ];

  for (const item of seedItems) {
    const dRes = insDoubt.run(
      anyUser.id,
      item.subjectId,
      item.title,
      item.body,
      item.tags,
      item.status,
      item.upvotes,
      item.views,
      item.pinned
    );
    const doubtId = Number(dRes.lastInsertRowid);
    if (item.answer) {
      const aRes = insAnswer.run(
        doubtId,
        anyUser.id,
        item.answer,
        1,
        item.status === 'solved' ? 1 : 0,
        Math.max(2, Math.floor(item.upvotes / 2))
      );
      if (item.status === 'solved') {
        db.prepare('UPDATE community_doubts SET accepted_answer_id = ? WHERE id = ?').run(
          Number(aRes.lastInsertRowid),
          doubtId
        );
      }
    }
  }
}
