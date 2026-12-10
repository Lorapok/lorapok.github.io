<?php
declare(strict_types=1);

function app_config(): array
{
    static $config;
    if ($config !== null) {
        return $config;
    }
    $file = dirname(__DIR__) . '/config.php';
    $config = is_file($file) ? require $file : [];
    $env = static function (string $key, string $default = '') use ($config): string {
        $value = getenv($key);
        if ($value !== false && $value !== '') {
            return $value;
        }
        return isset($config[$key]) ? (string) $config[$key] : $default;
    };
    $config = [
        'db_driver' => $env('DB_DRIVER', $env('db_driver', 'mysql')),
        'db_host' => $env('DB_HOST', $env('db_host', 'localhost')),
        'db_port' => $env('DB_PORT', $env('db_port', '3306')),
        'db_name' => $env('DB_NAME', $env('db_name', 'lorapok_labs')),
        'db_user' => $env('DB_USER', $env('db_user', '')),
        'db_pass' => $env('DB_PASS', $env('db_pass', '')),
        'db_path' => $env('DB_PATH', $env('db_path', dirname(__DIR__) . '/var/lorapok.sqlite')),
        'google_client_id' => $env('GOOGLE_CLIENT_ID', $env('google_client_id', '')),
        'google_client_secret' => $env('GOOGLE_CLIENT_SECRET', $env('google_client_secret', '')),
        'google_redirect_uri' => $env('GOOGLE_REDIRECT_URI', $env('google_redirect_uri', '')),
        'firebase_project_id' => $env('FIREBASE_PROJECT_ID', $env('firebase_project_id', 'lorapok-labs')),
        'firebase_web_api_key' => $env('FIREBASE_WEB_API_KEY', $env('firebase_web_api_key', '')),
        'app_origin' => $env('APP_ORIGIN', $env('app_origin', 'https://lorapok.tech')),
        'session_name' => $env('session_name', 'lorapok_office'),
        'cron_token' => $env('CRON_TOKEN', $env('cron_token', '')),
    ];
    return $config;
}

function app_db(): PDO
{
    static $pdo;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $config = app_config();
    if ($config['db_driver'] === 'sqlite') {
        $dir = dirname($config['db_path']);
        if (!is_dir($dir)) {
            mkdir($dir, 0700, true);
        }
        $pdo = new PDO('sqlite:' . $config['db_path']);
        $pdo->exec('PRAGMA foreign_keys = ON');
    } else {
        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            $config['db_host'],
            $config['db_port'],
            $config['db_name']
        );
        $pdo = new PDO($dsn, $config['db_user'], $config['db_pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    return $pdo;
}

function app_start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $config = app_config();
    $secure = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    session_name($config['session_name']);
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Lax',
        'secure' => $secure,
    ]);
    session_start();
}

function json_out(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input') ?: '';
    if ($raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function request_path(): string
{
    $uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    if (str_starts_with($uri, '/api')) {
        $uri = substr($uri, 4) ?: '/';
    }
    return '/' . trim($uri, '/');
}
