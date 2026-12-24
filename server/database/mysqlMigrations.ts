import type { AsyncDatabase } from './types.ts';

export const MYSQL_SCHEMA_MIGRATION_ID = '0001_phase1_to_phase7_schema';
export const EXPECTED_MYSQL_TABLES = [
  "rate_limit_buckets",
  "users",
  "roles",
  "permissions",
  "role_permissions",
  "user_roles",
  "user_sessions",
  "student_profiles",
  "instructors",
  "email_verifications",
  "password_resets",
  "login_attempts",
  "exam_categories",
  "exams",
  "subjects",
  "topics",
  "pages",
  "homepage_sections",
  "settings",
  "faqs",
  "testimonials",
  "catalog_previews",
  "notifications",
  "support_tickets",
  "contact_messages",
  "audit_logs",
  "scoring_rule_versions",
  "questions",
  "question_versions",
  "question_import_batches",
  "question_import_errors",
  "test_series",
  "tests",
  "test_sections",
  "test_questions",
  "test_attempts",
  "test_attempt_answers",
  "test_results",
  "leaderboard_entries",
  "course_categories",
  "courses",
  "course_translations",
  "course_subject_links",
  "course_subjects",
  "course_modules",
  "course_chapters",
  "lessons",
  "lesson_translations",
  "lesson_videos",
  "material_categories",
  "study_materials",
  "lesson_attachments",
  "material_download_logs",
  "instructor_course_assignments",
  "course_enrollments",
  "lesson_progress",
  "course_progress",
  "assignments",
  "assignment_attachments",
  "assignment_submissions",
  "assignment_feedback",
  "live_classes",
  "certificate_templates",
  "certificates",
  "course_reviews",
  "course_announcements",
  "student_bookmarks",
  "course_questions",
  "carts",
  "cart_items",
  "paid_material_catalog",
  "material_bundles",
  "material_bundle_items",
  "course_bundles",
  "course_bundle_courses",
  "course_bundle_test_series",
  "orders",
  "order_items",
  "payments",
  "payment_events",
  "payment_webhook_events",
  "subscription_plans",
  "subscriptions",
  "subscription_entitlements",
  "user_product_entitlements",
  "coupons",
  "coupon_redemptions",
  "referrals",
  "referral_rewards",
  "wallets",
  "wallet_transactions",
  "invoices",
  "refund_requests",
  "refunds",
  "gateway_reconciliation_logs",
  "instructor_earnings",
  "instructor_payout_items",
  "current_affairs",
  "current_affairs_quiz_attempts",
  "student_study_goals",
  "student_study_activity",
  "student_question_bookmarks",
  "student_error_notebook_state",
  "live_class_reminders",
  "uploaded_media",
  "community_doubts",
  "community_doubt_answers",
  "community_doubt_votes",
  "flashcard_decks",
  "flashcards",
  "flashcard_progress",
  "email_logs",
  "live_battles",
  "live_battle_registrations",
  "instructor_payout_profiles",
  "instructor_payouts"
] as const;
export const EXPECTED_MYSQL_INDEXES = [
  {
    "name": "idx_rate_limit_reset",
    "table": "rate_limit_buckets"
  },
  {
    "name": "idx_exams_category",
    "table": "exams"
  },
  {
    "name": "idx_subjects_exam",
    "table": "subjects"
  },
  {
    "name": "idx_topics_subject",
    "table": "topics"
  },
  {
    "name": "idx_audit_created",
    "table": "audit_logs"
  },
  {
    "name": "idx_sessions_user",
    "table": "user_sessions"
  },
  {
    "name": "idx_questions_exam_subj_status",
    "table": "questions"
  },
  {
    "name": "idx_questions_hash",
    "table": "questions"
  },
  {
    "name": "idx_attempts_user_test",
    "table": "test_attempts"
  },
  {
    "name": "idx_results_user",
    "table": "test_results"
  },
  {
    "name": "idx_leaderboard_test_rank",
    "table": "leaderboard_entries"
  },
  {
    "name": "idx_courses_status_featured",
    "table": "courses"
  },
  {
    "name": "idx_courses_category",
    "table": "courses"
  },
  {
    "name": "idx_course_subjects_order",
    "table": "course_subjects"
  },
  {
    "name": "idx_course_modules_order",
    "table": "course_modules"
  },
  {
    "name": "idx_course_chapters_order",
    "table": "course_chapters"
  },
  {
    "name": "idx_lessons_chapter_order",
    "table": "lessons"
  },
  {
    "name": "idx_lessons_course",
    "table": "lessons"
  },
  {
    "name": "idx_enrollments_user_status",
    "table": "course_enrollments"
  },
  {
    "name": "idx_enrollments_course_status",
    "table": "course_enrollments"
  },
  {
    "name": "idx_lesson_progress_user_course",
    "table": "lesson_progress"
  },
  {
    "name": "idx_course_progress_user",
    "table": "course_progress"
  },
  {
    "name": "idx_materials_course",
    "table": "study_materials"
  },
  {
    "name": "idx_material_logs_mat",
    "table": "material_download_logs"
  },
  {
    "name": "idx_assignments_course",
    "table": "assignments"
  },
  {
    "name": "idx_submissions_assign_user",
    "table": "assignment_submissions"
  },
  {
    "name": "idx_live_classes_course_date",
    "table": "live_classes"
  },
  {
    "name": "idx_certificates_number",
    "table": "certificates"
  },
  {
    "name": "idx_orders_user_status",
    "table": "orders"
  },
  {
    "name": "idx_orders_gateway_order",
    "table": "orders"
  },
  {
    "name": "idx_order_items_order",
    "table": "order_items"
  },
  {
    "name": "idx_payments_order",
    "table": "payments"
  },
  {
    "name": "idx_subscriptions_user_status",
    "table": "subscriptions"
  },
  {
    "name": "idx_upe_user_type",
    "table": "user_product_entitlements"
  },
  {
    "name": "idx_wallet_txns_user",
    "table": "wallet_transactions"
  },
  {
    "name": "idx_instructor_earnings_user_status",
    "table": "instructor_earnings"
  },
  {
    "name": "idx_instructor_payout_items_payout",
    "table": "instructor_payout_items"
  },
  {
    "name": "idx_current_affairs_date",
    "table": "current_affairs"
  },
  {
    "name": "idx_current_affairs_cat",
    "table": "current_affairs"
  },
  {
    "name": "idx_ca_attempts_user",
    "table": "current_affairs_quiz_attempts"
  },
  {
    "name": "idx_doubts_status_created",
    "table": "community_doubts"
  },
  {
    "name": "idx_doubts_subject",
    "table": "community_doubts"
  },
  {
    "name": "idx_doubt_answers_doubt",
    "table": "community_doubt_answers"
  },
  {
    "name": "idx_flashcards_deck",
    "table": "flashcards"
  },
  {
    "name": "idx_fc_progress_due",
    "table": "flashcard_progress"
  },
  {
    "name": "idx_email_logs_created",
    "table": "email_logs"
  },
  {
    "name": "idx_live_battles_window",
    "table": "live_battles"
  },
  {
    "name": "idx_instructor_payouts_user",
    "table": "instructor_payouts"
  },
  {
    "name": "idx_login_attempts_lookup",
    "table": "login_attempts"
  },
  {
    "name": "idx_notifications_user_read",
    "table": "notifications"
  },
  {
    "name": "idx_test_attempts_user_test_status",
    "table": "test_attempts"
  },
  {
    "name": "idx_test_results_test_score",
    "table": "test_results"
  },
  {
    "name": "idx_test_results_user_created",
    "table": "test_results"
  },
  {
    "name": "idx_orders_status_created",
    "table": "orders"
  },
  {
    "name": "idx_order_items_product",
    "table": "order_items"
  },
  {
    "name": "idx_entitlements_lookup",
    "table": "user_product_entitlements"
  },
  {
    "name": "idx_course_enrollments_course_status",
    "table": "course_enrollments"
  },
  {
    "name": "idx_community_doubts_status_created",
    "table": "community_doubts"
  },
  {
    "name": "idx_live_battle_reg_user",
    "table": "live_battle_registrations"
  },
  {
    "name": "idx_flashcard_progress_user",
    "table": "flashcard_progress"
  },
  {
    "name": "idx_test_results_user_test_created",
    "table": "test_results"
  },
  {
    "name": "idx_test_results_test_score_time",
    "table": "test_results"
  },
  {
    "name": "idx_live_battle_registrations_battle",
    "table": "live_battle_registrations"
  },
  {
    "name": "idx_study_activity_date_user",
    "table": "student_study_activity"
  },
  {
    "name": "idx_doubt_answers_author",
    "table": "community_doubt_answers"
  },
  {
    "name": "idx_user_roles_role_user",
    "table": "user_roles"
  },
  {
    "name": "idx_test_questions_test_order",
    "table": "test_questions"
  }
] as const;

const tableStatements = [
  "CREATE TABLE IF NOT EXISTS `rate_limit_buckets` (\n      bucket_key VARCHAR(191) PRIMARY KEY,\n      count BIGINT NOT NULL DEFAULT 1,\n      reset_at BIGINT NOT NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `users` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      name LONGTEXT NOT NULL,\n      email VARCHAR(191) NOT NULL UNIQUE,\n      phone LONGTEXT DEFAULT (''),\n      password_hash LONGTEXT NOT NULL,\n      preferred_locale LONGTEXT NOT NULL DEFAULT ('en'),\n      status LONGTEXT NOT NULL DEFAULT ('active'),\n      email_verified_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `roles` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      description LONGTEXT DEFAULT (''),\n      is_system BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `permissions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      module LONGTEXT NOT NULL,\n      label_en LONGTEXT NOT NULL,\n      label_hi LONGTEXT NOT NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `role_permissions` (\n      role_id BIGINT NOT NULL,\n      permission_id BIGINT NOT NULL,\n      PRIMARY KEY (role_id, permission_id),\n      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,\n      FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `user_roles` (\n      user_id BIGINT NOT NULL,\n      role_id BIGINT NOT NULL,\n      PRIMARY KEY (user_id, role_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `user_sessions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      token_hash VARCHAR(191) NOT NULL UNIQUE,\n      ip_address LONGTEXT DEFAULT (''),\n      user_agent LONGTEXT DEFAULT (''),\n      expires_at LONGTEXT NOT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `student_profiles` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL UNIQUE,\n      target_exam_id BIGINT DEFAULT NULL,\n      city LONGTEXT DEFAULT (''),\n      state LONGTEXT DEFAULT (''),\n      qualification LONGTEXT DEFAULT (''),\n      bio LONGTEXT DEFAULT (''),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `instructors` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      specialization_en LONGTEXT NOT NULL,\n      specialization_hi LONGTEXT NOT NULL,\n      experience_years BIGINT NOT NULL DEFAULT 5,\n      qualification LONGTEXT NOT NULL DEFAULT (''),\n      bio_en LONGTEXT NOT NULL DEFAULT (''),\n      bio_hi LONGTEXT NOT NULL DEFAULT (''),\n      avatar_url LONGTEXT NOT NULL DEFAULT (''),\n      is_featured BIGINT NOT NULL DEFAULT 1,\n      sort_order BIGINT NOT NULL DEFAULT 0\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `email_verifications` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      token_hash VARCHAR(191) NOT NULL UNIQUE,\n      expires_at LONGTEXT NOT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `password_resets` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      token_hash VARCHAR(191) NOT NULL UNIQUE,\n      expires_at LONGTEXT NOT NULL,\n      used_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `login_attempts` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      email LONGTEXT NOT NULL,\n      ip_address LONGTEXT DEFAULT (''),\n      succeeded BIGINT NOT NULL DEFAULT 0,\n      attempted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `exam_categories` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `exams` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      category_id BIGINT NOT NULL,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      short_code LONGTEXT DEFAULT (''),\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      conducting_body LONGTEXT DEFAULT (''),\n      exam_level LONGTEXT DEFAULT ('National'),\n      upcoming_date LONGTEXT DEFAULT NULL,\n      is_popular BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      thumbnail_url LONGTEXT DEFAULT (''),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (category_id) REFERENCES exam_categories(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `subjects` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      exam_id BIGINT NOT NULL,\n      slug LONGTEXT NOT NULL,\n      subject_code LONGTEXT DEFAULT (''),\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      icon_name LONGTEXT DEFAULT ('BookOpen'),\n      image_url LONGTEXT DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(exam_id, slug),\n      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `topics` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      subject_id BIGINT NOT NULL,\n      slug LONGTEXT NOT NULL,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      weightage_note LONGTEXT DEFAULT (''),\n      difficulty LONGTEXT NOT NULL DEFAULT ('Medium'),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(subject_id, slug),\n      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `pages` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      page_type LONGTEXT NOT NULL DEFAULT ('cms'),\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      excerpt_en LONGTEXT DEFAULT (''),\n      excerpt_hi LONGTEXT DEFAULT (''),\n      body_en LONGTEXT NOT NULL,\n      body_hi LONGTEXT NOT NULL,\n      meta_title_en LONGTEXT DEFAULT (''),\n      meta_title_hi LONGTEXT DEFAULT (''),\n      meta_description_en LONGTEXT DEFAULT (''),\n      meta_description_hi LONGTEXT DEFAULT (''),\n      is_published BIGINT NOT NULL DEFAULT 1,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `homepage_sections` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      section_key VARCHAR(191) NOT NULL UNIQUE,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      subtitle_en LONGTEXT DEFAULT (''),\n      subtitle_hi LONGTEXT DEFAULT (''),\n      cta_label_en LONGTEXT DEFAULT (''),\n      cta_label_hi LONGTEXT DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `settings` (\n      setting_key VARCHAR(191) PRIMARY KEY,\n      setting_group LONGTEXT NOT NULL DEFAULT ('general'),\n      setting_value LONGTEXT NOT NULL DEFAULT (''),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `faqs` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      question_en LONGTEXT NOT NULL,\n      question_hi LONGTEXT NOT NULL,\n      answer_en LONGTEXT NOT NULL,\n      answer_hi LONGTEXT NOT NULL,\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `testimonials` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      student_name LONGTEXT NOT NULL,\n      exam_cleared LONGTEXT NOT NULL,\n      rank_or_result LONGTEXT NOT NULL,\n      exam_score LONGTEXT DEFAULT (''),\n      state_ranking LONGTEXT DEFAULT (''),\n      location LONGTEXT NOT NULL,\n      photo_url LONGTEXT DEFAULT (''),\n      course_slug LONGTEXT DEFAULT (''),\n      course_title_en LONGTEXT DEFAULT (''),\n      course_title_hi LONGTEXT DEFAULT (''),\n      course_image_url LONGTEXT DEFAULT (''),\n      batch_year LONGTEXT DEFAULT ('2026'),\n      quote_en LONGTEXT NOT NULL,\n      quote_hi LONGTEXT NOT NULL,\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `catalog_previews` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      item_type LONGTEXT NOT NULL,\n      exam_slug LONGTEXT DEFAULT (''),\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      meta_en LONGTEXT NOT NULL,\n      meta_hi LONGTEXT NOT NULL,\n      access_type LONGTEXT NOT NULL DEFAULT ('Free'),\n      phase_tag LONGTEXT NOT NULL DEFAULT ('Phase 2'),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `notifications` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      body_en LONGTEXT NOT NULL,\n      body_hi LONGTEXT NOT NULL,\n      is_read BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `support_tickets` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      subject LONGTEXT NOT NULL,\n      category LONGTEXT NOT NULL DEFAULT ('General'),\n      message LONGTEXT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('Open'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `contact_messages` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      name LONGTEXT NOT NULL,\n      email LONGTEXT NOT NULL,\n      phone LONGTEXT DEFAULT (''),\n      exam_interest LONGTEXT DEFAULT (''),\n      message LONGTEXT NOT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `audit_logs` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      actor_user_id BIGINT DEFAULT NULL,\n      actor_email LONGTEXT DEFAULT ('system'),\n      action LONGTEXT NOT NULL,\n      entity_type LONGTEXT NOT NULL,\n      entity_id LONGTEXT DEFAULT (''),\n      details LONGTEXT DEFAULT (''),\n      ip_address LONGTEXT DEFAULT (''),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `scoring_rule_versions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      name LONGTEXT NOT NULL,\n      positive_default DOUBLE NOT NULL DEFAULT 2.0,\n      negative_default DOUBLE NOT NULL DEFAULT 0.5,\n      partial_marking BIGINT NOT NULL DEFAULT 0,\n      version_number BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `questions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      category_id BIGINT NOT NULL,\n      exam_id BIGINT NOT NULL,\n      subject_id BIGINT NOT NULL,\n      topic_id BIGINT DEFAULT NULL,\n      chapter_name LONGTEXT DEFAULT (''),\n      question_type LONGTEXT NOT NULL DEFAULT ('single_mcq'),\n      question_en LONGTEXT NOT NULL,\n      question_hi LONGTEXT NOT NULL,\n      passage_en LONGTEXT DEFAULT (''),\n      passage_hi LONGTEXT DEFAULT (''),\n      question_image_url LONGTEXT DEFAULT (''),\n      solution_image_url LONGTEXT DEFAULT (''),\n      option_a_en LONGTEXT DEFAULT (''),\n      option_a_hi LONGTEXT DEFAULT (''),\n      option_b_en LONGTEXT DEFAULT (''),\n      option_b_hi LONGTEXT DEFAULT (''),\n      option_c_en LONGTEXT DEFAULT (''),\n      option_c_hi LONGTEXT DEFAULT (''),\n      option_d_en LONGTEXT DEFAULT (''),\n      option_d_hi LONGTEXT DEFAULT (''),\n      correct_answer LONGTEXT NOT NULL,\n      explanation_en LONGTEXT DEFAULT (''),\n      explanation_hi LONGTEXT DEFAULT (''),\n      difficulty LONGTEXT NOT NULL DEFAULT ('Medium'),\n      marks DOUBLE NOT NULL DEFAULT 2.0,\n      negative_marks DOUBLE NOT NULL DEFAULT 0.5,\n      language LONGTEXT NOT NULL DEFAULT ('bilingual'),\n      tags LONGTEXT DEFAULT (''),\n      status LONGTEXT NOT NULL DEFAULT ('approved'),\n      version_number BIGINT NOT NULL DEFAULT 1,\n      content_hash LONGTEXT NOT NULL,\n      created_by BIGINT DEFAULT NULL,\n      approved_by BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (category_id) REFERENCES exam_categories(id) ON DELETE CASCADE,\n      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,\n      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,\n      FOREIGN KEY (topic_id) REFERENCES topics(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `question_versions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      question_id BIGINT NOT NULL,\n      version_number BIGINT NOT NULL,\n      snapshot_json LONGTEXT NOT NULL,\n      changed_by_email LONGTEXT DEFAULT ('system'),\n      change_note LONGTEXT DEFAULT (''),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `question_import_batches` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      actor_user_id BIGINT DEFAULT NULL,\n      actor_email LONGTEXT DEFAULT ('system'),\n      file_name LONGTEXT NOT NULL,\n      total_rows BIGINT NOT NULL DEFAULT 0,\n      imported_rows BIGINT NOT NULL DEFAULT 0,\n      failed_rows BIGINT NOT NULL DEFAULT 0,\n      duplicate_rows BIGINT NOT NULL DEFAULT 0,\n      status LONGTEXT NOT NULL DEFAULT ('completed'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `question_import_errors` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      batch_id BIGINT NOT NULL,\n      row_number BIGINT NOT NULL,\n      field_name LONGTEXT NOT NULL,\n      error_message LONGTEXT NOT NULL,\n      FOREIGN KEY (batch_id) REFERENCES question_import_batches(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `test_series` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      category_id BIGINT NOT NULL,\n      exam_id BIGINT NOT NULL,\n      subject_id BIGINT DEFAULT NULL,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      series_code LONGTEXT DEFAULT (''),\n      series_type LONGTEXT NOT NULL DEFAULT ('full_mock'),\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      thumbnail_url LONGTEXT DEFAULT (''),\n      instructor_name LONGTEXT DEFAULT (''),\n      difficulty LONGTEXT NOT NULL DEFAULT ('Medium'),\n      passing_percentage DOUBLE NOT NULL DEFAULT 35,\n      validity_days BIGINT NOT NULL DEFAULT 365,\n      language LONGTEXT NOT NULL DEFAULT ('Bilingual (EN/HI)'),\n      is_paid BIGINT NOT NULL DEFAULT 0,\n      price_inr BIGINT NOT NULL DEFAULT 0,\n      discount_price_inr BIGINT NOT NULL DEFAULT 0,\n      start_date LONGTEXT DEFAULT NULL,\n      end_date LONGTEXT DEFAULT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('published'),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at LONGTEXT DEFAULT (''),\n      FOREIGN KEY (category_id) REFERENCES exam_categories(id) ON DELETE CASCADE,\n      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `tests` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      test_series_id BIGINT DEFAULT NULL,\n      exam_id BIGINT NOT NULL,\n      scoring_rule_version_id BIGINT NOT NULL DEFAULT 1,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      test_type LONGTEXT NOT NULL DEFAULT ('full_mock'),\n      instructions_en LONGTEXT DEFAULT (''),\n      instructions_hi LONGTEXT DEFAULT (''),\n      duration_seconds BIGINT NOT NULL DEFAULT 1800,\n      total_marks DOUBLE NOT NULL DEFAULT 20.0,\n      passing_marks DOUBLE NOT NULL DEFAULT 8.0,\n      negative_marking BIGINT NOT NULL DEFAULT 1,\n      randomize_questions BIGINT NOT NULL DEFAULT 0,\n      randomize_options BIGINT NOT NULL DEFAULT 0,\n      attempt_limit BIGINT NOT NULL DEFAULT 5,\n      is_free BIGINT NOT NULL DEFAULT 1,\n      is_published BIGINT NOT NULL DEFAULT 1,\n      leaderboard_public BIGINT NOT NULL DEFAULT 1,\n      leaderboard_finalized BIGINT NOT NULL DEFAULT 0,\n      starts_at LONGTEXT DEFAULT NULL,\n      ends_at LONGTEXT DEFAULT NULL,\n      result_release_at LONGTEXT DEFAULT NULL,\n      answer_key_release_at LONGTEXT DEFAULT NULL,\n      show_explanations BIGINT NOT NULL DEFAULT 1,\n      language_mode LONGTEXT NOT NULL DEFAULT ('bilingual'),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (test_series_id) REFERENCES test_series(id) ON DELETE SET NULL,\n      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,\n      FOREIGN KEY (scoring_rule_version_id) REFERENCES scoring_rule_versions(id)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `test_sections` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      test_id BIGINT NOT NULL,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      section_duration_seconds BIGINT DEFAULT NULL,\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `test_questions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      test_id BIGINT NOT NULL,\n      section_id BIGINT DEFAULT NULL,\n      question_id BIGINT NOT NULL,\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      UNIQUE(test_id, question_id),\n      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,\n      FOREIGN KEY (section_id) REFERENCES test_sections(id) ON DELETE SET NULL,\n      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `test_attempts` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      test_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      scoring_rule_version_id BIGINT NOT NULL DEFAULT 1,\n      attempt_number BIGINT NOT NULL DEFAULT 1,\n      started_at LONGTEXT NOT NULL,\n      server_deadline_at LONGTEXT NOT NULL,\n      submitted_at LONGTEXT DEFAULT NULL,\n      time_taken_seconds BIGINT NOT NULL DEFAULT 0,\n      status LONGTEXT NOT NULL DEFAULT ('in_progress'),\n      question_order_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      idempotency_key VARCHAR(191) NOT NULL UNIQUE,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `test_attempt_answers` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      attempt_id BIGINT NOT NULL,\n      question_id BIGINT NOT NULL,\n      selected_answer LONGTEXT DEFAULT NULL,\n      palette_status LONGTEXT NOT NULL DEFAULT ('not_answered'),\n      time_spent_seconds BIGINT NOT NULL DEFAULT 0,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(attempt_id, question_id),\n      FOREIGN KEY (attempt_id) REFERENCES test_attempts(id) ON DELETE CASCADE,\n      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `test_results` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      attempt_id BIGINT NOT NULL UNIQUE,\n      test_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      scoring_rule_version_id BIGINT NOT NULL DEFAULT 1,\n      total_questions BIGINT NOT NULL,\n      attempted_questions BIGINT NOT NULL,\n      correct_answers BIGINT NOT NULL,\n      incorrect_answers BIGINT NOT NULL,\n      unattempted_questions BIGINT NOT NULL,\n      positive_marks DOUBLE NOT NULL,\n      negative_marks DOUBLE NOT NULL,\n      final_score DOUBLE NOT NULL,\n      max_marks DOUBLE NOT NULL,\n      accuracy DOUBLE NOT NULL,\n      time_taken_seconds BIGINT NOT NULL,\n      passed BIGINT NOT NULL DEFAULT 0,\n      subject_breakdown_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      section_breakdown_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      strong_subjects_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      weak_subjects_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      question_results_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (attempt_id) REFERENCES test_attempts(id) ON DELETE CASCADE,\n      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `leaderboard_entries` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      test_id BIGINT NOT NULL,\n      attempt_id BIGINT NOT NULL UNIQUE,\n      user_id BIGINT NOT NULL,\n      final_score DOUBLE NOT NULL,\n      accuracy DOUBLE NOT NULL,\n      time_taken_seconds BIGINT NOT NULL,\n      rank_position BIGINT NOT NULL,\n      percentile DOUBLE NOT NULL,\n      is_final BIGINT NOT NULL DEFAULT 0,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,\n      FOREIGN KEY (attempt_id) REFERENCES test_attempts(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_categories` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      exam_category_id BIGINT DEFAULT NULL,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (exam_category_id) REFERENCES exam_categories(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `courses` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      category_id BIGINT NOT NULL,\n      exam_id BIGINT DEFAULT NULL,\n      instructor_profile_id BIGINT DEFAULT NULL,\n      instructor_user_id BIGINT DEFAULT NULL,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      course_code LONGTEXT NOT NULL DEFAULT ('TDLMS'),\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      short_description_en LONGTEXT DEFAULT (''),\n      short_description_hi LONGTEXT DEFAULT (''),\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      thumbnail_url LONGTEXT DEFAULT (''),\n      banner_url LONGTEXT DEFAULT (''),\n      course_type LONGTEXT NOT NULL DEFAULT ('free'),\n      course_format LONGTEXT NOT NULL DEFAULT ('recorded'),\n      price_inr DOUBLE NOT NULL DEFAULT 0,\n      discount_price_inr DOUBLE NOT NULL DEFAULT 0,\n      duration_label LONGTEXT DEFAULT ('12 Weeks'),\n      validity_days BIGINT DEFAULT NULL,\n      enrollment_capacity BIGINT DEFAULT NULL,\n      scheduled_publish_at LONGTEXT DEFAULT NULL,\n      language LONGTEXT NOT NULL DEFAULT ('bilingual'),\n      level LONGTEXT NOT NULL DEFAULT ('Beginner'),\n      what_you_learn_json LONGTEXT DEFAULT ('[]'),\n      prerequisites_json LONGTEXT DEFAULT ('[]'),\n      features_json LONGTEXT DEFAULT ('[]'),\n      starts_at LONGTEXT DEFAULT NULL,\n      ends_at LONGTEXT DEFAULT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('published'),\n      is_featured BIGINT NOT NULL DEFAULT 0,\n      certificate_enabled BIGINT NOT NULL DEFAULT 1,\n      min_completion_percent BIGINT NOT NULL DEFAULT 100,\n      seo_title LONGTEXT DEFAULT (''),\n      seo_description LONGTEXT DEFAULT (''),\n      seo_keywords LONGTEXT DEFAULT (''),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (category_id) REFERENCES course_categories(id) ON DELETE CASCADE,\n      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL,\n      FOREIGN KEY (instructor_profile_id) REFERENCES instructors(id) ON DELETE SET NULL,\n      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_translations` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      locale LONGTEXT NOT NULL,\n      title LONGTEXT NOT NULL,\n      short_description LONGTEXT DEFAULT (''),\n      description LONGTEXT DEFAULT (''),\n      seo_title LONGTEXT DEFAULT (''),\n      seo_description LONGTEXT DEFAULT (''),\n      seo_keywords LONGTEXT DEFAULT (''),\n      UNIQUE(course_id, locale),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_subject_links` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      subject_id BIGINT NOT NULL,\n      sort_order BIGINT NOT NULL DEFAULT 1,\n      UNIQUE(course_id, subject_id),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_subjects` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      canonical_subject_id BIGINT DEFAULT NULL,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_modules` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      subject_id BIGINT NOT NULL,\n      module_number BIGINT NOT NULL DEFAULT 1,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      thumbnail_url LONGTEXT DEFAULT (''),\n      estimated_minutes BIGINT NOT NULL DEFAULT 60,\n      learning_objectives_json LONGTEXT DEFAULT ('[]'),\n      prerequisites_text LONGTEXT DEFAULT (''),\n      is_free_preview BIGINT NOT NULL DEFAULT 0,\n      status LONGTEXT NOT NULL DEFAULT ('published'),\n      sort_order BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (subject_id) REFERENCES course_subjects(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_chapters` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      module_id BIGINT NOT NULL,\n      chapter_number BIGINT NOT NULL DEFAULT 1,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      thumbnail_url LONGTEXT DEFAULT (''),\n      estimated_minutes BIGINT NOT NULL DEFAULT 30,\n      learning_objectives_json LONGTEXT DEFAULT ('[]'),\n      is_free_preview BIGINT NOT NULL DEFAULT 0,\n      status LONGTEXT NOT NULL DEFAULT ('published'),\n      sort_order BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (module_id) REFERENCES course_modules(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `lessons` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      chapter_id BIGINT NOT NULL,\n      course_id BIGINT NOT NULL,\n      slug LONGTEXT NOT NULL,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      lesson_type LONGTEXT NOT NULL DEFAULT ('video'),\n      summary_en LONGTEXT DEFAULT (''),\n      summary_hi LONGTEXT DEFAULT (''),\n      content_en LONGTEXT DEFAULT (''),\n      content_hi LONGTEXT DEFAULT (''),\n      notes_en LONGTEXT DEFAULT (''),\n      notes_hi LONGTEXT DEFAULT (''),\n      duration_seconds BIGINT NOT NULL DEFAULT 600,\n      is_preview BIGINT NOT NULL DEFAULT 0,\n      is_free BIGINT NOT NULL DEFAULT 0,\n      is_mandatory BIGINT NOT NULL DEFAULT 1,\n      allow_download BIGINT NOT NULL DEFAULT 0,\n      completion_rule LONGTEXT NOT NULL DEFAULT ('view_or_complete'),\n      drip_release_at LONGTEXT DEFAULT NULL,\n      practice_test_id BIGINT DEFAULT NULL,\n      external_url LONGTEXT DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 1,\n      status LONGTEXT NOT NULL DEFAULT ('published'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(course_id, slug),\n      FOREIGN KEY (chapter_id) REFERENCES course_chapters(id) ON DELETE CASCADE,\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (practice_test_id) REFERENCES tests(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `lesson_translations` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      lesson_id BIGINT NOT NULL,\n      locale LONGTEXT NOT NULL,\n      title LONGTEXT NOT NULL,\n      summary LONGTEXT DEFAULT (''),\n      content LONGTEXT DEFAULT (''),\n      UNIQUE(lesson_id, locale),\n      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `lesson_videos` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      lesson_id BIGINT NOT NULL UNIQUE,\n      provider LONGTEXT NOT NULL DEFAULT ('youtube'),\n      video_url LONGTEXT NOT NULL,\n      embed_url LONGTEXT DEFAULT (''),\n      duration_seconds BIGINT NOT NULL DEFAULT 600,\n      thumbnail_url LONGTEXT DEFAULT (''),\n      security_note LONGTEXT DEFAULT ('Protected by TaiyariDesk enrollment verification. External YouTube embeds do not provide hardware DRM.'),\n      allow_preview BIGINT NOT NULL DEFAULT 0,\n      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `material_categories` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      sort_order BIGINT NOT NULL DEFAULT 0\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `study_materials` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT DEFAULT NULL,\n      exam_id BIGINT DEFAULT NULL,\n      category_id BIGINT DEFAULT NULL,\n      subject_name LONGTEXT DEFAULT (''),\n      chapter_name LONGTEXT DEFAULT (''),\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      access_type LONGTEXT NOT NULL DEFAULT ('enrolled'),\n      file_name LONGTEXT NOT NULL,\n      stored_key LONGTEXT NOT NULL,\n      mime_type LONGTEXT NOT NULL DEFAULT ('application/pdf'),\n      file_size_bytes BIGINT NOT NULL DEFAULT 0,\n      download_count BIGINT NOT NULL DEFAULT 0,\n      uploaded_by BIGINT DEFAULT NULL,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,\n      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL,\n      FOREIGN KEY (category_id) REFERENCES material_categories(id) ON DELETE SET NULL,\n      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `lesson_attachments` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      lesson_id BIGINT NOT NULL,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      material_id BIGINT DEFAULT NULL,\n      external_url LONGTEXT DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 1,\n      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,\n      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `material_download_logs` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      material_id BIGINT NOT NULL,\n      user_id BIGINT DEFAULT NULL,\n      ip_address LONGTEXT DEFAULT (''),\n      user_agent LONGTEXT DEFAULT (''),\n      downloaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `instructor_course_assignments` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      role_label LONGTEXT NOT NULL DEFAULT ('Lead Instructor'),\n      assigned_by BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(course_id, user_id),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_enrollments` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      course_id BIGINT NOT NULL,\n      enrollment_type LONGTEXT NOT NULL DEFAULT ('free'),\n      status LONGTEXT NOT NULL DEFAULT ('active'),\n      payment_reference LONGTEXT DEFAULT (''),\n      amount_paid_inr DOUBLE NOT NULL DEFAULT 0,\n      enrolled_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      starts_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      expires_at LONGTEXT DEFAULT NULL,\n      completed_at LONGTEXT DEFAULT NULL,\n      cancelled_at LONGTEXT DEFAULT NULL,\n      refund_status LONGTEXT NOT NULL DEFAULT ('none'),\n      notes LONGTEXT DEFAULT (''),\n      granted_by BIGINT DEFAULT NULL,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(user_id, course_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `lesson_progress` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      course_id BIGINT NOT NULL,\n      lesson_id BIGINT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('not_started'),\n      watch_position_seconds BIGINT NOT NULL DEFAULT 0,\n      watched_seconds BIGINT NOT NULL DEFAULT 0,\n      max_position_seconds BIGINT NOT NULL DEFAULT 0,\n      completion_percent DOUBLE NOT NULL DEFAULT 0,\n      started_at LONGTEXT DEFAULT NULL,\n      last_accessed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      completed_at LONGTEXT DEFAULT NULL,\n      UNIQUE(user_id, lesson_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_progress` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      course_id BIGINT NOT NULL,\n      total_lessons BIGINT NOT NULL DEFAULT 0,\n      completed_lessons BIGINT NOT NULL DEFAULT 0,\n      required_lessons BIGINT NOT NULL DEFAULT 0,\n      completed_required_lessons BIGINT NOT NULL DEFAULT 0,\n      completion_percent DOUBLE NOT NULL DEFAULT 0,\n      total_study_seconds BIGINT NOT NULL DEFAULT 0,\n      last_lesson_id BIGINT DEFAULT NULL,\n      last_accessed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      completed_at LONGTEXT DEFAULT NULL,\n      UNIQUE(user_id, course_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (last_lesson_id) REFERENCES lessons(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `assignments` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      lesson_id BIGINT DEFAULT NULL,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      instructions_en LONGTEXT NOT NULL,\n      instructions_hi LONGTEXT DEFAULT (''),\n      max_marks DOUBLE NOT NULL DEFAULT 20,\n      passing_marks DOUBLE NOT NULL DEFAULT 8,\n      due_at LONGTEXT DEFAULT NULL,\n      allow_late BIGINT NOT NULL DEFAULT 1,\n      created_by BIGINT DEFAULT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('published'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL,\n      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `assignment_attachments` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      assignment_id BIGINT NOT NULL,\n      file_name LONGTEXT NOT NULL,\n      stored_key LONGTEXT NOT NULL,\n      mime_type LONGTEXT NOT NULL DEFAULT ('application/pdf'),\n      file_size_bytes BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `assignment_submissions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      assignment_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      submission_text LONGTEXT DEFAULT (''),\n      file_name LONGTEXT DEFAULT (''),\n      stored_key LONGTEXT DEFAULT (''),\n      mime_type LONGTEXT DEFAULT (''),\n      file_size_bytes BIGINT NOT NULL DEFAULT 0,\n      status LONGTEXT NOT NULL DEFAULT ('submitted'),\n      submitted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `assignment_feedback` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      submission_id BIGINT NOT NULL UNIQUE,\n      instructor_user_id BIGINT NOT NULL,\n      marks_awarded DOUBLE NOT NULL DEFAULT 0,\n      grade_label LONGTEXT DEFAULT (''),\n      feedback_text LONGTEXT DEFAULT (''),\n      reviewed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (submission_id) REFERENCES assignment_submissions(id) ON DELETE CASCADE,\n      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `live_classes` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      instructor_user_id BIGINT DEFAULT NULL,\n      instructor_name LONGTEXT DEFAULT (''),\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      scheduled_date LONGTEXT NOT NULL,\n      start_time LONGTEXT NOT NULL,\n      end_time LONGTEXT NOT NULL,\n      meeting_url LONGTEXT NOT NULL,\n      recording_url LONGTEXT DEFAULT (''),\n      language LONGTEXT NOT NULL DEFAULT ('bilingual'),\n      status LONGTEXT NOT NULL DEFAULT ('upcoming'),\n      reminder_sent BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `certificate_templates` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      name LONGTEXT NOT NULL,\n      header_text LONGTEXT NOT NULL,\n      subtitle_text LONGTEXT NOT NULL,\n      signature_name LONGTEXT NOT NULL,\n      signature_title LONGTEXT NOT NULL,\n      accent_color LONGTEXT NOT NULL DEFAULT ('#1d4ed8'),\n      is_default BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `certificates` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      certificate_number VARCHAR(191) NOT NULL UNIQUE,\n      user_id BIGINT NOT NULL,\n      course_id BIGINT NOT NULL,\n      template_id BIGINT DEFAULT NULL,\n      student_name_snapshot LONGTEXT NOT NULL,\n      course_title_snapshot LONGTEXT NOT NULL,\n      completion_percent DOUBLE NOT NULL DEFAULT 100,\n      issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      revoked_at LONGTEXT DEFAULT NULL,\n      revoke_reason LONGTEXT DEFAULT (''),\n      UNIQUE(user_id, course_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (template_id) REFERENCES certificate_templates(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_reviews` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      rating BIGINT NOT NULL DEFAULT 5,\n      title LONGTEXT DEFAULT (''),\n      comment LONGTEXT DEFAULT (''),\n      is_approved BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(course_id, user_id),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_announcements` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      author_user_id BIGINT DEFAULT NULL,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      body_en LONGTEXT NOT NULL,\n      body_hi LONGTEXT DEFAULT (''),\n      is_pinned BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `student_bookmarks` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      item_type LONGTEXT NOT NULL,\n      item_id BIGINT NOT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(user_id, item_type, item_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_questions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      course_id BIGINT NOT NULL,\n      lesson_id BIGINT DEFAULT NULL,\n      user_id BIGINT NOT NULL,\n      question_text LONGTEXT NOT NULL,\n      answer_text LONGTEXT DEFAULT (''),\n      answered_by BIGINT DEFAULT NULL,\n      answered_at LONGTEXT DEFAULT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('open'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,\n      FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (answered_by) REFERENCES users(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `carts` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL UNIQUE,\n      coupon_code LONGTEXT DEFAULT NULL,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `cart_items` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      cart_id BIGINT NOT NULL,\n      product_type LONGTEXT NOT NULL,\n      product_id BIGINT NOT NULL,\n      quantity BIGINT NOT NULL DEFAULT 1,\n      added_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(cart_id, product_type, product_id),\n      FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `paid_material_catalog` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      material_id BIGINT NOT NULL UNIQUE,\n      price_paise BIGINT NOT NULL DEFAULT 0,\n      discount_price_paise BIGINT NOT NULL DEFAULT 0,\n      tax_rate_bps BIGINT NOT NULL DEFAULT 0,\n      max_downloads BIGINT DEFAULT 5,\n      validity_days BIGINT DEFAULT 365,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `material_bundles` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      price_paise BIGINT NOT NULL DEFAULT 0,\n      discount_price_paise BIGINT NOT NULL DEFAULT 0,\n      tax_rate_bps BIGINT NOT NULL DEFAULT 0,\n      max_downloads_per_pdf BIGINT DEFAULT 5,\n      validity_days BIGINT DEFAULT 365,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `material_bundle_items` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      bundle_id BIGINT NOT NULL,\n      material_id BIGINT NOT NULL,\n      UNIQUE(bundle_id, material_id),\n      FOREIGN KEY (bundle_id) REFERENCES material_bundles(id) ON DELETE CASCADE,\n      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_bundles` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      thumbnail_url LONGTEXT DEFAULT (''),\n      price_paise BIGINT NOT NULL DEFAULT 0,\n      discount_price_paise BIGINT NOT NULL DEFAULT 0,\n      tax_rate_bps BIGINT NOT NULL DEFAULT 0,\n      validity_days BIGINT NOT NULL DEFAULT 365,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      is_featured BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_bundle_courses` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      bundle_id BIGINT NOT NULL,\n      course_id BIGINT NOT NULL,\n      UNIQUE(bundle_id, course_id),\n      FOREIGN KEY (bundle_id) REFERENCES course_bundles(id) ON DELETE CASCADE,\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `course_bundle_test_series` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      bundle_id BIGINT NOT NULL,\n      test_series_id BIGINT NOT NULL,\n      UNIQUE(bundle_id, test_series_id),\n      FOREIGN KEY (bundle_id) REFERENCES course_bundles(id) ON DELETE CASCADE,\n      FOREIGN KEY (test_series_id) REFERENCES test_series(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `orders` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      order_number VARCHAR(191) NOT NULL UNIQUE,\n      user_id BIGINT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('pending'),\n      currency LONGTEXT NOT NULL DEFAULT ('INR'),\n      original_paise BIGINT NOT NULL DEFAULT 0,\n      discount_paise BIGINT NOT NULL DEFAULT 0,\n      taxable_paise BIGINT NOT NULL DEFAULT 0,\n      cgst_paise BIGINT NOT NULL DEFAULT 0,\n      sgst_paise BIGINT NOT NULL DEFAULT 0,\n      igst_paise BIGINT NOT NULL DEFAULT 0,\n      tax_paise BIGINT NOT NULL DEFAULT 0,\n      wallet_applied_paise BIGINT NOT NULL DEFAULT 0,\n      final_paise BIGINT NOT NULL DEFAULT 0,\n      refunded_paise BIGINT NOT NULL DEFAULT 0,\n      coupon_id BIGINT DEFAULT NULL,\n      coupon_code LONGTEXT DEFAULT (''),\n      payment_method LONGTEXT DEFAULT (''),\n      gateway_order_id LONGTEXT DEFAULT NULL,\n      gateway_payment_id LONGTEXT DEFAULT NULL,\n      billing_name LONGTEXT DEFAULT (''),\n      billing_address LONGTEXT DEFAULT (''),\n      billing_state LONGTEXT DEFAULT (''),\n      billing_pin LONGTEXT DEFAULT (''),\n      billing_gstin LONGTEXT DEFAULT (''),\n      idempotency_key LONGTEXT DEFAULT NULL,\n      paid_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `order_items` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      order_id BIGINT NOT NULL,\n      product_type LONGTEXT NOT NULL,\n      product_id BIGINT NOT NULL,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      quantity BIGINT NOT NULL DEFAULT 1,\n      unit_price_paise BIGINT NOT NULL DEFAULT 0,\n      original_paise BIGINT NOT NULL DEFAULT 0,\n      discount_paise BIGINT NOT NULL DEFAULT 0,\n      taxable_paise BIGINT NOT NULL DEFAULT 0,\n      tax_rate_bps BIGINT NOT NULL DEFAULT 0,\n      cgst_paise BIGINT NOT NULL DEFAULT 0,\n      sgst_paise BIGINT NOT NULL DEFAULT 0,\n      igst_paise BIGINT NOT NULL DEFAULT 0,\n      tax_paise BIGINT NOT NULL DEFAULT 0,\n      final_paise BIGINT NOT NULL DEFAULT 0,\n      validity_days BIGINT DEFAULT NULL,\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `payments` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      order_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      gateway LONGTEXT NOT NULL DEFAULT ('razorpay'),\n      gateway_mode LONGTEXT NOT NULL DEFAULT ('test'),\n      gateway_order_id LONGTEXT NOT NULL,\n      gateway_payment_id VARCHAR(191) DEFAULT NULL UNIQUE,\n      gateway_signature LONGTEXT DEFAULT NULL,\n      amount_paise BIGINT NOT NULL,\n      currency LONGTEXT NOT NULL DEFAULT ('INR'),\n      status LONGTEXT NOT NULL DEFAULT ('created'),\n      method LONGTEXT DEFAULT (''),\n      failure_code LONGTEXT DEFAULT (''),\n      failure_reason LONGTEXT DEFAULT (''),\n      signature_verified BIGINT NOT NULL DEFAULT 0,\n      verified_via LONGTEXT DEFAULT (''),\n      captured_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `payment_events` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      payment_id BIGINT DEFAULT NULL,\n      order_id BIGINT NOT NULL,\n      event_type LONGTEXT NOT NULL,\n      from_status LONGTEXT DEFAULT (''),\n      to_status LONGTEXT DEFAULT (''),\n      details_json LONGTEXT DEFAULT ('{}'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE SET NULL,\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `payment_webhook_events` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      gateway LONGTEXT NOT NULL DEFAULT ('razorpay'),\n      gateway_event_id VARCHAR(191) NOT NULL UNIQUE,\n      event_type LONGTEXT NOT NULL,\n      signature_valid BIGINT NOT NULL DEFAULT 0,\n      payload_hash LONGTEXT NOT NULL,\n      processed BIGINT NOT NULL DEFAULT 0,\n      processing_result LONGTEXT DEFAULT (''),\n      received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      processed_at LONGTEXT DEFAULT NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `subscription_plans` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      name_en LONGTEXT NOT NULL,\n      name_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      billing_cycle LONGTEXT NOT NULL DEFAULT ('quarterly'),\n      duration_days BIGINT NOT NULL DEFAULT 90,\n      price_paise BIGINT NOT NULL DEFAULT 0,\n      discount_price_paise BIGINT NOT NULL DEFAULT 0,\n      tax_rate_bps BIGINT NOT NULL DEFAULT 0,\n      includes_all_courses BIGINT NOT NULL DEFAULT 0,\n      includes_all_test_series BIGINT NOT NULL DEFAULT 0,\n      includes_all_pdfs BIGINT NOT NULL DEFAULT 0,\n      included_course_ids_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      included_test_series_ids_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      attempt_limit_bonus BIGINT NOT NULL DEFAULT 0,\n      renewal_mode LONGTEXT NOT NULL DEFAULT ('manual_prepaid'),\n      is_featured BIGINT NOT NULL DEFAULT 0,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `subscriptions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      plan_id BIGINT NOT NULL,\n      order_id BIGINT DEFAULT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('active'),\n      starts_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      expires_at LONGTEXT NOT NULL,\n      cancel_renewal_requested BIGINT NOT NULL DEFAULT 0,\n      cancelled_at LONGTEXT DEFAULT NULL,\n      expiry_reminder_sent_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE RESTRICT,\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `subscription_entitlements` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      subscription_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      entitlement_scope LONGTEXT NOT NULL,\n      target_id BIGINT DEFAULT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('active'),\n      expires_at LONGTEXT NOT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `user_product_entitlements` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      order_id BIGINT DEFAULT NULL,\n      product_type LONGTEXT NOT NULL,\n      product_id BIGINT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('active'),\n      starts_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      expires_at LONGTEXT DEFAULT NULL,\n      max_downloads BIGINT DEFAULT NULL,\n      downloads_used BIGINT NOT NULL DEFAULT 0,\n      attempt_limit_override BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(user_id, product_type, product_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `coupons` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      code VARCHAR(191) NOT NULL UNIQUE,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      discount_type LONGTEXT NOT NULL DEFAULT ('percentage'),\n      discount_value BIGINT NOT NULL DEFAULT 10,\n      min_order_paise BIGINT NOT NULL DEFAULT 0,\n      max_discount_paise BIGINT DEFAULT NULL,\n      first_purchase_only BIGINT NOT NULL DEFAULT 0,\n      applicable_product_type LONGTEXT NOT NULL DEFAULT ('all'),\n      applicable_product_id BIGINT DEFAULT NULL,\n      starts_at LONGTEXT DEFAULT NULL,\n      expires_at LONGTEXT DEFAULT NULL,\n      total_usage_limit BIGINT DEFAULT NULL,\n      per_user_limit BIGINT DEFAULT 1,\n      is_active BIGINT NOT NULL DEFAULT 1,\n      created_by BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `coupon_redemptions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      coupon_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      order_id BIGINT NOT NULL,\n      discount_paise BIGINT NOT NULL DEFAULT 0,\n      status LONGTEXT NOT NULL DEFAULT ('applied'),\n      redeemed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(coupon_id, order_id),\n      FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `referrals` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      referrer_user_id BIGINT NOT NULL,\n      referred_user_id BIGINT NOT NULL UNIQUE,\n      referral_code LONGTEXT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('registered'),\n      qualifying_order_id BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      qualified_at LONGTEXT DEFAULT NULL,\n      FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (qualifying_order_id) REFERENCES orders(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `referral_rewards` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      referral_id BIGINT NOT NULL UNIQUE,\n      referrer_user_id BIGINT NOT NULL,\n      reward_type LONGTEXT NOT NULL DEFAULT ('coupon'),\n      reward_paise BIGINT NOT NULL DEFAULT 10000,\n      reward_coupon_code LONGTEXT DEFAULT (''),\n      status LONGTEXT NOT NULL DEFAULT ('pending_approval'),\n      admin_note LONGTEXT DEFAULT (''),\n      reviewed_by BIGINT DEFAULT NULL,\n      reviewed_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE CASCADE,\n      FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `wallets` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL UNIQUE,\n      balance_paise BIGINT NOT NULL DEFAULT 0,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `wallet_transactions` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      wallet_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      txn_type LONGTEXT NOT NULL,\n      source_type LONGTEXT NOT NULL,\n      amount_paise BIGINT NOT NULL,\n      balance_after_paise BIGINT NOT NULL,\n      reference_id LONGTEXT DEFAULT (''),\n      description LONGTEXT NOT NULL,\n      actor_user_id BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `invoices` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      invoice_number VARCHAR(191) NOT NULL UNIQUE,\n      order_id BIGINT NOT NULL UNIQUE,\n      user_id BIGINT NOT NULL,\n      billing_name LONGTEXT NOT NULL,\n      billing_email LONGTEXT NOT NULL,\n      billing_address LONGTEXT DEFAULT (''),\n      billing_state LONGTEXT DEFAULT (''),\n      billing_pin LONGTEXT DEFAULT (''),\n      billing_gstin LONGTEXT DEFAULT (''),\n      seller_name LONGTEXT NOT NULL,\n      seller_address LONGTEXT NOT NULL,\n      seller_gstin LONGTEXT DEFAULT (''),\n      original_paise BIGINT NOT NULL DEFAULT 0,\n      discount_paise BIGINT NOT NULL DEFAULT 0,\n      taxable_paise BIGINT NOT NULL DEFAULT 0,\n      cgst_paise BIGINT NOT NULL DEFAULT 0,\n      sgst_paise BIGINT NOT NULL DEFAULT 0,\n      igst_paise BIGINT NOT NULL DEFAULT 0,\n      tax_paise BIGINT NOT NULL DEFAULT 0,\n      wallet_applied_paise BIGINT NOT NULL DEFAULT 0,\n      final_paise BIGINT NOT NULL DEFAULT 0,\n      issued_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `refund_requests` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      order_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      requested_paise BIGINT NOT NULL,\n      reason LONGTEXT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('requested'),\n      admin_note LONGTEXT DEFAULT (''),\n      reviewed_by BIGINT DEFAULT NULL,\n      reviewed_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `refunds` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      refund_request_id BIGINT DEFAULT NULL,\n      order_id BIGINT NOT NULL,\n      payment_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      gateway_refund_id VARCHAR(191) NOT NULL UNIQUE,\n      amount_paise BIGINT NOT NULL,\n      refund_type LONGTEXT NOT NULL DEFAULT ('full'),\n      status LONGTEXT NOT NULL DEFAULT ('processing'),\n      destination LONGTEXT NOT NULL DEFAULT ('original_method'),\n      entitlements_revoked BIGINT NOT NULL DEFAULT 0,\n      processed_by BIGINT DEFAULT NULL,\n      processed_at LONGTEXT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (refund_request_id) REFERENCES refund_requests(id) ON DELETE SET NULL,\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,\n      FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `gateway_reconciliation_logs` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      order_id BIGINT DEFAULT NULL,\n      payment_id BIGINT DEFAULT NULL,\n      gateway_order_id LONGTEXT DEFAULT (''),\n      gateway_payment_id LONGTEXT DEFAULT (''),\n      expected_paise BIGINT NOT NULL DEFAULT 0,\n      gateway_paise BIGINT NOT NULL DEFAULT 0,\n      local_status LONGTEXT DEFAULT (''),\n      gateway_status LONGTEXT DEFAULT (''),\n      discrepancy_flag BIGINT NOT NULL DEFAULT 0,\n      notes LONGTEXT DEFAULT (''),\n      checked_by BIGINT DEFAULT NULL,\n      checked_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `instructor_earnings` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      instructor_user_id BIGINT NOT NULL,\n      course_id BIGINT NOT NULL,\n      order_id BIGINT NOT NULL,\n      order_item_id BIGINT NOT NULL,\n      student_user_id BIGINT NOT NULL,\n      gross_paise BIGINT NOT NULL,\n      refund_adjustment_paise BIGINT NOT NULL DEFAULT 0,\n      platform_fee_paise BIGINT NOT NULL,\n      net_earning_paise BIGINT NOT NULL,\n      revenue_share_bps BIGINT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('pending'),\n      available_at LONGTEXT NOT NULL DEFAULT (datetime('now', '+7 days')),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(order_item_id),\n      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE RESTRICT,\n      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE RESTRICT,\n      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT,\n      FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE RESTRICT,\n      FOREIGN KEY (student_user_id) REFERENCES users(id) ON DELETE RESTRICT\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `instructor_payout_items` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      payout_id BIGINT NOT NULL,\n      earning_id BIGINT NOT NULL UNIQUE,\n      amount_paise BIGINT NOT NULL,\n      FOREIGN KEY (payout_id) REFERENCES instructor_payouts(id) ON DELETE RESTRICT,\n      FOREIGN KEY (earning_id) REFERENCES instructor_earnings(id) ON DELETE RESTRICT\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `current_affairs` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      publish_date LONGTEXT NOT NULL,\n      category LONGTEXT NOT NULL DEFAULT ('national'),\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      summary_en LONGTEXT NOT NULL DEFAULT (''),\n      summary_hi LONGTEXT NOT NULL DEFAULT (''),\n      body_en LONGTEXT NOT NULL DEFAULT (''),\n      body_hi LONGTEXT NOT NULL DEFAULT (''),\n      source_label LONGTEXT DEFAULT (''),\n      image_url LONGTEXT DEFAULT (''),\n      importance LONGTEXT NOT NULL DEFAULT ('high'),\n      exam_tags LONGTEXT DEFAULT ('SSC,Railway,State PSC'),\n      status LONGTEXT NOT NULL DEFAULT ('published'),\n      linked_test_id BIGINT DEFAULT NULL,\n      quiz_questions_json LONGTEXT NOT NULL DEFAULT ('[]'),\n      created_by BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `current_affairs_quiz_attempts` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      article_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      score BIGINT NOT NULL DEFAULT 0,\n      total BIGINT NOT NULL DEFAULT 0,\n      answers_json LONGTEXT NOT NULL DEFAULT ('{}'),\n      completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (article_id) REFERENCES current_affairs(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `student_study_goals` (\n      user_id BIGINT PRIMARY KEY,\n      daily_minutes_goal BIGINT NOT NULL DEFAULT 60,\n      daily_questions_goal BIGINT NOT NULL DEFAULT 25,\n      target_exam_id BIGINT DEFAULT NULL,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `student_study_activity` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      activity_date LONGTEXT NOT NULL,\n      minutes_studied BIGINT NOT NULL DEFAULT 0,\n      questions_practiced BIGINT NOT NULL DEFAULT 0,\n      quizzes_completed BIGINT NOT NULL DEFAULT 0,\n      lessons_completed BIGINT NOT NULL DEFAULT 0,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(user_id, activity_date),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `student_question_bookmarks` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      question_id BIGINT NOT NULL,\n      personal_note LONGTEXT DEFAULT (''),\n      source LONGTEXT NOT NULL DEFAULT ('cbt'),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(user_id, question_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `student_error_notebook_state` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      question_id BIGINT NOT NULL,\n      resolved BIGINT NOT NULL DEFAULT 0,\n      review_count BIGINT NOT NULL DEFAULT 0,\n      note LONGTEXT DEFAULT (''),\n      last_reviewed_at LONGTEXT DEFAULT NULL,\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(user_id, question_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `live_class_reminders` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL,\n      live_class_id BIGINT NOT NULL,\n      remind_minutes_before BIGINT NOT NULL DEFAULT 15,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(user_id, live_class_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (live_class_id) REFERENCES live_classes(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `uploaded_media` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      storage_key LONGTEXT NOT NULL,\n      original_name LONGTEXT NOT NULL,\n      mime_type LONGTEXT NOT NULL,\n      size_bytes BIGINT NOT NULL,\n      kind LONGTEXT NOT NULL,\n      visibility LONGTEXT NOT NULL DEFAULT ('public'),\n      public_url LONGTEXT DEFAULT (''),\n      uploaded_by BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `community_doubts` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      author_id BIGINT NOT NULL,\n      subject_id BIGINT DEFAULT NULL,\n      exam_id BIGINT DEFAULT NULL,\n      title LONGTEXT NOT NULL,\n      body LONGTEXT NOT NULL,\n      tags LONGTEXT NOT NULL DEFAULT (''),\n      status LONGTEXT NOT NULL DEFAULT ('open'),\n      upvotes BIGINT NOT NULL DEFAULT 0,\n      views BIGINT NOT NULL DEFAULT 0,\n      accepted_answer_id BIGINT DEFAULT NULL,\n      is_pinned BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `community_doubt_answers` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      doubt_id BIGINT NOT NULL,\n      author_id BIGINT NOT NULL,\n      body LONGTEXT NOT NULL,\n      is_instructor_verified BIGINT NOT NULL DEFAULT 0,\n      is_accepted BIGINT NOT NULL DEFAULT 0,\n      upvotes BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (doubt_id) REFERENCES community_doubts(id) ON DELETE CASCADE,\n      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `community_doubt_votes` (\n      user_id BIGINT NOT NULL,\n      target_type LONGTEXT NOT NULL,\n      target_id BIGINT NOT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      PRIMARY KEY (user_id, target_type, target_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `flashcard_decks` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      category LONGTEXT NOT NULL DEFAULT ('general'),\n      subject_id BIGINT DEFAULT NULL,\n      description_en LONGTEXT NOT NULL DEFAULT (''),\n      description_hi LONGTEXT NOT NULL DEFAULT (''),\n      is_system BIGINT NOT NULL DEFAULT 0,\n      is_public BIGINT NOT NULL DEFAULT 1,\n      created_by BIGINT DEFAULT NULL,\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `flashcards` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      deck_id BIGINT NOT NULL,\n      front_en LONGTEXT NOT NULL,\n      front_hi LONGTEXT NOT NULL,\n      back_en LONGTEXT NOT NULL,\n      back_hi LONGTEXT NOT NULL,\n      tag LONGTEXT NOT NULL DEFAULT (''),\n      source_ref LONGTEXT NOT NULL DEFAULT (''),\n      sort_order BIGINT NOT NULL DEFAULT 0,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (deck_id) REFERENCES flashcard_decks(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `flashcard_progress` (\n      user_id BIGINT NOT NULL,\n      flashcard_id BIGINT NOT NULL,\n      ease_factor DOUBLE NOT NULL DEFAULT 2.5,\n      interval_days BIGINT NOT NULL DEFAULT 0,\n      repetitions BIGINT NOT NULL DEFAULT 0,\n      next_review_date LONGTEXT NOT NULL,\n      last_quality BIGINT NOT NULL DEFAULT 0,\n      last_reviewed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      PRIMARY KEY (user_id, flashcard_id),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,\n      FOREIGN KEY (flashcard_id) REFERENCES flashcards(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `email_logs` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      recipient_email LONGTEXT NOT NULL,\n      subject LONGTEXT NOT NULL,\n      category LONGTEXT NOT NULL DEFAULT ('general'),\n      status LONGTEXT NOT NULL DEFAULT ('sent'),\n      provider_host LONGTEXT NOT NULL DEFAULT (''),\n      error_message LONGTEXT NOT NULL DEFAULT (''),\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `live_battles` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      test_id BIGINT NOT NULL,\n      test_series_id BIGINT DEFAULT NULL,\n      exam_id BIGINT DEFAULT NULL,\n      slug VARCHAR(191) NOT NULL UNIQUE,\n      title_en LONGTEXT NOT NULL,\n      title_hi LONGTEXT NOT NULL,\n      description_en LONGTEXT DEFAULT (''),\n      description_hi LONGTEXT DEFAULT (''),\n      access_tier LONGTEXT NOT NULL DEFAULT ('free_weekly'),\n      badge_label_en LONGTEXT DEFAULT ('All-India Live Mock'),\n      badge_label_hi LONGTEXT DEFAULT ('अखिल भारतीय लाइव मॉक'),\n      difficulty LONGTEXT NOT NULL DEFAULT ('Medium'),\n      prize_xp BIGINT NOT NULL DEFAULT 150,\n      estimated_participants BIGINT NOT NULL DEFAULT 240,\n      max_participants BIGINT NOT NULL DEFAULT 500,\n      starts_at LONGTEXT NOT NULL,\n      ends_at LONGTEXT NOT NULL,\n      is_featured BIGINT NOT NULL DEFAULT 0,\n      status LONGTEXT NOT NULL DEFAULT ('scheduled'),\n      created_by BIGINT DEFAULT NULL,\n      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (test_id) REFERENCES tests(id) ON DELETE CASCADE,\n      FOREIGN KEY (test_series_id) REFERENCES test_series(id) ON DELETE SET NULL,\n      FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `live_battle_registrations` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      battle_id BIGINT NOT NULL,\n      user_id BIGINT NOT NULL,\n      attempt_id BIGINT DEFAULT NULL,\n      reminder_enabled BIGINT NOT NULL DEFAULT 1,\n      registered_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      UNIQUE(battle_id, user_id),\n      FOREIGN KEY (battle_id) REFERENCES live_battles(id) ON DELETE CASCADE,\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `instructor_payout_profiles` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      user_id BIGINT NOT NULL UNIQUE,\n      revenue_share_percent BIGINT NOT NULL DEFAULT 60,\n      payout_method LONGTEXT NOT NULL DEFAULT ('upi'),\n      payout_handle LONGTEXT DEFAULT (''),\n      account_holder_name LONGTEXT DEFAULT (''),\n      updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
  "CREATE TABLE IF NOT EXISTS `instructor_payouts` (\n      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,\n      instructor_user_id BIGINT NOT NULL,\n      period_label LONGTEXT NOT NULL,\n      gross_revenue_paise BIGINT NOT NULL DEFAULT 0,\n      net_revenue_paise BIGINT NOT NULL DEFAULT 0,\n      share_percent BIGINT NOT NULL DEFAULT 60,\n      requested_paise BIGINT NOT NULL,\n      status LONGTEXT NOT NULL DEFAULT ('pending'),\n      payout_method LONGTEXT NOT NULL DEFAULT ('upi'),\n      payout_handle LONGTEXT DEFAULT (''),\n      reference_note LONGTEXT DEFAULT (''),\n      processed_by BIGINT DEFAULT NULL,\n      requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),\n      paid_at LONGTEXT DEFAULT NULL,\n      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE CASCADE\n    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci"
];
const indexStatements = [
  {
    "name": "idx_rate_limit_reset",
    "table": "rate_limit_buckets",
    "sql": "CREATE INDEX `idx_rate_limit_reset` ON `rate_limit_buckets` (`reset_at`)"
  },
  {
    "name": "idx_exams_category",
    "table": "exams",
    "sql": "CREATE INDEX `idx_exams_category` ON `exams` (`category_id`)"
  },
  {
    "name": "idx_subjects_exam",
    "table": "subjects",
    "sql": "CREATE INDEX `idx_subjects_exam` ON `subjects` (`exam_id`)"
  },
  {
    "name": "idx_topics_subject",
    "table": "topics",
    "sql": "CREATE INDEX `idx_topics_subject` ON `topics` (`subject_id`)"
  },
  {
    "name": "idx_audit_created",
    "table": "audit_logs",
    "sql": "CREATE INDEX `idx_audit_created` ON `audit_logs` (`created_at`(191) DESC)"
  },
  {
    "name": "idx_sessions_user",
    "table": "user_sessions",
    "sql": "CREATE INDEX `idx_sessions_user` ON `user_sessions` (`user_id`)"
  },
  {
    "name": "idx_questions_exam_subj_status",
    "table": "questions",
    "sql": "CREATE INDEX `idx_questions_exam_subj_status` ON `questions` (`exam_id`, `subject_id`, `status`(191))"
  },
  {
    "name": "idx_questions_hash",
    "table": "questions",
    "sql": "CREATE INDEX `idx_questions_hash` ON `questions` (`content_hash`(191))"
  },
  {
    "name": "idx_attempts_user_test",
    "table": "test_attempts",
    "sql": "CREATE INDEX `idx_attempts_user_test` ON `test_attempts` (`user_id`, `test_id`, `status`(191))"
  },
  {
    "name": "idx_results_user",
    "table": "test_results",
    "sql": "CREATE INDEX `idx_results_user` ON `test_results` (`user_id`, `created_at`(191) DESC)"
  },
  {
    "name": "idx_leaderboard_test_rank",
    "table": "leaderboard_entries",
    "sql": "CREATE INDEX `idx_leaderboard_test_rank` ON `leaderboard_entries` (`test_id`, `rank_position` ASC)"
  },
  {
    "name": "idx_courses_status_featured",
    "table": "courses",
    "sql": "CREATE INDEX `idx_courses_status_featured` ON `courses` (`status`(191), `is_featured`)"
  },
  {
    "name": "idx_courses_category",
    "table": "courses",
    "sql": "CREATE INDEX `idx_courses_category` ON `courses` (`category_id`)"
  },
  {
    "name": "idx_course_subjects_order",
    "table": "course_subjects",
    "sql": "CREATE INDEX `idx_course_subjects_order` ON `course_subjects` (`course_id`, `sort_order`)"
  },
  {
    "name": "idx_course_modules_order",
    "table": "course_modules",
    "sql": "CREATE INDEX `idx_course_modules_order` ON `course_modules` (`subject_id`, `sort_order`)"
  },
  {
    "name": "idx_course_chapters_order",
    "table": "course_chapters",
    "sql": "CREATE INDEX `idx_course_chapters_order` ON `course_chapters` (`module_id`, `sort_order`)"
  },
  {
    "name": "idx_lessons_chapter_order",
    "table": "lessons",
    "sql": "CREATE INDEX `idx_lessons_chapter_order` ON `lessons` (`chapter_id`, `sort_order`)"
  },
  {
    "name": "idx_lessons_course",
    "table": "lessons",
    "sql": "CREATE INDEX `idx_lessons_course` ON `lessons` (`course_id`, `status`(191))"
  },
  {
    "name": "idx_enrollments_user_status",
    "table": "course_enrollments",
    "sql": "CREATE INDEX `idx_enrollments_user_status` ON `course_enrollments` (`user_id`, `status`(191))"
  },
  {
    "name": "idx_enrollments_course_status",
    "table": "course_enrollments",
    "sql": "CREATE INDEX `idx_enrollments_course_status` ON `course_enrollments` (`course_id`, `status`(191))"
  },
  {
    "name": "idx_lesson_progress_user_course",
    "table": "lesson_progress",
    "sql": "CREATE INDEX `idx_lesson_progress_user_course` ON `lesson_progress` (`user_id`, `course_id`)"
  },
  {
    "name": "idx_course_progress_user",
    "table": "course_progress",
    "sql": "CREATE INDEX `idx_course_progress_user` ON `course_progress` (`user_id`, `last_accessed_at`(191) DESC)"
  },
  {
    "name": "idx_materials_course",
    "table": "study_materials",
    "sql": "CREATE INDEX `idx_materials_course` ON `study_materials` (`course_id`, `is_active`)"
  },
  {
    "name": "idx_material_logs_mat",
    "table": "material_download_logs",
    "sql": "CREATE INDEX `idx_material_logs_mat` ON `material_download_logs` (`material_id`, `downloaded_at`(191) DESC)"
  },
  {
    "name": "idx_assignments_course",
    "table": "assignments",
    "sql": "CREATE INDEX `idx_assignments_course` ON `assignments` (`course_id`, `due_at`(191))"
  },
  {
    "name": "idx_submissions_assign_user",
    "table": "assignment_submissions",
    "sql": "CREATE INDEX `idx_submissions_assign_user` ON `assignment_submissions` (`assignment_id`, `user_id`)"
  },
  {
    "name": "idx_live_classes_course_date",
    "table": "live_classes",
    "sql": "CREATE INDEX `idx_live_classes_course_date` ON `live_classes` (`course_id`, `scheduled_date`(191))"
  },
  {
    "name": "idx_certificates_number",
    "table": "certificates",
    "sql": "CREATE INDEX `idx_certificates_number` ON `certificates` (`certificate_number`(191))"
  },
  {
    "name": "idx_orders_user_status",
    "table": "orders",
    "sql": "CREATE INDEX `idx_orders_user_status` ON `orders` (`user_id`, `status`(191), `created_at`(191))"
  },
  {
    "name": "idx_orders_gateway_order",
    "table": "orders",
    "sql": "CREATE INDEX `idx_orders_gateway_order` ON `orders` (`gateway_order_id`(191))"
  },
  {
    "name": "idx_order_items_order",
    "table": "order_items",
    "sql": "CREATE INDEX `idx_order_items_order` ON `order_items` (`order_id`)"
  },
  {
    "name": "idx_payments_order",
    "table": "payments",
    "sql": "CREATE INDEX `idx_payments_order` ON `payments` (`order_id`, `status`(191))"
  },
  {
    "name": "idx_subscriptions_user_status",
    "table": "subscriptions",
    "sql": "CREATE INDEX `idx_subscriptions_user_status` ON `subscriptions` (`user_id`, `status`(191), `expires_at`(191))"
  },
  {
    "name": "idx_upe_user_type",
    "table": "user_product_entitlements",
    "sql": "CREATE INDEX `idx_upe_user_type` ON `user_product_entitlements` (`user_id`, `product_type`(191), `status`(191))"
  },
  {
    "name": "idx_wallet_txns_user",
    "table": "wallet_transactions",
    "sql": "CREATE INDEX `idx_wallet_txns_user` ON `wallet_transactions` (`user_id`, `created_at`(191))"
  },
  {
    "name": "idx_instructor_earnings_user_status",
    "table": "instructor_earnings",
    "sql": "CREATE INDEX `idx_instructor_earnings_user_status` ON `instructor_earnings` (`instructor_user_id`, `status`(191), `available_at`(191))"
  },
  {
    "name": "idx_instructor_payout_items_payout",
    "table": "instructor_payout_items",
    "sql": "CREATE INDEX `idx_instructor_payout_items_payout` ON `instructor_payout_items` (`payout_id`)"
  },
  {
    "name": "idx_current_affairs_date",
    "table": "current_affairs",
    "sql": "CREATE INDEX `idx_current_affairs_date` ON `current_affairs` (`publish_date`(191) DESC, `status`(191))"
  },
  {
    "name": "idx_current_affairs_cat",
    "table": "current_affairs",
    "sql": "CREATE INDEX `idx_current_affairs_cat` ON `current_affairs` (`category`(191), `status`(191))"
  },
  {
    "name": "idx_ca_attempts_user",
    "table": "current_affairs_quiz_attempts",
    "sql": "CREATE INDEX `idx_ca_attempts_user` ON `current_affairs_quiz_attempts` (`user_id`, `article_id`)"
  },
  {
    "name": "idx_doubts_status_created",
    "table": "community_doubts",
    "sql": "CREATE INDEX `idx_doubts_status_created` ON `community_doubts` (`status`(191), `is_pinned` DESC, `created_at`(191) DESC)"
  },
  {
    "name": "idx_doubts_subject",
    "table": "community_doubts",
    "sql": "CREATE INDEX `idx_doubts_subject` ON `community_doubts` (`subject_id`, `created_at`(191) DESC)"
  },
  {
    "name": "idx_doubt_answers_doubt",
    "table": "community_doubt_answers",
    "sql": "CREATE INDEX `idx_doubt_answers_doubt` ON `community_doubt_answers` (`doubt_id`, `is_accepted` DESC, `is_instructor_verified` DESC, `upvotes` DESC)"
  },
  {
    "name": "idx_flashcards_deck",
    "table": "flashcards",
    "sql": "CREATE INDEX `idx_flashcards_deck` ON `flashcards` (`deck_id`, `sort_order` ASC)"
  },
  {
    "name": "idx_fc_progress_due",
    "table": "flashcard_progress",
    "sql": "CREATE INDEX `idx_fc_progress_due` ON `flashcard_progress` (`user_id`, `next_review_date`(191))"
  },
  {
    "name": "idx_email_logs_created",
    "table": "email_logs",
    "sql": "CREATE INDEX `idx_email_logs_created` ON `email_logs` (`created_at`(191) DESC)"
  },
  {
    "name": "idx_live_battles_window",
    "table": "live_battles",
    "sql": "CREATE INDEX `idx_live_battles_window` ON `live_battles` (`starts_at`(191), `ends_at`(191), `status`(191))"
  },
  {
    "name": "idx_instructor_payouts_user",
    "table": "instructor_payouts",
    "sql": "CREATE INDEX `idx_instructor_payouts_user` ON `instructor_payouts` (`instructor_user_id`, `status`(191), `requested_at`(191) DESC)"
  },
  {
    "name": "idx_login_attempts_lookup",
    "table": "login_attempts",
    "sql": "CREATE INDEX `idx_login_attempts_lookup` ON `login_attempts` (`email`(191), `succeeded`, `attempted_at`(191))"
  },
  {
    "name": "idx_notifications_user_read",
    "table": "notifications",
    "sql": "CREATE INDEX `idx_notifications_user_read` ON `notifications` (`user_id`, `is_read`, `created_at`(191) DESC)"
  },
  {
    "name": "idx_test_attempts_user_test_status",
    "table": "test_attempts",
    "sql": "CREATE INDEX `idx_test_attempts_user_test_status` ON `test_attempts` (`user_id`, `test_id`, `status`(191))"
  },
  {
    "name": "idx_test_results_test_score",
    "table": "test_results",
    "sql": "CREATE INDEX `idx_test_results_test_score` ON `test_results` (`test_id`, `final_score` DESC)"
  },
  {
    "name": "idx_test_results_user_created",
    "table": "test_results",
    "sql": "CREATE INDEX `idx_test_results_user_created` ON `test_results` (`user_id`, `created_at`(191) DESC)"
  },
  {
    "name": "idx_orders_status_created",
    "table": "orders",
    "sql": "CREATE INDEX `idx_orders_status_created` ON `orders` (`status`(191), `created_at`(191) DESC)"
  },
  {
    "name": "idx_order_items_product",
    "table": "order_items",
    "sql": "CREATE INDEX `idx_order_items_product` ON `order_items` (`product_type`(191), `product_id`)"
  },
  {
    "name": "idx_entitlements_lookup",
    "table": "user_product_entitlements",
    "sql": "CREATE INDEX `idx_entitlements_lookup` ON `user_product_entitlements` (`user_id`, `product_type`(191), `product_id`, `status`(191))"
  },
  {
    "name": "idx_course_enrollments_course_status",
    "table": "course_enrollments",
    "sql": "CREATE INDEX `idx_course_enrollments_course_status` ON `course_enrollments` (`course_id`, `status`(191))"
  },
  {
    "name": "idx_community_doubts_status_created",
    "table": "community_doubts",
    "sql": "CREATE INDEX `idx_community_doubts_status_created` ON `community_doubts` (`status`(191), `created_at`(191) DESC)"
  },
  {
    "name": "idx_live_battle_reg_user",
    "table": "live_battle_registrations",
    "sql": "CREATE INDEX `idx_live_battle_reg_user` ON `live_battle_registrations` (`user_id`, `battle_id`)"
  },
  {
    "name": "idx_flashcard_progress_user",
    "table": "flashcard_progress",
    "sql": "CREATE INDEX `idx_flashcard_progress_user` ON `flashcard_progress` (`user_id`, `next_review_date`(191))"
  },
  {
    "name": "idx_test_results_user_test_created",
    "table": "test_results",
    "sql": "CREATE INDEX `idx_test_results_user_test_created` ON `test_results` (`user_id`, `test_id`, `created_at`(191) DESC)"
  },
  {
    "name": "idx_test_results_test_score_time",
    "table": "test_results",
    "sql": "CREATE INDEX `idx_test_results_test_score_time` ON `test_results` (`test_id`, `final_score` DESC, `time_taken_seconds` ASC)"
  },
  {
    "name": "idx_live_battle_registrations_battle",
    "table": "live_battle_registrations",
    "sql": "CREATE INDEX `idx_live_battle_registrations_battle` ON `live_battle_registrations` (`battle_id`, `registered_at`(191) DESC)"
  },
  {
    "name": "idx_study_activity_date_user",
    "table": "student_study_activity",
    "sql": "CREATE INDEX `idx_study_activity_date_user` ON `student_study_activity` (`activity_date`(191) DESC, `user_id`)"
  },
  {
    "name": "idx_doubt_answers_author",
    "table": "community_doubt_answers",
    "sql": "CREATE INDEX `idx_doubt_answers_author` ON `community_doubt_answers` (`author_id`)"
  },
  {
    "name": "idx_user_roles_role_user",
    "table": "user_roles",
    "sql": "CREATE INDEX `idx_user_roles_role_user` ON `user_roles` (`role_id`, `user_id`)"
  },
  {
    "name": "idx_test_questions_test_order",
    "table": "test_questions",
    "sql": "CREATE INDEX `idx_test_questions_test_order` ON `test_questions` (`test_id`, `sort_order`, `id`)"
  }
];

/**
 * Applies the initial MySQL 8/InnoDB schema captured from the Phase 1–7 SQLite
 * schema initializers. DDL is idempotent; index creation is guarded through
 * information_schema because MySQL does not support CREATE INDEX IF NOT EXISTS.
 * Seed/catalogue data is deliberately not migrated here.
 */
export async function applyMySqlSchemaMigration(database: AsyncDatabase): Promise<{ applied: boolean; tables: number; indexes: number }> {
  await database.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      migration_id VARCHAR(191) NOT NULL PRIMARY KEY,
      applied_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  `);
  const applied = await database.query<{ migration_id: string }>(
    'SELECT migration_id FROM schema_migrations WHERE migration_id = ? LIMIT 1',
    [MYSQL_SCHEMA_MIGRATION_ID]
  );
  if (applied.length) return { applied: false, tables: EXPECTED_MYSQL_TABLES.length, indexes: EXPECTED_MYSQL_INDEXES.length };

  for (const sql of tableStatements) await database.execute(sql);
  for (const index of indexStatements) {
    const existing = await database.query<{ total: number | string }>(
      'SELECT COUNT(*) AS total FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?',
      [index.table, index.name]
    );
    if (Number(existing[0]?.total || 0) === 0) await database.execute(index.sql);
  }
  await database.execute('INSERT INTO schema_migrations (migration_id) VALUES (?)', [MYSQL_SCHEMA_MIGRATION_ID]);
  return { applied: true, tables: EXPECTED_MYSQL_TABLES.length, indexes: EXPECTED_MYSQL_INDEXES.length };
}

export async function verifyMySqlSchemaParity(database: AsyncDatabase): Promise<{ missingTables: string[]; missingIndexes: string[]; complete: boolean }> {
  const tables = await database.query<{ table_name: string }>(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
  );
  const indexes = await database.query<{ table_name: string; index_name: string }>(
    'SELECT DISTINCT table_name, index_name FROM information_schema.statistics WHERE table_schema = DATABASE()'
  );
  const tableSet = new Set(tables.map(row => String(row.table_name).toLowerCase()));
  const indexSet = new Set(indexes.map(row => `${String(row.table_name).toLowerCase()}.${String(row.index_name).toLowerCase()}`));
  const missingTables = EXPECTED_MYSQL_TABLES.filter(name => !tableSet.has(name.toLowerCase()));
  const missingIndexes = EXPECTED_MYSQL_INDEXES
    .filter(item => !indexSet.has(`${item.table.toLowerCase()}.${item.name.toLowerCase()}`))
    .map(item => `${item.table}.${item.name}`);
  return { missingTables, missingIndexes, complete: missingTables.length === 0 && missingIndexes.length === 0 };
}
