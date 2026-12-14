<?php

namespace App\Policies;

use App\Models\Course;
use App\Models\User;

/**
 * Enforces strict Instructor Course Isolation.
 * Instructors can only manage courses explicitly assigned in course_instructors
 * or primary_instructor_id; global settings, financials, and unassigned courses are denied.
 */
class CourseScopePolicy
{
    public function manageCourse(User $user, Course $course): bool
    {
        if ($user->hasAnyRole(['super_admin', 'admin', 'content_manager'])) {
            return true;
        }

        if ((int) $course->primary_instructor_id === (int) $user->id) {
            return true;
        }

        return $course->instructors()
            ->where('instructor_id', $user->id)
            ->exists();
    }

    public function gradeAssignments(User $user, Course $course): bool
    {
        if ($user->hasAnyRole(['super_admin', 'admin'])) {
            return true;
        }

        if ((int) $course->primary_instructor_id === (int) $user->id) {
            return true;
        }

        return $course->instructors()
            ->where('instructor_id', $user->id)
            ->where('can_grade_assignments', true)
            ->exists();
    }

    public function manageGlobalSettings(User $user): bool
    {
        return $user->hasAnyRole(['super_admin', 'admin']);
    }
}
