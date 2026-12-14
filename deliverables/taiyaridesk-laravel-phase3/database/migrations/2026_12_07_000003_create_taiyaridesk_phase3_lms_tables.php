<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('course_categories')) {
            Schema::create('course_categories', function (Blueprint $table) {
                $table->id();
                $table->string('name_en', 120);
                $table->string('name_hi', 120);
                $table->string('slug', 140)->unique();
                $table->text('description_en')->nullable();
                $table->text('description_hi')->nullable();
                $table->unsignedInteger('display_order')->default(0);
                $table->boolean('is_active')->default(true);
                $table->timestamps();
                $table->index(['is_active', 'display_order']);
            });
        }

        if (!Schema::hasTable('courses')) {
            Schema::create('courses', function (Blueprint $table) {
                $table->id();
                $table->foreignId('category_id')->constrained('course_categories')->restrictOnDelete();
                $table->foreignId('primary_instructor_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('title_en', 220);
                $table->string('title_hi', 220);
                $table->string('slug', 240)->unique();
                $table->text('short_description_en')->nullable();
                $table->text('short_description_hi')->nullable();
                $table->longText('description_en')->nullable();
                $table->longText('description_hi')->nullable();
                $table->string('thumbnail_url', 500)->nullable();
                $table->string('banner_url', 500)->nullable();
                $table->enum('course_type', ['free', 'paid', 'subscription'])->default('free');
                $table->decimal('price_inr', 10, 2)->default(0);
                $table->decimal('discounted_price_inr', 10, 2)->nullable();
                $table->string('duration_label', 80)->nullable();
                $table->enum('language', ['en', 'hi', 'bilingual'])->default('bilingual');
                $table->enum('level', ['beginner', 'intermediate', 'advanced', 'foundation', 'target'])->default('foundation');
                $table->json('what_you_learn_json')->nullable();
                $table->json('prerequisites_json')->nullable();
                $table->json('features_json')->nullable();
                $table->date('starts_at')->nullable();
                $table->date('ends_at')->nullable();
                $table->enum('status', ['draft', 'published', 'archived'])->default('draft');
                $table->boolean('is_featured')->default(false);
                $table->string('seo_title', 160)->nullable();
                $table->string('seo_description', 320)->nullable();
                $table->string('seo_keywords', 320)->nullable();
                $table->timestamps();
                $table->index(['status', 'is_featured']);
                $table->index(['category_id', 'status']);
            });
        }

        if (!Schema::hasTable('course_instructors')) {
            Schema::create('course_instructors', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('instructor_id')->constrained('users')->cascadeOnDelete();
                $table->string('role_label', 80)->default('Faculty');
                $table->boolean('can_edit_curriculum')->default(true);
                $table->boolean('can_grade_assignments')->default(true);
                $table->boolean('can_manage_live_classes')->default(true);
                $table->timestamp('created_at')->useCurrent();
                $table->unique(['course_id', 'instructor_id']);
            });
        }

        if (!Schema::hasTable('course_subjects')) {
            Schema::create('course_subjects', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->unsignedBigInteger('subject_id')->nullable();
                $table->string('title_en', 180);
                $table->string('title_hi', 180);
                $table->text('description_en')->nullable();
                $table->unsignedInteger('display_order')->default(0);
                $table->timestamps();
                $table->index(['course_id', 'display_order']);
            });
        }

        if (!Schema::hasTable('course_modules')) {
            Schema::create('course_modules', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_subject_id')->constrained('course_subjects')->cascadeOnDelete();
                $table->string('title_en', 180);
                $table->string('title_hi', 180);
                $table->text('summary_en')->nullable();
                $table->unsignedInteger('display_order')->default(0);
                $table->timestamps();
                $table->index(['course_subject_id', 'display_order']);
            });
        }

        if (!Schema::hasTable('course_chapters')) {
            Schema::create('course_chapters', function (Blueprint $table) {
                $table->id();
                $table->foreignId('module_id')->constrained('course_modules')->cascadeOnDelete();
                $table->string('title_en', 180);
                $table->string('title_hi', 180);
                $table->unsignedInteger('display_order')->default(0);
                $table->timestamps();
                $table->index(['module_id', 'display_order']);
            });
        }

        if (!Schema::hasTable('lessons')) {
            Schema::create('lessons', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('chapter_id')->constrained('course_chapters')->cascadeOnDelete();
                $table->string('title_en', 220);
                $table->string('title_hi', 220);
                $table->enum('lesson_type', [
                    'video', 'youtube', 'pdf', 'text', 'audio',
                    'external', 'assignment', 'practice_test', 'downloadable'
                ])->default('video');
                $table->enum('video_source', ['youtube_unlisted', 'direct_mp4', 'external_embed'])->nullable();
                $table->string('video_url', 500)->nullable();
                $table->string('audio_url', 500)->nullable();
                $table->string('external_url', 500)->nullable();
                $table->longText('content_en')->nullable();
                $table->longText('content_hi')->nullable();
                $table->unsignedBigInteger('linked_test_id')->nullable()->index();
                $table->unsignedInteger('duration_seconds')->default(0);
                $table->boolean('is_free_preview')->default(false);
                $table->boolean('is_published')->default(true);
                $table->unsignedInteger('display_order')->default(0);
                $table->timestamps();
                $table->index(['chapter_id', 'display_order']);
                $table->index(['course_id', 'is_published']);
            });
        }

        if (!Schema::hasTable('course_materials')) {
            Schema::create('course_materials', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('lesson_id')->nullable()->constrained('lessons')->nullOnDelete();
                $table->string('title_en', 200);
                $table->string('title_hi', 200);
                $table->string('storage_disk', 40)->default('private_materials');
                $table->string('storage_path', 255);
                $table->string('original_filename', 255);
                $table->string('mime_type', 120);
                $table->unsignedBigInteger('file_size_bytes')->default(0);
                $table->boolean('is_free_preview')->default(false);
                $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('created_at')->useCurrent();
                $table->index(['course_id', 'lesson_id']);
            });
        }

        if (!Schema::hasTable('material_download_logs')) {
            Schema::create('material_download_logs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('material_id')->constrained('course_materials')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->string('ip_address', 45)->nullable();
                $table->string('user_agent', 255)->nullable();
                $table->timestamp('downloaded_at')->useCurrent();
                $table->index(['material_id', 'user_id', 'downloaded_at']);
            });
        }

        if (!Schema::hasTable('course_enrollments')) {
            Schema::create('course_enrollments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->enum('enrollment_source', ['free_self', 'razorpay_verified', 'subscription', 'admin_manual', 'coupon_100'])->default('free_self');
                $table->enum('status', ['active', 'expired', 'suspended', 'cancelled', 'refunded'])->default('active');
                $table->string('payment_order_ref', 120)->nullable();
                $table->timestamp('enrolled_at')->useCurrent();
                $table->timestamp('expires_at')->nullable();
                $table->decimal('progress_percent', 5, 2)->default(0);
                $table->unsignedInteger('completed_lessons_count')->default(0);
                $table->unsignedInteger('total_lessons_count')->default(0);
                $table->unsignedBigInteger('last_lesson_id')->nullable();
                $table->timestamp('last_accessed_at')->nullable();
                $table->timestamp('completed_at')->nullable();
                $table->string('notes', 255)->nullable();
                $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();
                $table->unique(['user_id', 'course_id']);
                $table->index(['course_id', 'status']);
                $table->index(['user_id', 'status', 'last_accessed_at']);
            });
        }

        if (!Schema::hasTable('enrollment_activity_logs')) {
            Schema::create('enrollment_activity_logs', function (Blueprint $table) {
                $table->id();
                $table->foreignId('enrollment_id')->constrained('course_enrollments')->cascadeOnDelete();
                $table->unsignedBigInteger('actor_id')->nullable();
                $table->string('action', 60);
                $table->string('previous_status', 30)->nullable();
                $table->string('new_status', 30)->nullable();
                $table->string('reason', 255)->nullable();
                $table->timestamp('created_at')->useCurrent();
                $table->index(['enrollment_id', 'created_at']);
            });
        }

        if (!Schema::hasTable('lesson_progress')) {
            Schema::create('lesson_progress', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('lesson_id')->constrained('lessons')->cascadeOnDelete();
                $table->unsignedInteger('watched_seconds')->default(0);
                $table->unsignedInteger('last_position_seconds')->default(0);
                $table->boolean('is_completed')->default(false);
                $table->timestamp('completed_at')->nullable();
                $table->timestamp('last_heartbeat_at')->useCurrent();
                $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();
                $table->unique(['user_id', 'lesson_id']);
                $table->index(['user_id', 'course_id', 'is_completed']);
            });
        }

        if (!Schema::hasTable('course_assignments')) {
            Schema::create('course_assignments', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('lesson_id')->nullable()->constrained('lessons')->nullOnDelete();
                $table->string('title_en', 200);
                $table->string('title_hi', 200);
                $table->text('instructions_en')->nullable();
                $table->text('instructions_hi')->nullable();
                $table->unsignedInteger('max_marks')->default(100);
                $table->unsignedInteger('passing_marks')->default(40);
                $table->timestamp('due_at')->nullable();
                $table->boolean('allow_late_submission')->default(true);
                $table->unsignedBigInteger('created_by')->nullable();
                $table->timestamp('created_at')->useCurrent();
                $table->index(['course_id', 'due_at']);
            });
        }

        if (!Schema::hasTable('assignment_submissions')) {
            Schema::create('assignment_submissions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('assignment_id')->constrained('course_assignments')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->longText('submission_text')->nullable();
                $table->string('attachment_storage_path', 255)->nullable();
                $table->string('attachment_original_name', 255)->nullable();
                $table->string('attachment_mime', 120)->nullable();
                $table->enum('status', ['submitted', 'late_submitted', 'graded', 'resubmission_requested'])->default('submitted');
                $table->decimal('marks_awarded', 6, 2)->nullable();
                $table->text('feedback_text')->nullable();
                $table->foreignId('graded_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('submitted_at')->useCurrent();
                $table->timestamp('graded_at')->nullable();
                $table->index(['assignment_id', 'user_id']);
                $table->index(['status', 'submitted_at']);
            });
        }

        if (!Schema::hasTable('live_classes')) {
            Schema::create('live_classes', function (Blueprint $table) {
                $table->id();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('instructor_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('title_en', 200);
                $table->string('title_hi', 200);
                $table->text('description_en')->nullable();
                $table->enum('platform', ['youtube_live', 'zoom', 'google_meet', 'custom'])->default('youtube_live');
                $table->string('join_url', 500);
                $table->string('recording_url', 500)->nullable();
                $table->timestamp('scheduled_at');
                $table->unsignedInteger('duration_minutes')->default(60);
                $table->enum('status', ['scheduled', 'live', 'completed', 'cancelled'])->default('scheduled');
                $table->timestamp('reminder_sent_at')->nullable();
                $table->timestamp('created_at')->useCurrent();
                $table->index(['course_id', 'scheduled_at', 'status']);
            });
        }

        if (!Schema::hasTable('certificate_templates')) {
            Schema::create('certificate_templates', function (Blueprint $table) {
                $table->id();
                $table->string('name', 120);
                $table->string('title_en', 180);
                $table->string('title_hi', 180);
                $table->string('signatory_name', 120);
                $table->string('signatory_title', 120);
                $table->string('accent_hex', 16)->default('#1E3A8A');
                $table->boolean('is_default')->default(false);
                $table->timestamp('created_at')->useCurrent();
            });
        }

        if (!Schema::hasTable('certificates')) {
            Schema::create('certificates', function (Blueprint $table) {
                $table->id();
                $table->string('certificate_number', 48)->unique();
                $table->char('verification_hash', 64);
                $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('course_id')->constrained('courses')->cascadeOnDelete();
                $table->foreignId('template_id')->nullable()->constrained('certificate_templates')->nullOnDelete();
                $table->string('recipient_display_name', 140);
                $table->string('course_title_snapshot', 220);
                $table->decimal('completion_percent_snapshot', 5, 2)->default(100);
                $table->enum('status', ['valid', 'revoked'])->default('valid');
                $table->string('revoked_reason', 255)->nullable();
                $table->timestamp('issued_at')->useCurrent();
                $table->unique(['user_id', 'course_id']);
                $table->index(['status']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('certificates');
        Schema::dropIfExists('certificate_templates');
        Schema::dropIfExists('live_classes');
        Schema::dropIfExists('assignment_submissions');
        Schema::dropIfExists('course_assignments');
        Schema::dropIfExists('lesson_progress');
        Schema::dropIfExists('enrollment_activity_logs');
        Schema::dropIfExists('course_enrollments');
        Schema::dropIfExists('material_download_logs');
        Schema::dropIfExists('course_materials');
        Schema::dropIfExists('lessons');
        Schema::dropIfExists('course_chapters');
        Schema::dropIfExists('course_modules');
        Schema::dropIfExists('course_subjects');
        Schema::dropIfExists('course_instructors');
        Schema::dropIfExists('courses');
        Schema::dropIfExists('course_categories');
    }
};
