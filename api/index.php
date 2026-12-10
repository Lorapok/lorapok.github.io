<?php
declare(strict_types=1);

require __DIR__ . '/src/bootstrap.php';
require __DIR__ . '/src/Totp.php';
require __DIR__ . '/src/Store.php';
require __DIR__ . '/src/Content.php';
require __DIR__ . '/src/Auth.php';

app_start_session();

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = request_path();
if ($path === '/index.php') {
    $path = '/';
}

if ($method === 'GET' && $path === '/health') {
    json_out(['ok' => true, 'mode' => 'chemicloud']);
}

if ($method === 'GET' && $path === '/posts') {
    json_out(published_posts(isset($_GET['content'])));
}
if ($method === 'GET' && preg_match('#^/posts/([a-z0-9-]+)$#', $path, $match)) {
    $posts = published_posts(true);
    $found = null;
    foreach ($posts as $post) {
        if (($post['slug'] ?? '') === $match[1]) {
            $found = $post;
        }
    }
    if (!$found) {
        json_out(['ok' => false, 'error' => 'Post not found'], 404);
    }
    json_out($found);
}
if ($method === 'GET' && $path === '/feed') {
    $feed = array_slice(published_posts(false), 0, 3);
    json_out($feed);
}
if ($method === 'GET' && $path === '/projects') {
    json_out(public_rows('SELECT id, payload_json FROM projects ORDER BY featured DESC, name ASC'));
}
if ($method === 'GET' && $path === '/team') {
    json_out(public_rows('SELECT id, payload_json FROM team_members ORDER BY name ASC'));
}
if ($method === 'GET' && $path === '/partners') {
    json_out(public_rows("SELECT id, payload_json FROM partners WHERE visibility = 'published' AND status = 'active' ORDER BY featured DESC, name ASC"));
}
if ($method === 'GET' && $path === '/changelog') {
    json_out(public_rows('SELECT id, payload_json FROM changelog_entries ORDER BY entry_date DESC'));
}
if ($method === 'GET' && $path === '/packages') {
    json_out(public_rows('SELECT id, payload_json FROM package_releases'));
}
if ($method === 'GET' && $path === '/commerce') {
    $published = get_record('published_catalog', 'products');
    if (is_array($published['items'] ?? null) && $published['items']) {
        json_out($published['items']);
    }
    json_out(public_rows("SELECT id, payload_json FROM commerce_products WHERE status = 'active'"));
}
if ($method === 'GET' && $path === '/news') {
    $stmt = app_db()->query('SELECT tag, text, href, external_link FROM news_items ORDER BY sort_order ASC, id ASC');
    $items = [];
    foreach ($stmt->fetchAll() as $row) {
        $items[] = [
            'tag' => $row['tag'],
            'text' => $row['text'],
            'href' => $row['href'],
            'external' => (bool) $row['external_link'],
        ];
    }
    json_out($items);
}
if ($method === 'GET' && $path === '/pages') {
    json_out(public_rows('SELECT id, payload_json FROM pages'));
}

if ($path === '/auth/session' && $method === 'GET') {
    json_out(session_payload());
}
if ($path === '/auth/google/config' && $method === 'GET') {
    auth_google_config();
}
if ($path === '/auth/google/token' && $method === 'POST') {
    $body = read_json_body();
    $credential = (string) ($body['credential'] ?? $body['idToken'] ?? '');
    auth_google_token($credential);
}
if ($path === '/auth/google/start' && $method === 'GET') {
    auth_google_start();
}
if ($path === '/auth/google/callback' && $method === 'GET') {
    auth_google_callback();
}
if ($path === '/auth/logout' && $method === 'POST') {
    $_SESSION = [];
    json_out(['ok' => true]);
}
if ($path === '/auth/totp/begin' && $method === 'POST') {
    totp_begin();
}
if ($path === '/auth/totp/confirm' && $method === 'POST') {
    totp_confirm((string) (read_json_body()['code'] ?? ''));
}
if ($path === '/auth/totp/verify' && $method === 'POST') {
    totp_verify_login((string) (read_json_body()['code'] ?? ''));
}

if (str_starts_with($path, '/office')) {
    require_office_user();
    $officeName = static function (string $name): string {
        return str_replace('~', '/', rawurldecode($name));
    };
    if ($method === 'GET' && preg_match('#^/office/([^/]+)$#', $path, $match)) {
        json_out(['ok' => true, 'items' => list_records($officeName($match[1]))]);
    }
    if ($method === 'GET' && preg_match('#^/office/([^/]+)/([^/]+)$#', $path, $match)) {
        $item = get_record($officeName($match[1]), rawurldecode($match[2]));
        if (!$item) {
            json_out(['ok' => false, 'error' => 'Not found'], 404);
        }
        json_out(['ok' => true, 'item' => $item]);
    }
    if ($method === 'GET' && preg_match('#^/office/chat_rooms/([^/]+)/messages$#', $path, $match)) {
        $items = array_values(array_filter(list_records('chat_messages:' . $match[1]), static fn ($row) => true));
        usort($items, static fn ($a, $b) => ($a['createdAtMs'] ?? 0) <=> ($b['createdAtMs'] ?? 0));
        json_out(['ok' => true, 'items' => $items]);
    }
    if (($method === 'POST' || $method === 'PUT' || $method === 'PATCH') && preg_match('#^/office/([^/]+)/([^/]+)$#', $path, $match)) {
        $body = read_json_body();
        $saved = save_record($officeName($match[1]), rawurldecode($match[2]), $body, $method !== 'POST' || !empty($body['merge']));
        json_out(['ok' => true, 'item' => $saved]);
    }
    if ($method === 'POST' && preg_match('#^/office/([^/]+)$#', $path, $match)) {
        $body = read_json_body();
        $id = (string) ($body['id'] ?? bin2hex(random_bytes(8)));
        $saved = save_record($officeName($match[1]), $id, $body, true);
        json_out(['ok' => true, 'item' => $saved]);
    }
    if ($method === 'DELETE' && preg_match('#^/office/([^/]+)/([^/]+)$#', $path, $match)) {
        delete_record($officeName($match[1]), rawurldecode($match[2]));
        json_out(['ok' => true]);
    }
}

if ($path === '/cron/lolabo' && ($method === 'POST' || $method === 'GET')) {
    $config = app_config();
    $provided = $_SERVER['HTTP_X_CRON_TOKEN'] ?? '';
    if ($config['cron_token'] === '' || !is_string($provided) || !hash_equals($config['cron_token'], $provided)) {
        json_out(['ok' => false, 'error' => 'Cron token required'], 401);
    }
    $body = read_json_body();
    if (!empty($body['slug']) && !empty($body['title'])) {
        $id = (string) $body['slug'];
        app_db()->prepare('REPLACE INTO posts (id, slug, title, status, published_at, payload_json) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$id, $id, $body['title'], 'draft', null, json_encode($body)]);
        json_out(['ok' => true, 'status' => 'draft', 'slug' => $id]);
    }
    $node = function_exists('shell_exec') ? trim((string) shell_exec('command -v node 2>/dev/null')) : '';
    if ($node === '') {
        json_out(['ok' => true, 'generator' => 'unavailable', 'note' => 'This host has no Node runtime. Publish drafts from the Office.']);
    }
    json_out(['ok' => true, 'generator' => 'present', 'note' => 'Node is installed. Run the LoLaBo writer from the account cron only when disk allows it.']);
}

if (str_starts_with($path, '/mail')) {
    require __DIR__ . '/src/Mail.php';
    dispatch_mail($method, $path);
}

json_out(['ok' => false, 'error' => 'Not found', 'path' => $path], 404);
