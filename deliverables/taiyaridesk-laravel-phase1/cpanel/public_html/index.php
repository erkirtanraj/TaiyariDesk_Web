<?php

declare(strict_types=1);

/**
 * TaiyariDesk — cPanel Shared Hosting Public Entrypoint Adapter
 * Place inside /home/CPANEL_USER/public_html/index.php when the domain
 * document root cannot be pointed directly to /home/CPANEL_USER/lms_app/public.
 */

use Illuminate\Http\Request;

define('LARAVEL_START', microtime(true));

$appRoot = dirname(__DIR__) . '/lms_app';

if (file_exists($maintenance = $appRoot . '/storage/framework/maintenance.php')) {
    require $maintenance;
}

require $appRoot . '/vendor/autoload.php';

$app = require_once $appRoot . '/bootstrap/app.php';
$app->handleRequest(Request::capture());
