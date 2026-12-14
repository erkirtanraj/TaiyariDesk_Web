-- ============================================================================
-- TaiyariDesk — Phase 3: Complete LMS & Online Coaching System
-- Additive MySQL 8.0+ / MariaDB 10.6+ Schema (InnoDB, utf8mb4_unicode_ci)
-- Preserves all Phase 1 (users, roles, permissions, exams, subjects)
-- and Phase 2 (tests, questions, attempts) tables without breaking changes.
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Course Categories (dynamic admin-managed taxonomy)
CREATE TABLE IF NOT EXISTS `course_categories` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name_en` VARCHAR(120) NOT NULL,
  `name_hi` VARCHAR(120) NOT NULL,
  `slug` VARCHAR(140) NOT NULL,
  `description_en` TEXT NULL,
  `description_hi` TEXT NULL,
  `display_order` INT UNSIGNED NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_course_categories_slug` (`slug`),
  KEY `idx_course_categories_active_order` (`is_active`, `display_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Courses (bilingual, SEO-ready, Free / Paid / Subscription)
CREATE TABLE IF NOT EXISTS `courses` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category_id` BIGINT UNSIGNED NOT NULL,
  `primary_instructor_id` BIGINT UNSIGNED NULL,
  `title_en` VARCHAR(220) NOT NULL,
  `title_hi` VARCHAR(220) NOT NULL,
  `slug` VARCHAR(240) NOT NULL,
  `short_description_en` TEXT NULL,
  `short_description_hi` TEXT NULL,
  `description_en` LONGTEXT NULL,
  `description_hi` LONGTEXT NULL,
  `thumbnail_url` VARCHAR(500) NULL,
  `banner_url` VARCHAR(500) NULL,
  `course_type` ENUM('free', 'paid', 'subscription') NOT NULL DEFAULT 'free',
  `price_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `discounted_price_inr` DECIMAL(10,2) NULL DEFAULT NULL,
  `duration_label` VARCHAR(80) NULL,
  `language` ENUM('en', 'hi', 'bilingual') NOT NULL DEFAULT 'bilingual',
  `level` ENUM('beginner', 'intermediate', 'advanced', 'foundation', 'target') NOT NULL DEFAULT 'foundation',
  `what_you_learn_json` JSON NULL,
  `prerequisites_json` JSON NULL,
  `features_json` JSON NULL,
  `starts_at` DATE NULL,
  `ends_at` DATE NULL,
  `status` ENUM('draft', 'published', 'archived') NOT NULL DEFAULT 'draft',
  `is_featured` TINYINT(1) NOT NULL DEFAULT 0,
  `seo_title` VARCHAR(160) NULL,
  `seo_description` VARCHAR(320) NULL,
  `seo_keywords` VARCHAR(320) NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_courses_slug` (`slug`),
  KEY `idx_courses_status_featured` (`status`, `is_featured`),
  KEY `idx_courses_category_status` (`category_id`, `status`),
  KEY `idx_courses_instructor` (`primary_instructor_id`),
  CONSTRAINT `fk_courses_category` FOREIGN KEY (`category_id`) REFERENCES `course_categories` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_courses_primary_instructor` FOREIGN KEY (`primary_instructor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Multi-instructor course assignments (enforces CourseScopePolicy)
CREATE TABLE IF NOT EXISTS `course_instructors` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `instructor_id` BIGINT UNSIGNED NOT NULL,
  `role_label` VARCHAR(80) NOT NULL DEFAULT 'Faculty',
  `can_edit_curriculum` TINYINT(1) NOT NULL DEFAULT 1,
  `can_grade_assignments` TINYINT(1) NOT NULL DEFAULT 1,
  `can_manage_live_classes` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_course_instructor` (`course_id`, `instructor_id`),
  KEY `idx_course_instructors_user` (`instructor_id`),
  CONSTRAINT `fk_ci_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ci_user` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4-7. 5-Level Hierarchy: Course -> Course Subjects -> Modules -> Chapters -> Lessons
CREATE TABLE IF NOT EXISTS `course_subjects` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `subject_id` BIGINT UNSIGNED NULL,
  `title_en` VARCHAR(180) NOT NULL,
  `title_hi` VARCHAR(180) NOT NULL,
  `description_en` TEXT NULL,
  `display_order` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_course_subjects_course_order` (`course_id`, `display_order`),
  CONSTRAINT `fk_cs_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `course_modules` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `course_subject_id` BIGINT UNSIGNED NOT NULL,
  `title_en` VARCHAR(180) NOT NULL,
  `title_hi` VARCHAR(180) NOT NULL,
  `summary_en` TEXT NULL,
  `display_order` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_course_modules_subject_order` (`course_subject_id`, `display_order`),
  CONSTRAINT `fk_cm_subject` FOREIGN KEY (`course_subject_id`) REFERENCES `course_subjects` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `course_chapters` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `module_id` BIGINT UNSIGNED NOT NULL,
  `title_en` VARCHAR(180) NOT NULL,
  `title_hi` VARCHAR(180) NOT NULL,
  `display_order` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_course_chapters_module_order` (`module_id`, `display_order`),
  CONSTRAINT `fk_cc_module` FOREIGN KEY (`module_id`) REFERENCES `course_modules` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `lessons` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `chapter_id` BIGINT UNSIGNED NOT NULL,
  `title_en` VARCHAR(220) NOT NULL,
  `title_hi` VARCHAR(220) NOT NULL,
  `lesson_type` ENUM('video', 'youtube', 'pdf', 'text', 'audio', 'external', 'assignment', 'practice_test', 'downloadable') NOT NULL DEFAULT 'video',
  `video_source` ENUM('youtube_unlisted', 'direct_mp4', 'external_embed') NULL,
  `video_url` VARCHAR(500) NULL,
  `audio_url` VARCHAR(500) NULL,
  `external_url` VARCHAR(500) NULL,
  `content_en` LONGTEXT NULL,
  `content_hi` LONGTEXT NULL,
  `linked_test_id` BIGINT UNSIGNED NULL COMMENT 'Reuses Phase 2 CBT tests table',
  `duration_seconds` INT UNSIGNED NOT NULL DEFAULT 0,
  `is_free_preview` TINYINT(1) NOT NULL DEFAULT 0,
  `is_published` TINYINT(1) NOT NULL DEFAULT 1,
  `display_order` INT UNSIGNED NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_lessons_chapter_order` (`chapter_id`, `display_order`),
  KEY `idx_lessons_course_published` (`course_id`, `is_published`),
  KEY `idx_lessons_linked_test` (`linked_test_id`),
  CONSTRAINT `fk_lessons_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_lessons_chapter` FOREIGN KEY (`chapter_id`) REFERENCES `course_chapters` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Protected Course Materials (stored outside public_html in storage/app/private/materials)
CREATE TABLE IF NOT EXISTS `course_materials` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `lesson_id` BIGINT UNSIGNED NULL,
  `title_en` VARCHAR(200) NOT NULL,
  `title_hi` VARCHAR(200) NOT NULL,
  `storage_disk` VARCHAR(40) NOT NULL DEFAULT 'private_materials',
  `storage_path` VARCHAR(255) NOT NULL,
  `original_filename` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(120) NOT NULL,
  `file_size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `is_free_preview` TINYINT(1) NOT NULL DEFAULT 0,
  `uploaded_by` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_materials_course_lesson` (`course_id`, `lesson_id`),
  CONSTRAINT `fk_materials_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_materials_lesson` FOREIGN KEY (`lesson_id`) REFERENCES `lessons` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_materials_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Material Download Audit Logs
CREATE TABLE IF NOT EXISTS `material_download_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `material_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `ip_address` VARCHAR(45) NULL,
  `user_agent` VARCHAR(255) NULL,
  `downloaded_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_mdl_material_user` (`material_id`, `user_id`, `downloaded_at`),
  CONSTRAINT `fk_mdl_material` FOREIGN KEY (`material_id`) REFERENCES `course_materials` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_mdl_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Course Enrollments (reusable by Phase 4 Razorpay verification & Admin grants)
CREATE TABLE IF NOT EXISTS `course_enrollments` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `enrollment_source` ENUM('free_self', 'razorpay_verified', 'subscription', 'admin_manual', 'coupon_100') NOT NULL DEFAULT 'free_self',
  `status` ENUM('active', 'expired', 'suspended', 'cancelled', 'refunded') NOT NULL DEFAULT 'active',
  `payment_order_ref` VARCHAR(120) NULL,
  `enrolled_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` TIMESTAMP NULL DEFAULT NULL,
  `progress_percent` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  `completed_lessons_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `total_lessons_count` INT UNSIGNED NOT NULL DEFAULT 0,
  `last_lesson_id` BIGINT UNSIGNED NULL,
  `last_accessed_at` TIMESTAMP NULL DEFAULT NULL,
  `completed_at` TIMESTAMP NULL DEFAULT NULL,
  `notes` VARCHAR(255) NULL,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_enrollment_user_course` (`user_id`, `course_id`),
  KEY `idx_enrollments_course_status` (`course_id`, `status`),
  KEY `idx_enrollments_user_status` (`user_id`, `status`, `last_accessed_at`),
  CONSTRAINT `fk_enrollments_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_enrollments_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Enrollment Activity Log (audit trail for grants, suspensions, refunds)
CREATE TABLE IF NOT EXISTS `enrollment_activity_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `enrollment_id` BIGINT UNSIGNED NOT NULL,
  `actor_id` BIGINT UNSIGNED NULL,
  `action` VARCHAR(60) NOT NULL,
  `previous_status` VARCHAR(30) NULL,
  `new_status` VARCHAR(30) NULL,
  `reason` VARCHAR(255) NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_eal_enrollment` (`enrollment_id`, `created_at`),
  CONSTRAINT `fk_eal_enrollment` FOREIGN KEY (`enrollment_id`) REFERENCES `course_enrollments` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. Lesson Progress (anti-inflation watch clamping enforced in service layer)
CREATE TABLE IF NOT EXISTS `lesson_progress` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `lesson_id` BIGINT UNSIGNED NOT NULL,
  `watched_seconds` INT UNSIGNED NOT NULL DEFAULT 0,
  `last_position_seconds` INT UNSIGNED NOT NULL DEFAULT 0,
  `is_completed` TINYINT(1) NOT NULL DEFAULT 0,
  `completed_at` TIMESTAMP NULL DEFAULT NULL,
  `last_heartbeat_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_lp_user_lesson` (`user_id`, `lesson_id`),
  KEY `idx_lp_user_course` (`user_id`, `course_id`, `is_completed`),
  CONSTRAINT `fk_lp_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_lp_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_lp_lesson` FOREIGN KEY (`lesson_id`) REFERENCES `lessons` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. Assignments & Submissions
CREATE TABLE IF NOT EXISTS `course_assignments` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `lesson_id` BIGINT UNSIGNED NULL,
  `title_en` VARCHAR(200) NOT NULL,
  `title_hi` VARCHAR(200) NOT NULL,
  `instructions_en` TEXT NULL,
  `instructions_hi` TEXT NULL,
  `max_marks` INT UNSIGNED NOT NULL DEFAULT 100,
  `passing_marks` INT UNSIGNED NOT NULL DEFAULT 40,
  `due_at` TIMESTAMP NULL DEFAULT NULL,
  `allow_late_submission` TINYINT(1) NOT NULL DEFAULT 1,
  `created_by` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_assignments_course_due` (`course_id`, `due_at`),
  CONSTRAINT `fk_ca_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ca_lesson` FOREIGN KEY (`lesson_id`) REFERENCES `lessons` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `assignment_submissions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `assignment_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `submission_text` LONGTEXT NULL,
  `attachment_storage_path` VARCHAR(255) NULL,
  `attachment_original_name` VARCHAR(255) NULL,
  `attachment_mime` VARCHAR(120) NULL,
  `status` ENUM('submitted', 'late_submitted', 'graded', 'resubmission_requested') NOT NULL DEFAULT 'submitted',
  `marks_awarded` DECIMAL(6,2) NULL DEFAULT NULL,
  `feedback_text` TEXT NULL,
  `graded_by` BIGINT UNSIGNED NULL,
  `submitted_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `graded_at` TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_asub_assignment_user` (`assignment_id`, `user_id`),
  KEY `idx_asub_status` (`status`, `submitted_at`),
  CONSTRAINT `fk_asub_assignment` FOREIGN KEY (`assignment_id`) REFERENCES `course_assignments` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_asub_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_asub_grader` FOREIGN KEY (`graded_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. Live Classes & Reminder Dispatch Log (cPanel Cron compatible)
CREATE TABLE IF NOT EXISTS `live_classes` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `instructor_id` BIGINT UNSIGNED NULL,
  `title_en` VARCHAR(200) NOT NULL,
  `title_hi` VARCHAR(200) NOT NULL,
  `description_en` TEXT NULL,
  `platform` ENUM('youtube_live', 'zoom', 'google_meet', 'custom') NOT NULL DEFAULT 'youtube_live',
  `join_url` VARCHAR(500) NOT NULL,
  `recording_url` VARCHAR(500) NULL,
  `scheduled_at` TIMESTAMP NOT NULL,
  `duration_minutes` INT UNSIGNED NOT NULL DEFAULT 60,
  `status` ENUM('scheduled', 'live', 'completed', 'cancelled') NOT NULL DEFAULT 'scheduled',
  `reminder_sent_at` TIMESTAMP NULL DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_live_classes_course_sched` (`course_id`, `scheduled_at`, `status`),
  CONSTRAINT `fk_lc_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_lc_instructor` FOREIGN KEY (`instructor_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 15. Certificates (server-verified eligibility + privacy-safe public verification)
CREATE TABLE IF NOT EXISTS `certificate_templates` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `title_en` VARCHAR(180) NOT NULL,
  `title_hi` VARCHAR(180) NOT NULL,
  `signatory_name` VARCHAR(120) NOT NULL,
  `signatory_title` VARCHAR(120) NOT NULL,
  `accent_hex` VARCHAR(16) NOT NULL DEFAULT '#1E3A8A',
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `certificates` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `certificate_number` VARCHAR(48) NOT NULL,
  `verification_hash` CHAR(64) NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `course_id` BIGINT UNSIGNED NOT NULL,
  `template_id` BIGINT UNSIGNED NULL,
  `recipient_display_name` VARCHAR(140) NOT NULL,
  `course_title_snapshot` VARCHAR(220) NOT NULL,
  `completion_percent_snapshot` DECIMAL(5,2) NOT NULL DEFAULT 100.00,
  `status` ENUM('valid', 'revoked') NOT NULL DEFAULT 'valid',
  `revoked_reason` VARCHAR(255) NULL,
  `issued_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cert_number` (`certificate_number`),
  UNIQUE KEY `uq_cert_user_course` (`user_id`, `course_id`),
  KEY `idx_cert_status` (`status`),
  CONSTRAINT `fk_cert_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cert_course` FOREIGN KEY (`course_id`) REFERENCES `courses` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cert_template` FOREIGN KEY (`template_id`) REFERENCES `certificate_templates` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 16. Additive Permissions & Default LMS Settings
INSERT IGNORE INTO `permissions` (`name`, `slug`, `module_group`) VALUES
  ('Instructor LMS Workspace', 'lms.instructor', 'lms'),
  ('Manage Course Enrollments', 'enrollments.manage', 'lms'),
  ('Manage & Revoke Certificates', 'certificates.manage', 'lms');

INSERT IGNORE INTO `course_categories` (`name_en`, `name_hi`, `slug`, `display_order`, `is_active`) VALUES
  ('SSC Exams', 'SSC परीक्षाएं', 'ssc', 1, 1),
  ('Railway (RRB)', 'रेलवे (RRB)', 'railway', 2, 1),
  ('CTET & JTET', 'CTET और JTET', 'ctet-jtet', 3, 1),
  ('JSSC & JPSC', 'JSSC और JPSC', 'jssc-jpsc', 4, 1),
  ('Banking', 'बैंकिंग', 'banking', 5, 1),
  ('State Government Exams', 'राज्य सरकार परीक्षाएं', 'state-govt', 6, 1),
  ('Police & Defence', 'पुलिस और रक्षा', 'police-defence', 7, 1),
  ('Other Competitive Exams', 'अन्य प्रतियोगी परीक्षाएं', 'other-exams', 8, 1);

INSERT IGNORE INTO `certificate_templates` (`id`, `name`, `title_en`, `title_hi`, `signatory_name`, `signatory_title`, `accent_hex`, `is_default`) VALUES
  (1, 'TaiyariDesk Official Academic Merit', 'Certificate of Course Completion', 'पाठ्यक्रम पूर्णता प्रमाण-पत्र', 'Academic Director, TaiyariDesk', 'TaiyariDesk Examination Board', '#1E3A8A', 1);

SET FOREIGN_KEY_CHECKS = 1;
