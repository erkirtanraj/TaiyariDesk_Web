-- =============================================================================
-- TaiyariDesk Phase 2: Online Examination & CBT Test Series Engine
-- Authoritative MySQL 8.0+ / MariaDB 10.6+ InnoDB (utf8mb4) Upgrade Script
-- Compatible with cPanel Shared Hosting (No Redis/MongoDB/Docker required)
-- =============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `scoring_rule_versions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `version_code` VARCHAR(40) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_scoring_rule_version_code` (`version_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `scoring_rule_versions` (`id`, `version_code`, `description`)
VALUES (1, 'v1.0-cbt-standard', 'Exact match for MCQ/TF/AR/Match/Passage, unordered set for multi_mcq, 0.001 numeric tolerance, per-question negative marks.');

CREATE TABLE IF NOT EXISTS `questions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category_id` BIGINT UNSIGNED NOT NULL,
  `exam_id` BIGINT UNSIGNED NOT NULL,
  `subject_id` BIGINT UNSIGNED NOT NULL,
  `topic_id` BIGINT UNSIGNED NULL,
  `chapter_name` VARCHAR(160) NOT NULL DEFAULT '',
  `question_type` ENUM('single_mcq','multi_mcq','true_false','numerical','assertion_reason','match','passage') NOT NULL DEFAULT 'single_mcq',
  `question_en` TEXT NOT NULL,
  `question_hi` TEXT NOT NULL,
  `passage_en` TEXT NULL,
  `passage_hi` TEXT NULL,
  `question_image_url` VARCHAR(512) NULL,
  `solution_image_url` VARCHAR(512) NULL,
  `option_a_en` TEXT NULL,
  `option_a_hi` TEXT NULL,
  `option_b_en` TEXT NULL,
  `option_b_hi` TEXT NULL,
  `option_c_en` TEXT NULL,
  `option_c_hi` TEXT NULL,
  `option_d_en` TEXT NULL,
  `option_d_hi` TEXT NULL,
  `correct_answer` VARCHAR(200) NOT NULL,
  `explanation_en` TEXT NULL,
  `explanation_hi` TEXT NULL,
  `difficulty` ENUM('Easy','Medium','Hard') NOT NULL DEFAULT 'Medium',
  `marks` DECIMAL(6,2) NOT NULL DEFAULT 2.00,
  `negative_marks` DECIMAL(6,2) NOT NULL DEFAULT 0.50,
  `language` ENUM('en','hi','bilingual') NOT NULL DEFAULT 'bilingual',
  `tags` VARCHAR(255) NOT NULL DEFAULT '',
  `status` ENUM('draft','review','approved','rejected','archived') NOT NULL DEFAULT 'review',
  `content_hash` CHAR(64) NOT NULL,
  `version_number` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_by` BIGINT UNSIGNED NULL,
  `approved_by` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_questions_content_hash` (`content_hash`),
  KEY `idx_questions_filter` (`exam_id`, `subject_id`, `status`, `difficulty`),
  KEY `idx_questions_type` (`question_type`, `status`),
  CONSTRAINT `fk_questions_exam` FOREIGN KEY (`exam_id`) REFERENCES `exams` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_questions_subject` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `question_versions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `question_id` BIGINT UNSIGNED NOT NULL,
  `version_number` INT UNSIGNED NOT NULL,
  `snapshot_json` JSON NOT NULL,
  `changed_by_email` VARCHAR(191) NOT NULL,
  `change_note` VARCHAR(255) NOT NULL DEFAULT '',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_qv_question` (`question_id`, `version_number`),
  CONSTRAINT `fk_qv_question` FOREIGN KEY (`question_id`) REFERENCES `questions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `question_import_batches` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `actor_user_id` BIGINT UNSIGNED NULL,
  `actor_email` VARCHAR(191) NOT NULL,
  `file_name` VARCHAR(191) NOT NULL,
  `total_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `imported_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `failed_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `duplicate_rows` INT UNSIGNED NOT NULL DEFAULT 0,
  `status` ENUM('completed','rolled_back','failed') NOT NULL DEFAULT 'completed',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_qib_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `question_import_errors` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `batch_id` BIGINT UNSIGNED NOT NULL,
  `row_number` INT UNSIGNED NOT NULL,
  `field_name` VARCHAR(64) NOT NULL,
  `error_message` VARCHAR(255) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_qie_batch` (`batch_id`),
  CONSTRAINT `fk_qie_batch` FOREIGN KEY (`batch_id`) REFERENCES `question_import_batches` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test_series` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category_id` BIGINT UNSIGNED NOT NULL,
  `exam_id` BIGINT UNSIGNED NOT NULL,
  `slug` VARCHAR(160) NOT NULL,
  `title_en` VARCHAR(191) NOT NULL,
  `title_hi` VARCHAR(191) NOT NULL,
  `description_en` TEXT NULL,
  `description_hi` TEXT NULL,
  `thumbnail_url` VARCHAR(512) NULL,
  `language` ENUM('en','hi','bilingual') NOT NULL DEFAULT 'bilingual',
  `is_paid` TINYINT(1) NOT NULL DEFAULT 0,
  `price_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `discount_price_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `starts_at` TIMESTAMP NULL,
  `ends_at` TIMESTAMP NULL,
  `status` ENUM('draft','published','archived') NOT NULL DEFAULT 'published',
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_test_series_slug` (`slug`),
  KEY `idx_ts_category_status` (`category_id`, `status`, `sort_order`),
  CONSTRAINT `fk_ts_exam` FOREIGN KEY (`exam_id`) REFERENCES `exams` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `tests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_series_id` BIGINT UNSIGNED NULL,
  `exam_id` BIGINT UNSIGNED NOT NULL,
  `scoring_rule_version_id` BIGINT UNSIGNED NOT NULL DEFAULT 1,
  `slug` VARCHAR(160) NOT NULL,
  `title_en` VARCHAR(191) NOT NULL,
  `title_hi` VARCHAR(191) NOT NULL,
  `instructions_en` TEXT NULL,
  `instructions_hi` TEXT NULL,
  `test_type` ENUM('full_mock','sectional','subject','chapter','topic','daily','pyq','live') NOT NULL DEFAULT 'full_mock',
  `duration_seconds` INT UNSIGNED NOT NULL DEFAULT 900,
  `total_marks` DECIMAL(8,2) NOT NULL DEFAULT 100.00,
  `passing_marks` DECIMAL(8,2) NOT NULL DEFAULT 40.00,
  `negative_marking` TINYINT(1) NOT NULL DEFAULT 1,
  `randomize_questions` TINYINT(1) NOT NULL DEFAULT 0,
  `randomize_options` TINYINT(1) NOT NULL DEFAULT 0,
  `attempt_limit` INT UNSIGNED NOT NULL DEFAULT 5,
  `language_mode` ENUM('en','hi','bilingual') NOT NULL DEFAULT 'bilingual',
  `is_free` TINYINT(1) NOT NULL DEFAULT 1,
  `is_published` TINYINT(1) NOT NULL DEFAULT 0,
  `show_explanations` TINYINT(1) NOT NULL DEFAULT 1,
  `leaderboard_public` TINYINT(1) NOT NULL DEFAULT 1,
  `leaderboard_finalized` TINYINT(1) NOT NULL DEFAULT 0,
  `starts_at` TIMESTAMP NULL,
  `ends_at` TIMESTAMP NULL,
  `result_release_at` TIMESTAMP NULL,
  `answer_key_release_at` TIMESTAMP NULL,
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tests_slug` (`slug`),
  KEY `idx_tests_series_pub` (`test_series_id`, `is_published`, `sort_order`),
  KEY `idx_tests_free_pub` (`is_free`, `is_published`),
  CONSTRAINT `fk_tests_series` FOREIGN KEY (`test_series_id`) REFERENCES `test_series` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_tests_exam` FOREIGN KEY (`exam_id`) REFERENCES `exams` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test_sections` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` BIGINT UNSIGNED NOT NULL,
  `name_en` VARCHAR(120) NOT NULL,
  `name_hi` VARCHAR(120) NOT NULL,
  `section_duration_seconds` INT UNSIGNED NULL,
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  KEY `idx_tsec_test` (`test_id`, `sort_order`),
  CONSTRAINT `fk_tsec_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test_questions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` BIGINT UNSIGNED NOT NULL,
  `section_id` BIGINT UNSIGNED NULL,
  `question_id` BIGINT UNSIGNED NOT NULL,
  `sort_order` INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tq_test_question` (`test_id`, `question_id`),
  KEY `idx_tq_order` (`test_id`, `sort_order`),
  CONSTRAINT `fk_tq_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tq_question` FOREIGN KEY (`question_id`) REFERENCES `questions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test_attempts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `scoring_rule_version_id` BIGINT UNSIGNED NOT NULL DEFAULT 1,
  `attempt_number` INT UNSIGNED NOT NULL DEFAULT 1,
  `started_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `server_deadline_at` TIMESTAMP NOT NULL,
  `submitted_at` TIMESTAMP NULL,
  `time_taken_seconds` INT UNSIGNED NULL,
  `status` ENUM('in_progress','submitted','auto_submitted') NOT NULL DEFAULT 'in_progress',
  `question_order_json` JSON NOT NULL,
  `idempotency_key` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_attempts_idempotency` (`idempotency_key`),
  KEY `idx_attempts_user_test` (`user_id`, `test_id`, `status`),
  KEY `idx_attempts_deadline` (`status`, `server_deadline_at`),
  CONSTRAINT `fk_attempts_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_attempts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test_attempt_answers` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `attempt_id` BIGINT UNSIGNED NOT NULL,
  `question_id` BIGINT UNSIGNED NOT NULL,
  `selected_answer` VARCHAR(200) NULL,
  `palette_status` ENUM('not_answered','answered','marked_review','answered_marked') NOT NULL DEFAULT 'not_answered',
  `time_spent_seconds` INT UNSIGNED NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_taa_attempt_question` (`attempt_id`, `question_id`),
  CONSTRAINT `fk_taa_attempt` FOREIGN KEY (`attempt_id`) REFERENCES `test_attempts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_taa_question` FOREIGN KEY (`question_id`) REFERENCES `questions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `test_results` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `attempt_id` BIGINT UNSIGNED NOT NULL,
  `test_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `scoring_rule_version_id` BIGINT UNSIGNED NOT NULL DEFAULT 1,
  `total_questions` INT UNSIGNED NOT NULL,
  `attempted_questions` INT UNSIGNED NOT NULL,
  `correct_answers` INT UNSIGNED NOT NULL,
  `incorrect_answers` INT UNSIGNED NOT NULL,
  `unattempted_questions` INT UNSIGNED NOT NULL,
  `positive_marks` DECIMAL(8,2) NOT NULL,
  `negative_marks` DECIMAL(8,2) NOT NULL,
  `final_score` DECIMAL(8,2) NOT NULL,
  `max_marks` DECIMAL(8,2) NOT NULL,
  `accuracy` DECIMAL(5,2) NOT NULL,
  `time_taken_seconds` INT UNSIGNED NOT NULL,
  `passed` TINYINT(1) NOT NULL DEFAULT 0,
  `subject_breakdown_json` JSON NOT NULL,
  `section_breakdown_json` JSON NOT NULL,
  `strong_subjects_json` JSON NOT NULL,
  `weak_subjects_json` JSON NOT NULL,
  `question_results_json` JSON NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_results_attempt` (`attempt_id`),
  KEY `idx_results_test_rank` (`test_id`, `final_score` DESC, `accuracy` DESC, `time_taken_seconds` ASC),
  KEY `idx_results_user` (`user_id`, `created_at` DESC),
  CONSTRAINT `fk_results_attempt` FOREIGN KEY (`attempt_id`) REFERENCES `test_attempts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `leaderboard_entries` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` BIGINT UNSIGNED NOT NULL,
  `attempt_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `final_score` DECIMAL(8,2) NOT NULL,
  `accuracy` DECIMAL(5,2) NOT NULL,
  `time_taken_seconds` INT UNSIGNED NOT NULL,
  `rank_position` INT UNSIGNED NOT NULL,
  `percentile` DECIMAL(5,2) NOT NULL,
  `is_final` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_lb_test_user` (`test_id`, `user_id`),
  KEY `idx_lb_test_rank` (`test_id`, `rank_position`),
  CONSTRAINT `fk_lb_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_lb_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
