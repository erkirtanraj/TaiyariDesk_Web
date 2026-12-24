import type { DatabaseSync } from 'node:sqlite';

export function initializePhase5Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS current_affairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      publish_date TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'national',
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      summary_en TEXT NOT NULL DEFAULT '',
      summary_hi TEXT NOT NULL DEFAULT '',
      body_en TEXT NOT NULL DEFAULT '',
      body_hi TEXT NOT NULL DEFAULT '',
      source_label TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      importance TEXT NOT NULL DEFAULT 'high',
      exam_tags TEXT DEFAULT 'SSC,Railway,State PSC',
      status TEXT NOT NULL DEFAULT 'published',
      linked_test_id INTEGER DEFAULT NULL,
      quiz_questions_json TEXT NOT NULL DEFAULT '[]',
      created_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_current_affairs_date ON current_affairs(publish_date DESC, status);
    CREATE INDEX IF NOT EXISTS idx_current_affairs_cat ON current_affairs(category, status);

    CREATE TABLE IF NOT EXISTS current_affairs_quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      article_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      answers_json TEXT NOT NULL DEFAULT '{}',
      completed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (article_id) REFERENCES current_affairs(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_ca_attempts_user ON current_affairs_quiz_attempts(user_id, article_id);

    CREATE TABLE IF NOT EXISTS student_study_goals (
      user_id INTEGER PRIMARY KEY,
      daily_minutes_goal INTEGER NOT NULL DEFAULT 60,
      daily_questions_goal INTEGER NOT NULL DEFAULT 25,
      target_exam_id INTEGER DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_study_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      activity_date TEXT NOT NULL,
      minutes_studied INTEGER NOT NULL DEFAULT 0,
      questions_practiced INTEGER NOT NULL DEFAULT 0,
      quizzes_completed INTEGER NOT NULL DEFAULT 0,
      lessons_completed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, activity_date),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_question_bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      personal_note TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'cbt',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, question_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_error_notebook_state (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      note TEXT DEFAULT '',
      last_reviewed_at TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, question_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS live_class_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      live_class_id INTEGER NOT NULL,
      remind_minutes_before INTEGER NOT NULL DEFAULT 15,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, live_class_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (live_class_id) REFERENCES live_classes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS uploaded_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      storage_key TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      kind TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'public',
      public_url TEXT DEFAULT '',
      uploaded_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

export function seedPhase5Database(db: DatabaseSync): void {
  // One-time idempotent migration: surface Current Affairs in the top navbar for existing DBs
  const navFlag = db
    .prepare("SELECT setting_value FROM settings WHERE setting_key = 'phase5_nav_ca_enabled'")
    .get() as { setting_value: string } | undefined;
  if (!navFlag) {
    const navRow = db
      .prepare("SELECT setting_value FROM settings WHERE setting_key = 'nav_items_json'")
      .get() as { setting_value: string } | undefined;
    if (navRow?.setting_value) {
      try {
        const items = JSON.parse(navRow.setting_value) as Array<Record<string, unknown>>;
        if (Array.isArray(items)) {
          let found = false;
          const updated = items.map((item) => {
            if (item && item.target === 'current-affairs') {
              found = true;
              return { ...item, visible: true };
            }
            return item;
          });
          if (!found) {
            updated.push({
              id: 'current-affairs',
              target: 'current-affairs',
              label_en: 'Current Affairs',
              label_hi: 'करेंट अफेयर्स',
              icon: 'newspaper',
              visible: true,
            });
          }
          db.prepare(
            "UPDATE settings SET setting_value = ?, updated_at = datetime('now') WHERE setting_key = 'nav_items_json'"
          ).run(JSON.stringify(updated));
        }
      } catch {
        // Keep existing nav_items_json if malformed
      }
    }
    db.prepare(
      "INSERT OR REPLACE INTO settings (setting_key, setting_group, setting_value) VALUES ('phase5_nav_ca_enabled', 'system', '1')"
    ).run();
  }

  const caSeedFlag = db
    .prepare("SELECT setting_value FROM settings WHERE setting_key = 'phase5_ca_seeded_v2'")
    .get() as { setting_value: string } | undefined;
  if (caSeedFlag) return;

  const today = new Date().toISOString().slice(0, 10);
  const dMinus = (days: number) => {
    const dt = new Date();
    dt.setUTCDate(dt.getUTCDate() - days);
    return dt.toISOString().slice(0, 10);
  };

  const articles = [
    {
      slug: 'digital-public-infrastructure-expansion-2026',
      publish_date: today,
      category: 'national',
      title_en: 'India Expands Digital Public Infrastructure Framework Across Rural Districts',
      title_hi: 'भारत ने ग्रामीण जिलों में डिजिटल सार्वजनिक अवसंरचना (DPI) का विस्तार किया',
      summary_en: 'New interoperable registries connect cooperative banks, agri-advisory portals, and skill verification platforms across 450+ districts.',
      summary_hi: 'नए इंटरऑपरेबल रजिस्ट्रियों से 450+ जिलों में सहकारी बैंक, कृषि-सलाह पोर्टल और कौशल सत्यापन मंच जुड़ रहे हैं।',
      body_en: 'The Union Ministry of Electronics and Information Technology unveiled the next phase of India’s Digital Public Infrastructure (DPI) rollout targeting rural block offices and district employment exchanges.\n\nKey highlights for competitive exams:\n• Focus on open APIs, consent-based document sharing, and multilingual voice assistance.\n• Direct integration with district skill councils and scholarship verification portals.\n• Aims to reduce manual service turnaround time by over 60% in Tier-3 blocks.',
      body_hi: 'केंद्रीय इलेक्ट्रॉनिकी और सूचना प्रौद्योगिकी मंत्रालय ने ग्रामीण ब्लॉक कार्यालयों और जिला रोजगार कार्यालयों के लिए भारत के डिजिटल सार्वजनिक अवसंरचना (DPI) के अगले चरण की घोषणा की।\n\nपरीक्षा की दृष्टि से मुख्य बिंदु:\n• ओपन API, सहमति-आधारित दस्तावेज़ साझाकरण और बहुभाषी वॉयस सहायता पर ज़ोर।\n• जिला कौशल परिषदों और छात्रवृत्ति सत्यापन पोर्टलों के साथ सीधा एकीकरण।\n• टियर-3 ब्लॉकों में सेवा समय को 60% से अधिक कम करने का लक्ष्य।',
      source_label: 'PIB Daily Brief',
      importance: 'critical',
      exam_tags: 'SSC CGL,RRB NTPC,UPSC,JPSC',
      quiz: [
        {
          question_en: 'Which ministry oversees India’s Digital Public Infrastructure (DPI) rollout?',
          question_hi: 'भारत में डिजिटल सार्वजनिक अवसंरचना (DPI) का संचालन कौन-सा मंत्रालय करता है?',
          option_a_en: 'Ministry of Electronics and IT (MeitY)',
          option_a_hi: 'इलेक्ट्रॉनिकी और सूचना प्रौद्योगिकी मंत्रालय (MeitY)',
          option_b_en: 'Ministry of Rural Development',
          option_b_hi: 'ग्रामीण विकास मंत्रालय',
          option_c_en: 'Ministry of Finance',
          option_c_hi: 'वित्त मंत्रालय',
          option_d_en: 'Ministry of Home Affairs',
          option_d_hi: 'गृह मंत्रालय',
          correct_answer: 'A',
          explanation_en: 'MeitY coordinates national DPI standards including DigiLocker, UPI frameworks, and open API registries.',
          explanation_hi: 'MeitY राष्ट्रीय DPI मानकों जैसे डिजिलॉकर, UPI फ्रेमवर्क और ओपन API रजिस्ट्रियों का समन्वय करता है।',
        },
        {
          question_en: 'What is a primary design principle of DPI highlighted in the initiative?',
          question_hi: 'इस पहल में DPI के किस मुख्य सिद्धांत पर ज़ोर दिया गया है?',
          option_a_en: 'Closed proprietary silos',
          option_a_hi: 'बंद स्वामित्व वाली प्रणाली',
          option_b_en: 'Interoperable open APIs with user consent',
          option_b_hi: 'उपयोगकर्ता सहमति के साथ इंटरऑपरेबल ओपन API',
          option_c_en: 'Cash-only subsidies',
          option_c_hi: 'केवल नकद सब्सिडी',
          option_d_en: 'Single-language portals',
          option_d_hi: 'एकभाषी पोर्टल',
          correct_answer: 'B',
          explanation_en: 'DPI relies on interoperable open APIs and consent-based verification.',
          explanation_hi: 'DPI इंटरऑपरेबल ओपन API और सहमति-आधारित सत्यापन पर आधारित है।',
        },
        {
          question_en: 'Approximately how many districts are covered in the expanded rollout?',
          question_hi: 'इस विस्तारित चरण में लगभग कितने जिलों को शामिल किया गया है?',
          option_a_en: '120 districts',
          option_a_hi: '120 जिले',
          option_b_en: '250 districts',
          option_b_hi: '250 जिले',
          option_c_en: '450+ districts',
          option_c_hi: '450+ जिले',
          option_d_en: '75 districts',
          option_d_hi: '75 जिले',
          correct_answer: 'C',
          explanation_en: 'The brief specifies integration across 450+ rural districts.',
          explanation_hi: 'इस संक्षिप्त रिपोर्ट में 450+ ग्रामीण जिलों में एकीकरण का उल्लेख है।',
        },
      ],
    },
    {
      slug: 'rbi-financial-literacy-digital-payments-update',
      publish_date: today,
      category: 'economy',
      title_en: 'RBI Highlights Rise in Small-Ticket Instant Digital Transactions',
      title_hi: 'RBI ने छोटे मूल्य के त्वरित डिजिटल लेनदेन में वृद्धि पर रिपोर्ट जारी की',
      summary_en: 'Merchant QR adoption and offline-capable payment rails drove record monthly transaction volumes across semi-urban centers.',
      summary_hi: 'व्यापारी QR अपनाने और ऑफ़लाइन भुगतान प्रणाली से अर्ध-शहरी क्षेत्रों में रिकॉर्ड मासिक लेनदेन दर्ज हुए।',
      body_en: 'The Reserve Bank of India noted sustained growth in low-value peer-to-merchant payments powered by simplified QR codes and vernacular payment alerts.\n\nExam takeaway:\n• Financial inclusion metrics continue improving under the National Strategy for Financial Education.\n• Offline digital wallets help commuters and rural merchants with intermittent mobile coverage.',
      body_hi: 'भारतीय रिज़र्व बैंक (RBI) ने सरल QR कोड और स्थानीय भाषा के भुगतान अलर्ट के माध्यम से छोटे मूल्य के डिजिटल भुगतानों में निरंतर वृद्धि दर्ज की।\n\nपरीक्षा बिंदु:\n• राष्ट्रीय वित्तीय शिक्षा रणनीति के अंतर्गत वित्तीय समावेशन के आंकड़ों में सुधार जारी है।\n• ऑफ़लाइन डिजिटल वॉलेट कमजोर नेटवर्क वाले ग्रामीण व्यापारियों की मदद करते हैं।',
      source_label: 'RBI Bulletin',
      importance: 'high',
      exam_tags: 'IBPS,SBI,SSC CHSL,RRB NTPC',
      quiz: [
        {
          question_en: 'Which institution publishes the National Strategy for Financial Education in India?',
          question_hi: 'भारत में राष्ट्रीय वित्तीय शिक्षा रणनीति किस संस्था से संबंधित है?',
          option_a_en: 'NITI Aayog',
          option_a_hi: 'नीति आयोग',
          option_b_en: 'Reserve Bank of India (RBI)',
          option_b_hi: 'भारतीय रिज़र्व बैंक (RBI)',
          option_c_en: 'CBI',
          option_c_hi: 'सीबीआई',
          option_d_en: 'UPSC',
          option_d_hi: 'यूपीएससी',
          correct_answer: 'B',
          explanation_en: 'RBI leads India’s financial literacy and payment infrastructure initiatives.',
          explanation_hi: 'RBI भारत की वित्तीय साक्षरता और भुगतान अवसंरचना पहलों का नेतृत्व करता है।',
        },
        {
          question_en: 'Which technology enabled rapid small-merchant onboarding in semi-urban areas?',
          question_hi: 'अर्ध-शहरी क्षेत्रों में छोटे व्यापारियों को डिजिटल भुगतान से किस तकनीक ने जोड़ा?',
          option_a_en: 'Interoperable Merchant QR codes',
          option_a_hi: 'इंटरऑपरेबल मर्चेंट QR कोड',
          option_b_en: 'Paper cheques',
          option_b_hi: 'कागजी चेक',
          option_c_en: 'Demand drafts',
          option_d_en: 'Telegram transfers',
          option_c_hi: 'डिमांड ड्राफ्ट',
          option_d_hi: 'टेलीग्राम ट्रांसफर',
          correct_answer: 'A',
          explanation_en: 'Unified QR codes reduced terminal costs and simplified acceptance.',
          explanation_hi: 'एकीकृत QR कोड ने लागत घटाई और भुगतान स्वीकारना सरल बनाया।',
        },
      ],
    },
    {
      slug: 'isro-small-satellite-earth-observation-mission',
      publish_date: dMinus(1),
      category: 'science',
      title_en: 'ISRO Advances Compact Earth Observation Payloads for Crop & Flood Mapping',
      title_hi: 'ISRO ने फसल व बाढ़ मानचित्रण के लिए कॉम्पैक्ट पृथ्वी अवलोकन पेलोड तैयार किए',
      summary_en: 'Higher revisit rates from small satellites assist state disaster authorities and precision agriculture advisories.',
      summary_hi: 'छोटे उपग्रहों के तेज पुनरावृत्ति अंतराल से राज्य आपदा प्राधिकरणों और सटीक कृषि सलाह को सहायता मिलेगी।',
      body_en: 'India’s space program continues optimizing lightweight Synthetic Aperture Radar (SAR) and multispectral cameras designed for rapid launch schedules.\n\nExam takeaway:\n• SAR payloads capture imagery through cloud cover, making them essential during monsoon flood assessment.\n• Revisit frequency measures how often a satellite observes the same region.',
      body_hi: 'भारत का अंतरिक्ष कार्यक्रम त्वरित प्रक्षेपण के लिए हल्के सिंथेटिक अपर्चर रडार (SAR) और मल्टीस्पेक्ट्रल कैमरों को बेहतर बना रहा है।\n\nपरीक्षा बिंदु:\n• SAR पेलोड बादलों के बीच भी चित्र ले सकते हैं, जिससे मानसून बाढ़ आकलन में मदद मिलती है।\n• पुनरावृत्ति दर दर्शाती है कि कोई उपग्रह एक ही क्षेत्र को कितनी बार देखता है।',
      source_label: 'ISRO Science Digest',
      importance: 'high',
      exam_tags: 'SSC CGL,RRB NTPC,CDS,State PSC',
      quiz: [
        {
          question_en: 'Why is Synthetic Aperture Radar (SAR) vital during monsoon flood mapping?',
          question_hi: 'मानसून बाढ़ मानचित्रण में सिंथेटिक अपर्चर रडार (SAR) क्यों महत्वपूर्ण है?',
          option_a_en: 'It works only on sunny afternoons',
          option_a_hi: 'यह केवल धूप वाले दोपहर में काम करता है',
          option_b_en: 'It can capture imagery through cloud cover and darkness',
          option_b_hi: 'यह बादलों और अंधेरे में भी चित्र ले सकता है',
          option_c_en: 'It measures ocean salinity directly',
          option_c_hi: 'यह सीधे समुद्र की लवणता मापता है',
          option_d_en: 'It generates drinking water',
          option_d_hi: 'यह पेयजल बनाता है',
          correct_answer: 'B',
          explanation_en: 'Radar signals penetrate cloud cover and do not depend on sunlight.',
          explanation_hi: 'रडार तरंगें बादलों को पार कर सकती हैं और सूर्य के प्रकाश पर निर्भर नहीं होतीं।',
        },
        {
          question_en: 'What does "satellite revisit frequency" refer to?',
          question_hi: 'उपग्रह पुनरावृत्ति दर (revisit frequency) का क्या अर्थ है?',
          option_a_en: 'Rocket fuel consumption rate',
          option_a_hi: 'रॉकेट ईंधन खपत दर',
          option_b_en: 'How often a satellite passes over and observes the same area',
          option_b_hi: 'कोई उपग्रह एक ही क्षेत्र के ऊपर से कितनी बार गुजरता है',
          option_c_en: 'Battery charging speed',
          option_c_hi: 'बैटरी चार्जिंग गति',
          option_d_en: 'Ground antenna height',
          option_d_hi: 'ग्राउंड एंटीना ऊंचाई',
          correct_answer: 'B',
          explanation_en: 'Shorter revisit times enable near real-time disaster monitoring.',
          explanation_hi: 'कम पुनरावृत्ति अंतराल से आपदा की वास्तविक समय निगरानी संभव होती है।',
        },
      ],
    },
    {
      slug: 'jharkhand-tribal-heritage-education-fellowship',
      publish_date: dMinus(1),
      category: 'state',
      title_en: 'Jharkhand Announces Multilingual Heritage & Science Reading Corners in Schools',
      title_hi: 'झारखंड में विद्यालयों में बहुभाषी विरासत और विज्ञान पठन कोने की घोषणा',
      summary_en: 'Initiative supports foundational literacy in regional languages alongside Hindi and English across government middle schools.',
      summary_hi: 'यह पहल सरकारी मध्य विद्यालयों में हिंदी व अंग्रेजी के साथ क्षेत्रीय भाषाओं में बुनियादी साक्षरता को बढ़ावा देती है।',
      body_en: 'Aligned with NEP 2020 foundational literacy goals, Jharkhand’s school education department launched bilingual and regional reading corners highlighting local flora, geography, and tribal freedom fighters.\n\nImportant for JSSC, JPSC & CTET:\n• NEP 2020 encourages mother-tongue instruction in foundational stages.\n• Integrates Jharkhand geography and cultural history directly into school libraries.',
      body_hi: 'राष्ट्रीय शिक्षा नीति (NEP) 2020 के बुनियादी साक्षरता लक्ष्यों के अनुरूप, झारखंड शिक्षा विभाग ने स्थानीय वनस्पति, भूगोल और जनजातीय स्वतंत्रता सेनानियों पर आधारित पठन कोने प्रारंभ किए।\n\nJSSC, JPSC और CTET के लिए महत्वपूर्ण:\n• NEP 2020 प्रारंभिक स्तर पर मातृभाषा में शिक्षा को प्रोत्साहित करती है।\n• इसमें झारखंड के भूगोल और सांस्कृतिक इतिहास को पुस्तकालयों से जोड़ा गया है।',
      source_label: 'State Education Digest',
      importance: 'high',
      exam_tags: 'JSSC CGL,JPSC,JTET,CTET',
      quiz: [
        {
          question_en: 'Which policy recommends mother-tongue instruction during foundational school years?',
          question_hi: 'कौन-सी नीति प्रारंभिक विद्यालयी वर्षों में मातृभाषा में शिक्षा की अनुशंसा करती है?',
          option_a_en: 'NEP 1968',
          option_a_hi: 'NEP 1968',
          option_b_en: 'NEP 2020',
          option_b_hi: 'NEP 2020',
          option_c_en: 'IT Act 2000',
          option_c_hi: 'IT अधिनियम 2000',
          option_d_en: 'Banking Act 1949',
          option_d_hi: 'बैंकिंग अधिनियम 1949',
          correct_answer: 'B',
          explanation_en: 'NEP 2020 emphasizes home/regional language for strong foundational literacy.',
          explanation_hi: 'NEP 2020 मजबूत बुनियादी साक्षरता के लिए मातृभाषा/क्षेत्रीय भाषा पर बल देती है।',
        },
        {
          question_en: 'The reading corners primarily benefit which school level mentioned in the brief?',
          question_hi: 'ये पठन कोने मुख्य रूप से किस विद्यालय स्तर को लाभान्वित करेंगे?',
          option_a_en: 'Doctoral institutes',
          option_a_hi: 'डॉक्टरेट संस्थान',
          option_b_en: 'Government middle schools',
          option_b_hi: 'सरकारी मध्य विद्यालय',
          option_c_en: 'Private aviation academies',
          option_c_hi: 'निजी विमानन अकादमी',
          option_d_en: 'Evening law colleges',
          option_d_hi: 'सांयकालीन विधि महाविद्यालय',
          correct_answer: 'B',
          explanation_en: 'The rollout targets government middle schools across districts.',
          explanation_hi: 'यह पहल जिलों के सरकारी मध्य विद्यालयों पर केंद्रित है।',
        },
      ],
    },
    {
      slug: 'national-rail-green-freight-corridor-efficiency',
      publish_date: dMinus(2),
      category: 'infrastructure',
      title_en: 'Indian Railways Accelerates Electrification & Green Freight Scheduling',
      title_hi: 'भारतीय रेलवे ने विद्युतीकरण और हरित मालगाड़ी समय-सारणी को गति दी',
      summary_en: 'Dedicated freight corridors cut average transit time and lower diesel consumption on major coal and grain routes.',
      summary_hi: 'डेडिकेटेड फ्रेट कॉरिडोर से औसत परिवहन समय घटा है और प्रमुख मार्गों पर डीजल की खपत कम हुई है।',
      body_en: 'Modern regenerative braking locomotives and automated signalling along electrified sections improved freight punctuality while trimming carbon intensity per tonne-kilometre.\n\nExam takeaway:\n• Regenerative braking feeds kinetic energy back into overhead traction lines during deceleration.\n• Dedicated Freight Corridors (DFCs) separate heavy cargo trains from high-speed passenger tracks.',
      body_hi: 'विद्युतीकृत खंडों पर आधुनिक रीजेनरेटिव ब्रेकिंग लोकोमोटिव और स्वचालित सिग्नलिंग ने मालगाड़ी की समयबद्धता में सुधार किया है और प्रति टन-किमी कार्बन तीव्रता घटाई है।\n\nपरीक्षा बिंदु:\n• रीजेनरेटिव ब्रेकिंग गति कम करते समय गतिज ऊर्जा को वापस ओवरहेड लाइन में भेजती है।\n• डेडिकेटेड फ्रेट कॉरिडोर (DFC) मालगाड़ियों और यात्री ट्रेनों के ट्रैक को अलग करते हैं।',
      source_label: 'Railway Ministry Brief',
      importance: 'medium',
      exam_tags: 'RRB NTPC,RRB Group D,RRB ALP',
      quiz: [
        {
          question_en: 'What is the key benefit of regenerative braking in electric locomotives?',
          question_hi: 'इलेक्ट्रिक लोकोमोटिव में रीजेनरेटिव ब्रेकिंग का मुख्य लाभ क्या है?',
          option_a_en: 'Converts kinetic energy back into electrical power',
          option_a_hi: 'गतिज ऊर्जा को वापस विद्युत ऊर्जा में बदलता है',
          option_b_en: 'Increases diesel exhaust',
          option_b_hi: 'डीजल धुएं को बढ़ाता है',
          option_c_en: 'Reduces track gauge width',
          option_c_hi: 'ट्रैक गेज की चौड़ाई कम करता है',
          option_d_en: 'Stops signalling communication',
          option_d_hi: 'सिग्नल संचार बंद करता है',
          correct_answer: 'A',
          explanation_en: 'Regenerative braking recovers energy during deceleration and feeds it back to the grid.',
          explanation_hi: 'रीजेनरेटिव ब्रेकिंग ब्रेक लगाने के दौरान ऊर्जा पुनर्प्राप्त कर ग्रिड को लौटाती है।',
        },
        {
          question_en: 'What does DFC stand for in Indian Railways infrastructure?',
          question_hi: 'भारतीय रेलवे में DFC का पूर्ण रूप क्या है?',
          option_a_en: 'Digital Fuel Cell',
          option_a_hi: 'डिजिटल फ्यूल सेल',
          option_b_en: 'Dedicated Freight Corridor',
          option_b_hi: 'डेडिकेटेड फ्रेट कॉरिडोर',
          option_c_en: 'Direct Fare Calculator',
          option_c_hi: 'डायरेक्ट फेयर कैलकुलेटर',
          option_d_en: 'District Forest Committee',
          option_d_hi: 'डिस्ट्रिक्ट फॉरेस्ट कमेटी',
          correct_answer: 'B',
          explanation_en: 'DFCs provide dedicated high-capacity rail corridors solely for freight movement.',
          explanation_hi: 'DFC विशेष रूप से माल ढुलाई के लिए उच्च क्षमता वाले रेल गलियारे हैं।',
        },
      ],
    },
    {
      slug: 'national-sports-awards-khelo-youth-centers-2026',
      publish_date: dMinus(2),
      category: 'sports',
      title_en: 'Khelo India Expands District Coaching Centers Ahead of Asian Multi-Sport Cycle',
      title_hi: 'एशियाई खेल चक्र से पहले खेलो इंडिया जिला प्रशिक्षण केंद्रों का विस्तार',
      summary_en: 'Additional athletics, archery, and boxing residential slots open for young athletes from eastern and northeastern states.',
      summary_hi: 'पूर्वी और पूर्वोत्तर राज्यों के युवा खिलाड़ियों के लिए एथलेटिक्स, तीरंदाजी और बॉक्सिंग के नए आवासीय प्रशिक्षण स्लॉट खुले।',
      body_en: 'The Ministry of Youth Affairs and Sports announced an expansion of Khelo India State Centres of Excellence and district talent-scouting camps.\n\nExam takeaway:\n• Focus on archery, athletics, weightlifting, and boxing talent pipelines.\n• Scholarships support nutrition, equipment, and national camp exposure.\n• Jharkhand has a strong legacy of producing national and Olympic-level archers and hockey players.',
      body_hi: 'युवा मामले और खेल मंत्रालय ने खेलो इंडिया राज्य उत्कृष्टता केंद्रों और जिला प्रतिभा-खोज शिविरों के विस्तार की घोषणा की।\n\nपरीक्षा बिंदु:\n• तीरंदाजी, एथलेटिक्स, भारोत्तोलन और बॉक्सिंग प्रतिभा विकास पर विशेष ध्यान।\n• छात्रवृत्ति के अंतर्गत पोषण, खेल उपकरण और राष्ट्रीय शिविर प्रशिक्षण शामिल है।\n• झारखंड राष्ट्रीय व ओलंपिक स्तर के तीरंदाजों और हॉकी खिलाड़ियों के लिए प्रसिद्ध रहा है।',
      source_label: 'MYAS Release',
      importance: 'high',
      exam_tags: 'SSC GD,SSC MTS,RRB Group D,JSSC',
      quiz: [
        {
          question_en: 'Which ministry administers the Khelo India programme?',
          question_hi: 'खेलो इंडिया कार्यक्रम का संचालन कौन-सा मंत्रालय करता है?',
          option_a_en: 'Ministry of Youth Affairs and Sports',
          option_a_hi: 'युवा मामले और खेल मंत्रालय',
          option_b_en: 'Ministry of Culture',
          option_b_hi: 'संस्कृति मंत्रालय',
          option_c_en: 'Ministry of Education',
          option_c_hi: 'शिक्षा मंत्रालय',
          option_d_en: 'Ministry of Home Affairs',
          option_d_hi: 'गृह मंत्रालय',
          correct_answer: 'A',
          explanation_en: 'Khelo India is flagship grassroots sports development scheme under MYAS.',
          explanation_hi: 'खेलो इंडिया युवा मामले और खेल मंत्रालय (MYAS) की प्रमुख जमीनी खेल विकास योजना है।',
        },
        {
          question_en: 'What is the main objective of Khelo India State Centres of Excellence?',
          question_hi: 'खेलो इंडिया राज्य उत्कृष्टता केंद्रों का मुख्य उद्देश्य क्या है?',
          option_a_en: 'Building commercial shopping malls',
          option_a_hi: 'व्यावसायिक शॉपिंग मॉल बनाना',
          option_b_en: 'Strengthening structured sports coaching and talent pipelines',
          option_b_hi: 'व्यवस्थित खेल प्रशिक्षण और प्रतिभा विकास को मजबूत करना',
          option_c_en: 'Conducting railway ticket audits',
          option_c_hi: 'रेलवे टिकट ऑडिट करना',
          option_d_en: 'Issuing banking licences',
          option_d_hi: 'बैंकिंग लाइसेंस जारी करना',
          correct_answer: 'B',
          explanation_en: 'These centres upgrade coaching, sports science, and residential facilities for priority disciplines.',
          explanation_hi: 'ये केंद्र प्राथमिकता वाले खेलों के लिए कोचिंग, खेल विज्ञान और आवासीय सुविधाओं को उन्नत करते हैं।',
        },
      ],
    },
  ];

  const ins = db.prepare(
    `INSERT OR IGNORE INTO current_affairs
     (slug, publish_date, category, title_en, title_hi, summary_en, summary_hi, body_en, body_hi, source_label, importance, exam_tags, status, quiz_questions_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?)`
  );

  for (const a of articles) {
    ins.run(
      a.slug,
      a.publish_date,
      a.category,
      a.title_en,
      a.title_hi,
      a.summary_en,
      a.summary_hi,
      a.body_en,
      a.body_hi,
      a.source_label,
      a.importance,
      a.exam_tags,
      JSON.stringify(a.quiz)
    );
  }

  db.prepare(
    "INSERT OR REPLACE INTO settings (setting_key, setting_group, setting_value) VALUES ('phase5_ca_seeded_v2', 'system', '1')"
  ).run();
}
