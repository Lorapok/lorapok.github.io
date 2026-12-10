<?php
declare(strict_types=1);

function payload_decode(?string $json): array
{
    $data = json_decode($json ?? '', true);
    return is_array($data) ? $data : [];
}

function apply_patch(array $current, array $patch): array
{
    foreach ($patch as $key => $value) {
        if (is_array($value) && ($value['__op'] ?? '') === 'arrayUnion') {
            $existing = is_array($current[$key] ?? null) ? $current[$key] : [];
            $merged = array_merge($existing, is_array($value['values'] ?? null) ? $value['values'] : []);
            $current[$key] = array_values(array_unique($merged, SORT_REGULAR));
            continue;
        }
        if (is_array($value) && ($value['__op'] ?? '') === 'serverTimestamp') {
            $current[$key] = gmdate('c');
            continue;
        }
        if (str_contains((string) $key, '.')) {
            [$head, $rest] = explode('.', (string) $key, 2);
            $bucket = is_array($current[$head] ?? null) ? $current[$head] : [];
            $bucket[$rest] = $value;
            $current[$head] = $bucket;
            continue;
        }
        $current[$key] = $value;
    }
    return $current;
}

function office_collection_allowed(string $collection): bool
{
    return (bool) preg_match('/^[a-z0-9_:\/-]{1,180}$/', $collection);
}

function list_records(string $collection): array
{
    if (!office_collection_allowed($collection)) {
        json_out(['ok' => false, 'error' => 'Unknown office collection'], 404);
    }
    $stmt = app_db()->prepare('SELECT record_id AS id, payload_json FROM office_records WHERE collection_name = ? ORDER BY updated_at DESC');
    $stmt->execute([$collection]);
    $items = [];
    foreach ($stmt->fetchAll() as $row) {
        $payload = payload_decode($row['payload_json']);
        $payload['id'] = $row['id'];
        $items[] = $payload;
    }
    return $items;
}

function get_record(string $collection, string $id): ?array
{
    $stmt = app_db()->prepare('SELECT record_id AS id, payload_json FROM office_records WHERE collection_name = ? AND record_id = ?');
    $stmt->execute([$collection, $id]);
    $row = $stmt->fetch();
    if (!$row) {
        return null;
    }
    $payload = payload_decode($row['payload_json']);
    $payload['id'] = $row['id'];
    return $payload;
}

function upsert_office_record(string $collection, string $id, array $payload): void
{
    $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $pdo = app_db();
    if (app_config()['db_driver'] === 'sqlite') {
        $stmt = $pdo->prepare('INSERT INTO office_records (collection_name, record_id, payload_json) VALUES (?, ?, ?)
            ON CONFLICT(collection_name, record_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = CURRENT_TIMESTAMP');
    } else {
        $stmt = $pdo->prepare('INSERT INTO office_records (collection_name, record_id, payload_json) VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json)');
    }
    $stmt->execute([$collection, $id, $json]);
}

function save_record(string $collection, string $id, array $payload, bool $merge): array
{
    if (!office_collection_allowed($collection)) {
        json_out(['ok' => false, 'error' => 'Unknown office collection'], 404);
    }
    $current = $merge ? (get_record($collection, $id) ?? ['id' => $id]) : ['id' => $id];
    unset($payload['id']);
    $next = apply_patch($current, $payload);
    $next['id'] = $id;
    upsert_office_record($collection, $id, $next);
    if ($collection === 'users') {
        sync_user_row($next);
    }
    if ($collection === 'blog_posts' || $collection === 'posts') {
        sync_public_post($next);
    }
    return $next;
}

function sync_public_post(array $post): void
{
    $slug = (string) ($post['slug'] ?? $post['id'] ?? '');
    if ($slug === '') {
        return;
    }
    $published = $post['publishedAt'] ?? null;
    if (is_array($published)) {
        $published = isset($published['seconds']) ? gmdate('c', (int) $published['seconds']) : null;
        $post['publishedAt'] = $published;
    }
    $verb = app_config()['db_driver'] === 'sqlite' ? 'INSERT OR REPLACE' : 'REPLACE';
    $stmt = app_db()->prepare("$verb INTO posts (id, slug, title, status, published_at, payload_json) VALUES (?, ?, ?, ?, ?, ?)");
    $stmt->execute([
        (string) ($post['id'] ?? $slug),
        $slug,
        (string) ($post['title'] ?? $slug),
        (string) ($post['status'] ?? 'draft'),
        is_string($published) ? $published : null,
        json_encode($post, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    ]);
}

function sync_user_row(array $user): void
{
    $pdo = app_db();
    $secret = $user['totpSecret'] ?? null;
    if (app_config()['db_driver'] === 'sqlite') {
        $stmt = $pdo->prepare('INSERT INTO users (id, email, role, status, totp_secret, payload_json) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET email = excluded.email, role = excluded.role, status = excluded.status, payload_json = excluded.payload_json');
    } else {
        $stmt = $pdo->prepare('INSERT INTO users (id, email, role, status, totp_secret, payload_json) VALUES (?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE email = VALUES(email), role = VALUES(role), status = VALUES(status), payload_json = VALUES(payload_json)');
    }
    $stmt->execute([
        $user['id'],
        strtolower((string) ($user['email'] ?? '')),
        (string) ($user['role'] ?? 'viewer'),
        (string) ($user['status'] ?? 'pending'),
        is_string($secret) ? $secret : null,
        json_encode($user, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    ]);
}

function delete_record(string $collection, string $id): void
{
    $stmt = app_db()->prepare('DELETE FROM office_records WHERE collection_name = ? AND record_id = ?');
    $stmt->execute([$collection, $id]);
    if ($collection === 'users') {
        $stmt = app_db()->prepare('DELETE FROM users WHERE id = ?');
        $stmt->execute([$id]);
    }
}

function find_user_by_email(string $email): ?array
{
    $stmt = app_db()->prepare('SELECT id, email, role, status, totp_secret, payload_json FROM users WHERE email = ?');
    $stmt->execute([strtolower($email)]);
    $row = $stmt->fetch();
    if (!$row) {
        return null;
    }
    $payload = payload_decode($row['payload_json']);
    $payload['id'] = $row['id'];
    $payload['email'] = $row['email'];
    $payload['role'] = $row['role'];
    $payload['status'] = $row['status'];
    if (!empty($row['totp_secret'])) {
        $payload['totpSecret'] = $row['totp_secret'];
    }
    return $payload;
}

function set_user_totp_secret(string $id, ?string $secret): void
{
    $stmt = app_db()->prepare('UPDATE users SET totp_secret = ? WHERE id = ?');
    $stmt->execute([$secret, $id]);
}
