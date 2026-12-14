<?php

namespace App\Services;

use App\Models\Course;
use App\Models\CourseEnrollment;
use App\Models\EnrollmentActivityLog;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Reusable Phase 3 Enrollment Service designed for Phase 4 Razorpay verification.
 * Paid & subscription courses NEVER activate from client redirect parameters.
 */
class EnrollmentService
{
    public function enrollFreeCourse(User $student, Course $course): CourseEnrollment
    {
        if ($course->status !== 'published') {
            throw new RuntimeException('Course is not published for self-enrollment.');
        }

        if ($course->course_type !== 'free') {
            throw new RuntimeException(
                'Paid and subscription courses require server-verified Phase 4 Razorpay settlement or Admin grant.'
            );
        }

        return $this->upsertEnrollment(
            student: $student,
            course: $course,
            source: 'free_self',
            actorId: $student->id,
            reason: 'Self-enrolled in free course'
        );
    }

    /**
     * Invoked exclusively by verified Razorpay webhook / HMAC signature controller in Phase 4.
     */
    public function activateAfterVerifiedPayment(
        User $student,
        Course $course,
        string $verifiedOrderRef,
        ?Carbon $expiresAt = null
    ): CourseEnrollment {
        if (trim($verifiedOrderRef) === '') {
            throw new RuntimeException('Verified server payment reference is required.');
        }

        return $this->upsertEnrollment(
            student: $student,
            course: $course,
            source: $course->course_type === 'subscription' ? 'subscription' : 'razorpay_verified',
            actorId: $student->id,
            paymentOrderRef: $verifiedOrderRef,
            expiresAt: $expiresAt,
            reason: 'Activated via server-verified Razorpay transaction'
        );
    }

    public function adminGrantOrUpdate(
        User $admin,
        User $student,
        Course $course,
        string $status = 'active',
        ?Carbon $expiresAt = null,
        ?string $reason = null
    ): CourseEnrollment {
        return $this->upsertEnrollment(
            student: $student,
            course: $course,
            source: 'admin_manual',
            actorId: $admin->id,
            status: $status,
            expiresAt: $expiresAt,
            reason: $reason ?? 'Managed by administrator'
        );
    }

    public function hasActiveAccess(User $user, Course $course): bool
    {
        $enrollment = CourseEnrollment::where('user_id', $user->id)
            ->where('course_id', $course->id)
            ->first();

        if (!$enrollment || $enrollment->status !== 'active') {
            return false;
        }

        if ($enrollment->expires_at !== null && $enrollment->expires_at->isPast()) {
            return false;
        }

        return true;
    }

    private function upsertEnrollment(
        User $student,
        Course $course,
        string $source,
        ?int $actorId,
        string $status = 'active',
        ?string $paymentOrderRef = null,
        ?Carbon $expiresAt = null,
        ?string $reason = null
    ): CourseEnrollment {
        return DB::transaction(function () use (
            $student,
            $course,
            $source,
            $actorId,
            $status,
            $paymentOrderRef,
            $expiresAt,
            $reason
        ) {
            $totalLessons = $course->lessons()->where('is_published', true)->count();

            $existing = CourseEnrollment::where('user_id', $student->id)
                ->where('course_id', $course->id)
                ->lockForUpdate()
                ->first();

            $previousStatus = $existing?->status;

            $enrollment = CourseEnrollment::updateOrCreate(
                ['user_id' => $student->id, 'course_id' => $course->id],
                [
                    'enrollment_source' => $source,
                    'status' => $status,
                    'payment_order_ref' => $paymentOrderRef ?? $existing?->payment_order_ref,
                    'expires_at' => $expiresAt,
                    'total_lessons_count' => $totalLessons,
                    'last_accessed_at' => now(),
                ]
            );

            EnrollmentActivityLog::create([
                'enrollment_id' => $enrollment->id,
                'actor_id' => $actorId,
                'action' => $existing ? 'status_updated' : 'enrolled',
                'previous_status' => $previousStatus,
                'new_status' => $status,
                'reason' => $reason,
            ]);

            return $enrollment;
        });
    }
}
