<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class EnsurePermission
{
    public function handle(Request $request, Closure $next, string ...$permissions): Response
    {
        $user = $request->user();
        if (!$user || $user->status !== 'active') {
            abort(401, 'Authentication required.');
        }

        if ($user->hasRole('super_admin')) {
            return $next($request);
        }

        foreach ($permissions as $permission) {
            if ($user->hasPermission($permission)) {
                return $next($request);
            }
        }

        DB::table('audit_logs')->insert([
            'actor_user_id' => $user->id,
            'actor_email' => $user->email,
            'action' => 'authorization.denied',
            'entity_type' => 'route',
            'entity_id' => $request->path(),
            'details' => 'Missing permission: ' . implode(' | ', $permissions),
            'ip_address' => $request->ip(),
            'created_at' => now(),
        ]);

        abort(403, 'Unauthorized administrative operation.');
    }
}
