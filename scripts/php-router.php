<?php
// Router for PHP's built-in server, standing in for php/.htaccess: /api/... goes to api.php, a real
// file is served as is, and every other path gets the web shell. Only for tests and local use:
//   php -S 127.0.0.1:8790 -t <site> scripts/php-router.php
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if (str_starts_with($path, '/api/')) { require $_SERVER['DOCUMENT_ROOT'] . '/api.php'; return true; }
if ($path !== '/' && is_file($_SERVER['DOCUMENT_ROOT'] . $path)) return false;
readfile($_SERVER['DOCUMENT_ROOT'] . '/index.html');
