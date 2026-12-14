<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('scoring_rule_versions', function (Blueprint $table) {
            $table->id();
            $table->string('version_code', 40)->unique();
            $table->string('description');
            $table->timestamps();
        });

        Schema::create('questions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('category_id')->constrained('exam_categories')->cascadeOnDelete();
            $table->foreignId('exam_id')->constrained('exams')->cascadeOnDelete();
            $table->foreignId('subject_id')->constrained('subjects')->cascadeOnDelete();
            $table->foreignId('topic_id')->nullable()->constrained('topics')->nullOnDelete();
            $table->string('chapter_name', 160)->default('');
            $table->enum('question_type', [
                'single_mcq', 'multi_mcq', 'true_false', 'numerical', 'assertion_reason', 'match', 'passage',
            ])->default('single_mcq');
            $table->text('question_en');
            $table->text('question_hi');
            $table->text('passage_en')->nullable();
            $table->text('passage_hi')->nullable();
            $table->string('question_image_url', 512)->nullable();
            $table->string('solution_image_url', 512)->nullable();
            $table->text('option_a_en')->nullable();
            $table->text('option_a_hi')->nullable();
            $table->text('option_b_en')->nullable();
            $table->text('option_b_hi')->nullable();
            $table->text('option_c_en')->nullable();
            $table->text('option_c_hi')->nullable();
            $table->text('option_d_en')->nullable();
            $table->text('option_d_hi')->nullable();
            $table->string('correct_answer', 200);
            $table->text('explanation_en')->nullable();
            $table->text('explanation_hi')->nullable();
            $table->enum('difficulty', ['Easy', 'Medium', 'Hard'])->default('Medium');
            $table->decimal('marks', 6, 2)->default(2.00);
            $table->decimal('negative_marks', 6, 2)->default(0.50);
            $table->enum('language', ['en', 'hi', 'bilingual'])->default('bilingual');
            $table->string('tags')->default('');
            $table->enum('status', ['draft', 'review', 'approved', 'rejected', 'archived'])->default('review');
            $table->char('content_hash', 64)->unique();
            $table->unsignedInteger('version_number')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['exam_id', 'subject_id', 'status', 'difficulty'], 'idx_questions_filter');
        });

        Schema::create('question_versions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('question_id')->constrained('questions')->cascadeOnDelete();
            $table->unsignedInteger('version_number');
            $table->json('snapshot_json');
            $table->string('changed_by_email');
            $table->string('change_note')->default('');
            $table->timestamp('created_at')->useCurrent();
        });

        Schema::create('question_import_batches', function (Blueprint $table) {
            $table->id();
            $table->foreignId('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('actor_email');
            $table->string('file_name');
            $table->unsignedInteger('total_rows')->default(0);
            $table->unsignedInteger('imported_rows')->default(0);
            $table->unsignedInteger('failed_rows')->default(0);
            $table->unsignedInteger('duplicate_rows')->default(0);
            $table->enum('status', ['completed', 'rolled_back', 'failed'])->default('completed');
            $table->timestamp('created_at')->useCurrent();
        });

        Schema::create('question_import_errors', function (Blueprint $table) {
            $table->id();
            $table->foreignId('batch_id')->constrained('question_import_batches')->cascadeOnDelete();
            $table->unsignedInteger('row_number');
            $table->string('field_name', 64);
            $table->string('error_message');
        });

        Schema::create('test_series', function (Blueprint $table) {
            $table->id();
            $table->foreignId('category_id')->constrained('exam_categories')->cascadeOnDelete();
            $table->foreignId('exam_id')->constrained('exams')->cascadeOnDelete();
            $table->string('slug', 160)->unique();
            $table->string('title_en');
            $table->string('title_hi');
            $table->text('description_en')->nullable();
            $table->text('description_hi')->nullable();
            $table->string('thumbnail_url', 512)->nullable();
            $table->enum('language', ['en', 'hi', 'bilingual'])->default('bilingual');
            $table->boolean('is_paid')->default(false);
            $table->decimal('price_inr', 10, 2)->default(0);
            $table->decimal('discount_price_inr', 10, 2)->default(0);
            $table->timestamp('starts_at')->nullable();
            $table->timestamp('ends_at')->nullable();
            $table->enum('status', ['draft', 'published', 'archived'])->default('published');
            $table->unsignedInteger('sort_order')->default(1);
            $table->timestamps();
        });

        Schema::create('tests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('test_series_id')->nullable()->constrained('test_series')->nullOnDelete();
            $table->foreignId('exam_id')->constrained('exams')->cascadeOnDelete();
            $table->foreignId('scoring_rule_version_id')->default(1)->constrained('scoring_rule_versions');
            $table->string('slug', 160)->unique();
            $table->string('title_en');
            $table->string('title_hi');
            $table->text('instructions_en')->nullable();
            $table->text('instructions_hi')->nullable();
            $table->enum('test_type', ['full_mock', 'sectional', 'subject', 'chapter', 'topic', 'daily', 'pyq', 'live'])->default('full_mock');
            $table->unsignedInteger('duration_seconds')->default(900);
            $table->decimal('total_marks', 8, 2)->default(100);
            $table->decimal('passing_marks', 8, 2)->default(40);
            $table->boolean('negative_marking')->default(true);
            $table->boolean('randomize_questions')->default(false);
            $table->boolean('randomize_options')->default(false);
            $table->unsignedInteger('attempt_limit')->default(5);
            $table->enum('language_mode', ['en', 'hi', 'bilingual'])->default('bilingual');
            $table->boolean('is_free')->default(true);
            $table->boolean('is_published')->default(false);
            $table->boolean('show_explanations')->default(true);
            $table->boolean('leaderboard_public')->default(true);
            $table->boolean('leaderboard_finalized')->default(false);
            $table->timestamp('starts_at')->nullable();
            $table->timestamp('ends_at')->nullable();
            $table->timestamp('result_release_at')->nullable();
            $table->timestamp('answer_key_release_at')->nullable();
            $table->unsignedInteger('sort_order')->default(1);
            $table->timestamps();
        });

        Schema::create('test_sections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('test_id')->constrained('tests')->cascadeOnDelete();
            $table->string('name_en', 120);
            $table->string('name_hi', 120);
            $table->unsignedInteger('section_duration_seconds')->nullable();
            $table->unsignedInteger('sort_order')->default(1);
        });

        Schema::create('test_questions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('test_id')->constrained('tests')->cascadeOnDelete();
            $table->foreignId('section_id')->nullable()->constrained('test_sections')->nullOnDelete();
            $table->foreignId('question_id')->constrained('questions')->cascadeOnDelete();
            $table->unsignedInteger('sort_order')->default(1);
            $table->unique(['test_id', 'question_id']);
        });

        Schema::create('test_attempts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('test_id')->constrained('tests')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('scoring_rule_version_id')->default(1)->constrained('scoring_rule_versions');
            $table->unsignedInteger('attempt_number')->default(1);
            $table->timestamp('started_at')->useCurrent();
            $table->timestamp('server_deadline_at');
            $table->timestamp('submitted_at')->nullable();
            $table->unsignedInteger('time_taken_seconds')->nullable();
            $table->enum('status', ['in_progress', 'submitted', 'auto_submitted'])->default('in_progress');
            $table->json('question_order_json');
            $table->string('idempotency_key', 64)->unique();
            $table->index(['user_id', 'test_id', 'status']);
            $table->index(['status', 'server_deadline_at']);
        });

        Schema::create('test_attempt_answers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attempt_id')->constrained('test_attempts')->cascadeOnDelete();
            $table->foreignId('question_id')->constrained('questions')->cascadeOnDelete();
            $table->string('selected_answer', 200)->nullable();
            $table->enum('palette_status', ['not_answered', 'answered', 'marked_review', 'answered_marked'])->default('not_answered');
            $table->unsignedInteger('time_spent_seconds')->default(0);
            $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();
            $table->unique(['attempt_id', 'question_id']);
        });

        Schema::create('test_results', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attempt_id')->unique()->constrained('test_attempts')->cascadeOnDelete();
            $table->foreignId('test_id')->constrained('tests')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('scoring_rule_version_id')->default(1)->constrained('scoring_rule_versions');
            $table->unsignedInteger('total_questions');
            $table->unsignedInteger('attempted_questions');
            $table->unsignedInteger('correct_answers');
            $table->unsignedInteger('incorrect_answers');
            $table->unsignedInteger('unattempted_questions');
            $table->decimal('positive_marks', 8, 2);
            $table->decimal('negative_marks', 8, 2);
            $table->decimal('final_score', 8, 2);
            $table->decimal('max_marks', 8, 2);
            $table->decimal('accuracy', 5, 2);
            $table->unsignedInteger('time_taken_seconds');
            $table->boolean('passed')->default(false);
            $table->json('subject_breakdown_json');
            $table->json('section_breakdown_json');
            $table->json('strong_subjects_json');
            $table->json('weak_subjects_json');
            $table->json('question_results_json');
            $table->timestamp('created_at')->useCurrent();
            $table->index(['test_id', 'final_score', 'accuracy', 'time_taken_seconds'], 'idx_results_rank');
        });

        Schema::create('leaderboard_entries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('test_id')->constrained('tests')->cascadeOnDelete();
            $table->foreignId('attempt_id')->constrained('test_attempts')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->decimal('final_score', 8, 2);
            $table->decimal('accuracy', 5, 2);
            $table->unsignedInteger('time_taken_seconds');
            $table->unsignedInteger('rank_position');
            $table->decimal('percentile', 5, 2);
            $table->boolean('is_final')->default(false);
            $table->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();
            $table->unique(['test_id', 'user_id']);
            $table->index(['test_id', 'rank_position']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('leaderboard_entries');
        Schema::dropIfExists('test_results');
        Schema::dropIfExists('test_attempt_answers');
        Schema::dropIfExists('test_attempts');
        Schema::dropIfExists('test_questions');
        Schema::dropIfExists('test_sections');
        Schema::dropIfExists('tests');
        Schema::dropIfExists('test_series');
        Schema::dropIfExists('question_import_errors');
        Schema::dropIfExists('question_import_batches');
        Schema::dropIfExists('question_versions');
        Schema::dropIfExists('questions');
        Schema::dropIfExists('scoring_rule_versions');
    }
};
