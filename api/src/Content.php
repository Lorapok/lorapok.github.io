<?php
declare(strict_types=1);

function public_rows(string $sql, array $params = []): array
{
    $stmt = app_db()->prepare($sql);
    $stmt->execute($params);
    $rows = [];
    foreach ($stmt->fetchAll() as $row) {
        $payload = payload_decode($row['payload_json'] ?? null);
        if (isset($row['id']) && !isset($payload['id'])) {
            $payload['id'] = $row['id'];
        }
        $rows[] = $payload;
    }
    return $rows;
}

function published_posts(bool $withContent): array
{
    $rows = public_rows("SELECT id, payload_json FROM posts WHERE status = 'published' ORDER BY published_at DESC");
    if ($withContent) {
        return $rows;
    }
    return array_map(static function (array $post): array {
        $post['content'] = '';
        return $post;
    }, $rows);
}

function install_schema(): void
{
    $file = app_config()['db_driver'] === 'sqlite'
        ? dirname(__DIR__) . '/schema.sqlite.sql'
        : dirname(__DIR__) . '/schema.sql';
    $sql = file_get_contents($file);
    if ($sql === false) {
        throw new RuntimeException('Schema file is missing');
    }
    $pdo = app_db();
    foreach (preg_split('/;\s*\n/', $sql) ?: [] as $statement) {
        $statement = trim($statement);
        if ($statement === '' || !preg_match('/\S/', preg_replace('/--.*$/m', '', $statement) ?? '')) {
            continue;
        }
        $pdo->exec($statement);
    }
}
