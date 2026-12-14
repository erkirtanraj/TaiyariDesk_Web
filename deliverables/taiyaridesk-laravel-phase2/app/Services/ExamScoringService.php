<?php

namespace App\Services;

use Illuminate\Support\Collection;

class ExamScoringService
{
    public function isAnswerCorrect(string $type, string $expected, ?string $submitted): bool
    {
        if ($submitted === null || trim($submitted) === '') {
            return false;
        }

        if ($type === 'numerical') {
            $a = (float) trim($expected);
            $b = (float) trim($submitted);
            return abs($a - $b) <= 0.001;
        }

        if ($type === 'multi_mcq') {
            $norm = fn (string $v): string => collect(explode(',', strtoupper($v)))
                ->map(fn ($s) => trim($s))
                ->filter()
                ->unique()
                ->sort()
                ->implode(',');
            return $norm($expected) === $norm($submitted);
        }

        return strtoupper(trim($expected)) === strtoupper(trim($submitted));
    }

    public function evaluateAttempt(Collection $questions, Collection $answersByQuestionId, float $passingMarks, bool $negativeMarking): array
    {
        $attempted = 0;
        $correct = 0;
        $incorrect = 0;
        $positive = 0.0;
        $negative = 0.0;
        $maxMarks = 0.0;
        $subjectBuckets = [];
        $questionResults = [];

        foreach ($questions as $q) {
            $maxMarks += (float) $q->marks;
            $ans = $answersByQuestionId->get($q->id);
            $selected = $ans?->selected_answer;
            $hasAnswer = $selected !== null && trim($selected) !== '';

            $subId = $q->subject_id;
            if (!isset($subjectBuckets[$subId])) {
                $subjectBuckets[$subId] = [
                    'subject_id' => $subId,
                    'subject_name_en' => $q->subject_name_en,
                    'subject_name_hi' => $q->subject_name_hi,
                    'total' => 0, 'attempted' => 0, 'correct' => 0, 'incorrect' => 0,
                    'score' => 0.0, 'max_marks' => 0.0,
                ];
            }
            $subjectBuckets[$subId]['total']++;
            $subjectBuckets[$subId]['max_marks'] += (float) $q->marks;

            if (!$hasAnswer) {
                $questionResults[] = ['question_id' => $q->id, 'status' => 'unattempted', 'marks_awarded' => 0];
                continue;
            }

            $attempted++;
            $subjectBuckets[$subId]['attempted']++;

            if ($this->isAnswerCorrect($q->question_type, $q->correct_answer, $selected)) {
                $correct++;
                $positive += (float) $q->marks;
                $subjectBuckets[$subId]['correct']++;
                $subjectBuckets[$subId]['score'] += (float) $q->marks;
                $questionResults[] = ['question_id' => $q->id, 'status' => 'correct', 'marks_awarded' => (float) $q->marks];
            } else {
                $incorrect++;
                $penalty = $negativeMarking ? (float) $q->negative_marks : 0.0;
                $negative += $penalty;
                $subjectBuckets[$subId]['incorrect']++;
                $subjectBuckets[$subId]['score'] -= $penalty;
                $questionResults[] = ['question_id' => $q->id, 'status' => 'incorrect', 'marks_awarded' => -$penalty];
            }
        }

        $finalScore = round($positive - $negative, 2);
        $accuracy = $attempted > 0 ? round(($correct / $attempted) * 100, 2) : 0.0;

        return [
            'total_questions' => $questions->count(),
            'attempted_questions' => $attempted,
            'correct_answers' => $correct,
            'incorrect_answers' => $incorrect,
            'unattempted_questions' => $questions->count() - $attempted,
            'positive_marks' => round($positive, 2),
            'negative_marks' => round($negative, 2),
            'final_score' => $finalScore,
            'max_marks' => round($maxMarks, 2),
            'accuracy' => $accuracy,
            'passed' => $finalScore >= $passingMarks,
            'subject_breakdown' => array_values($subjectBuckets),
            'question_results' => $questionResults,
        ];
    }
}
