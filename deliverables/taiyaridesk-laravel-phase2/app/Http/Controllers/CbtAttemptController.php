<?php

namespace App\Http\Controllers;

use App\Services\ExamScoringService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CbtAttemptController extends Controller
{
    public function __construct(private readonly ExamScoringService $scoringService) {}

    /**
     * Load active CBT attempt strictly stripping correct_answer and explanations.
     */
    public function show(Request $request, int $attemptId): JsonResponse
    {
        $attempt = DB::table('test_attempts')->where('id', $attemptId)->first();
        if (!$attempt) {
            return response()->json(['error' => 'Attempt not found.'], 404);
        }
        if ((int) $attempt->user_id !== (int) $request->user()->id) {
            return response()->json(['error' => 'Unauthorized attempt access.'], 403);
        }
        if ($attempt->status === 'in_progress' && now()->gte($attempt->server_deadline_at)) {
            $this->finalize($attemptId, 'auto_submitted');
            return response()->json(['expired' => true, 'status' => 'auto_submitted', 'attemptId' => $attemptId]);
        }

        // Strict projection: never expose correct_answer or explanations during active exam
        $questions = DB::table('test_questions as tq')
            ->join('questions as q', 'q.id', '=', 'tq.question_id')
            ->join('subjects as s', 's.id', '=', 'q.subject_id')
            ->where('tq.test_id', $attempt->test_id)
            ->orderBy('tq.sort_order')
            ->select([
                'q.id', 'q.question_type', 'q.question_en', 'q.question_hi', 'q.passage_en', 'q.passage_hi',
                'q.option_a_en', 'q.option_a_hi', 'q.option_b_en', 'q.option_b_hi',
                'q.option_c_en', 'q.option_c_hi', 'q.option_d_en', 'q.option_d_hi',
                'q.marks', 'q.negative_marks', 'q.difficulty', 'tq.section_id',
                's.name_en as subject_name_en', 's.name_hi as subject_name_hi',
            ])->get();

        return response()->json([
            'attempt' => [
                'id' => $attempt->id,
                'server_deadline_at' => $attempt->server_deadline_at,
                'remaining_seconds' => max(0, now()->diffInSeconds($attempt->server_deadline_at, false)),
            ],
            'questions' => $questions,
        ]);
    }

    /**
     * Save incremental response enforcing server deadline and attempt ownership.
     */
    public function saveAnswer(Request $request, int $attemptId): JsonResponse
    {
        $validated = $request->validate([
            'question_id' => ['required', 'integer'],
            'selected_answer' => ['nullable', 'string', 'max:200'],
            'palette_status' => ['required', 'in:not_answered,answered,marked_review,answered_marked'],
            'time_spent_seconds' => ['integer', 'min:0', 'max:7200'],
        ]);

        $attempt = DB::table('test_attempts')->where('id', $attemptId)->first();
        if (!$attempt || (int) $attempt->user_id !== (int) $request->user()->id) {
            return response()->json(['error' => 'Unauthorized attempt modification.'], 403);
        }
        if ($attempt->status !== 'in_progress' || now()->gte($attempt->server_deadline_at)) {
            $this->finalize($attemptId, 'auto_submitted');
            return response()->json(['error' => 'Time expired. Attempt auto-submitted.', 'expired' => true], 409);
        }

        DB::table('test_attempt_answers')->upsert([
            [
                'attempt_id' => $attemptId,
                'question_id' => $validated['question_id'],
                'selected_answer' => $validated['selected_answer'],
                'palette_status' => $validated['palette_status'],
                'time_spent_seconds' => $validated['time_spent_seconds'] ?? 0,
                'updated_at' => now(),
            ],
        ], ['attempt_id', 'question_id'], ['selected_answer', 'palette_status', 'time_spent_seconds', 'updated_at']);

        return response()->json([
            'ok' => true,
            'remaining_seconds' => max(0, now()->diffInSeconds($attempt->server_deadline_at, false)),
        ]);
    }

    /**
     * Idempotent transactional submission preventing duplicate results under concurrent requests.
     */
    public function finalize(int $attemptId, string $mode = 'submitted'): void
    {
        DB::transaction(function () use ($attemptId, $mode) {
            $attempt = DB::table('test_attempts')->where('id', $attemptId)->lockForUpdate()->first();
            if (!$attempt || DB::table('test_results')->where('attempt_id', $attemptId)->exists()) {
                return;
            }
            $test = DB::table('tests')->where('id', $attempt->test_id)->first();
            $questions = DB::table('test_questions as tq')
                ->join('questions as q', 'q.id', '=', 'tq.question_id')
                ->join('subjects as s', 's.id', '=', 'q.subject_id')
                ->where('tq.test_id', $attempt->test_id)
                ->select(['q.*', 's.name_en as subject_name_en', 's.name_hi as subject_name_hi'])
                ->get();
            $answers = DB::table('test_attempt_answers')->where('attempt_id', $attemptId)->get()->keyBy('question_id');

            $eval = $this->scoringService->evaluateAttempt($questions, $answers, (float) $test->passing_marks, (bool) $test->negative_marking);
            $timeTaken = max(1, min((int) $test->duration_seconds, now()->diffInSeconds($attempt->started_at)));

            DB::table('test_attempts')->where('id', $attemptId)->update([
                'status' => $mode,
                'submitted_at' => now(),
                'time_taken_seconds' => $timeTaken,
            ]);

            DB::table('test_results')->insert([
                'attempt_id' => $attemptId,
                'test_id' => $attempt->test_id,
                'user_id' => $attempt->user_id,
                'scoring_rule_version_id' => $attempt->scoring_rule_version_id,
                'total_questions' => $eval['total_questions'],
                'attempted_questions' => $eval['attempted_questions'],
                'correct_answers' => $eval['correct_answers'],
                'incorrect_answers' => $eval['incorrect_answers'],
                'unattempted_questions' => $eval['unattempted_questions'],
                'positive_marks' => $eval['positive_marks'],
                'negative_marks' => $eval['negative_marks'],
                'final_score' => $eval['final_score'],
                'max_marks' => $eval['max_marks'],
                'accuracy' => $eval['accuracy'],
                'time_taken_seconds' => $timeTaken,
                'passed' => $eval['passed'] ? 1 : 0,
                'subject_breakdown_json' => json_encode($eval['subject_breakdown']),
                'section_breakdown_json' => json_encode([]),
                'strong_subjects_json' => json_encode([]),
                'weak_subjects_json' => json_encode([]),
                'question_results_json' => json_encode($eval['question_results']),
                'created_at' => now(),
            ]);
        });
    }
}
