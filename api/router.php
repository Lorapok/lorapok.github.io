<?php
/**
 * Router for PHP's built-in server: php -S 127.0.0.1:8088 router.php
 * Run this from the api/ directory.
 */
$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$file = __DIR__ . $uri;
if ($uri !== '/' && is_file($file)) {
    return false;
}
require __DIR__ . '/index.php';
