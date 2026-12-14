<?php

namespace App\Http\Controllers;

use App\Models\CourseMaterial;
use App\Models\MaterialDownloadLog;
use App\Services\EnrollmentService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Serves protected PDF study notes from storage/app/private/materials
 * (strictly outside public_html) after verifying enrollment or preview eligibility.
 */
class ProtectedMaterialController extends Controller
{
    public function __construct(private readonly EnrollmentService $enrollments)
    {
    }

    public function download(Request $request, CourseMaterial $material): StreamedResponse
    {
        $user = $request->user();
        abort_unless($user !== null, 401, 'Authentication required to download study materials.');

        $course = $material->course()->firstOrFail();

        $isStaff = $user->hasAnyRole(['super_admin', 'admin', 'content_manager'])
            || $course->instructors()->where('instructor_id', $user->id)->exists();

        $canAccess = $isStaff
            || (bool) $material->is_free_preview
            || $this->enrollments->hasActiveAccess($user, $course);

        abort_unless($canAccess, 403, 'Active course enrollment is required to download this material.');

        // Enforce strict path confinement within the private_materials disk
        $relativePath = ltrim($material->storage_path, '/');
        abort_if(
            str_contains($relativePath, '..') || !Storage::disk($material->storage_disk)->exists($relativePath),
            404,
            'Protected material file not found.'
        );

        MaterialDownloadLog::create([
            'material_id' => $material->id,
            'user_id' => $user->id,
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 250),
        ]);

        return Storage::disk($material->storage_disk)->download(
            $relativePath,
            basename($material->original_filename),
            [
                'Content-Type' => $material->mime_type,
                'Cache-Control' => 'private, no-store, max-age=0',
                'X-Content-Type-Options' => 'nosniff',
            ]
        );
    }
}
