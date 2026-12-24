# TaiyariDesk — Phase 3 Completion Report & cPanel Deployment Guide

**Brand:** TaiyariDesk (`Learn • Prepare • Succeed`)  
**Target Stack:** Laravel 11 · PHP 8.2+ · MySQL 8.0+ / MariaDB 10.6+ (InnoDB, `utf8mb4`) · cPanel Shared Hosting  
**Languages:** English & Hindi (Bilingual)

---

## 1. Phase 1 & Phase 2 Repository Audit Summary

- **Preserved without modification:** All Phase 1 authentication, RBAC roles (`super_admin`, `admin`, `content_manager`, `instructor`, `student`, `support`, `moderator`), CMS pages, academic taxonomy, and notifications remain intact.
- **Zero Second Test Engine:** Practice tests embedded inside Phase 3 lessons link via `lessons.linked_test_id` directly to the Phase 2 `tests` table and launch the existing Phase 2 CBT examination engine (`POST /api/cbt/tests/:id/start`).
- **Additive Schema Only:** All 17 Phase 3 MySQL tables (`course_categories` through `certificates`) and 3 additive permissions (`lms.instructor`, `enrollments.manage`, `certificates.manage`) are strictly additive.

---

## 2. Security, Privacy & Honest Architectural Boundaries

1. **Private Study Material Vault (Out of `public_html`):**
   - Configure a dedicated private disk in `config/filesystems.php`:
     ```php
     'private_materials' => [
         'driver' => 'local',
         'root' => storage_path('app/private/materials'),
         'visibility' => 'private',
     ],
     ```
   - Never expose PDFs via `public/storage` symlinks. Every download routes through `ProtectedMaterialController::download`, verifies active enrollment or `is_free_preview`, prevents `..` path traversal, sends `Cache-Control: private, no-store`, and logs into `material_download_logs`.
2. **Payment Bypass Prevention (Phase 4 Razorpay Readiness):**
   - `EnrollmentService::enrollFreeCourse()` strictly blocks `paid` and `subscription` courses.
   - Paid courses can only activate via `EnrollmentService::activateAfterVerifiedPayment()` (server-verified Razorpay HMAC webhook/signature in Phase 4) or explicit Administrator grant. Client redirect URLs never activate access.
3. **Instructor Scope Isolation:**
   - `CourseScopePolicy` restricts instructors exclusively to courses assigned via `course_instructors` or `primary_instructor_id`. Global LMS settings, unassigned courses, and financial admin views return HTTP `403`.
4. **Honest Video & Shared-Hosting Disclosures:**
   - **YouTube Unlisted Videos:** Embedded using `https://www.youtube-nocookie.com/embed/...` for privacy-enhanced classroom playback. This does **not** provide hardware DRM (Widevine/FairPlay) and cannot prevent determined screen capture or URL extraction.
   - **cPanel Shared Hosting Scale:** The database schema is indexed for 100,000+ registered student rows (`course_enrollments`, `lesson_progress`, `material_download_logs`), but standard shared hosting cannot sustain 100,000 simultaneous concurrent video or live-class connections; video bandwidth is offloaded to YouTube/CDN and live classes run on YouTube Live / Zoom / Google Meet.
5. **Privacy-Safe Certificate Verification:**
   - Public verification (`GET /api/certificates/verify/{certificate_number}`) reveals only validity status, recipient display name, course title, issue date, and completion snapshot—never exposing student email, phone number, or internal user IDs.

---

## 3. Git Branching Workflow (`feature/phase-3-lms`)

When deploying into your production Git repository on cPanel / GitHub:

```bash
git checkout main
git pull origin main
git checkout -b feature/phase-3-lms
# Copy database_phase3.sql, migrations, EnrollmentService, ProtectedMaterialController, CourseScopePolicy
git status
git add .
git commit -m "feat(lms): add Phase 3 LMS courses, 5-level hierarchy, protected PDF vault, and certificates"
git push -u origin feature/phase-3-lms
```

---

## 4. cPanel Shared Hosting Deployment, Cron & Rollback Runbook

### Pre-Deployment Backup
1. In **cPanel → phpMyAdmin** (or SSH), export a full SQL backup before running Phase 3 migrations:
   ```bash
   mysqldump -u DB_USER -p DB_NAME > ~/backups/taiyaridesk_pre_phase3_$(date +%F_%H%M).sql
   ```
2. Archive existing Laravel codebase (`tar -czf ~/backups/app_pre_phase3.tar.gz ~/taiyaridesk_app`).

### Deployment Steps
1. Upload/pull `feature/phase-3-lms` into `~/taiyaridesk_app` (keep `public/` mapped to `public_html/`).
2. Create private directories outside `public_html` with `0750` permissions:
   ```bash
   mkdir -p ~/taiyaridesk_app/storage/app/private/materials ~/taiyaridesk_app/storage/app/private/assignments
   chmod 750 ~/taiyaridesk_app/storage/app/private/materials ~/taiyaridesk_app/storage/app/private/assignments
   ```
3. Apply the additive database migration (SSH or phpMyAdmin):
   - Via SSH: `php artisan migrate --force`
   - Or via phpMyAdmin: import `database/database_phase3.sql`.
4. Rebuild Laravel production caches:
   ```bash
   php artisan config:cache
   php artisan route:cache
   php artisan view:cache
   ```

### cPanel Cron Jobs (Live Class Reminders & Queue)
Add a single Laravel scheduler cron job in **cPanel → Cron Jobs** (every minute):
```cron
* * * * * /usr/local/bin/php /home/CPANEL_USER/taiyaridesk_app/artisan schedule:run >> /dev/null 2>&1
```
Schedule a 15-minute live-class reminder command in `routes/console.php` that emails enrolled students for upcoming `live_classes` where `reminder_sent_at IS NULL` and `scheduled_at <= NOW() + INTERVAL 30 MINUTE`.

### Safe Rollback Procedure
If any post-deployment issue occurs:
1. Switch back to the previous release commit (`git checkout main`).
2. Roll back only the Phase 3 migration (`php artisan migrate:rollback --step=1`), or restore `~/backups/taiyaridesk_pre_phase3_*.sql` to preserve 100% of Phase 1 and Phase 2 data.
3. Clear caches (`php artisan optimize:clear`).


## Master LMS Upgrade Schema & Route Sync Notes
- **Subjects (`subjects`)**: added `subject_code`, `icon_name`, `image_url`, plus many-to-many pivot table `course_subject_links(course_id, subject_id)`.
- **Courses & Hierarchy (`courses`, `course_subjects`, `course_modules`, `course_chapters`, `lessons`)**: added `course_code`, `banner_url`, `course_format`, `validity_days`, `enrollment_capacity`, `scheduled_publish_at`, `drip_release_at`, `allow_download`, `notes_en`, `notes_hi`; supports all 10 lesson types including `live` and `downloadable`.
- **Engagement Tables**: added `course_reviews`, `course_announcements`, `student_bookmarks`, and `course_questions` (student Q&A with instructor replies).
- **SEO & Public Preview**: added `/api/public/subjects`, `/api/public/subjects/:slug`, `/api/public/courses/:slug/preview/:lessonId`, `/api/public/sitemap.xml`, `/robots.txt`, and `?preview=1` sample PDF gating on protected vault downloads.
