<?php
declare(strict_types=1);
require dirname(__DIR__) . '/src/bootstrap.php';
require dirname(__DIR__) . '/src/Store.php';
require dirname(__DIR__) . '/src/Content.php';

$export = dirname(__DIR__, 2) . '/scripts/export-public-seed.mjs';
$jsonPath = dirname(__DIR__) . '/seed/public.json';
if (!is_file($jsonPath)) {
    passthru('node ' . escapeshellarg($export), $code);
    if ($code !== 0 || !is_file($jsonPath)) {
        fwrite(STDERR, "Could not export the public catalog\n");
        exit(1);
    }
}
$seed = json_decode((string) file_get_contents($jsonPath), true);
if (!is_array($seed)) {
    fwrite(STDERR, "Seed file is not JSON\n");
    exit(1);
}
install_schema();
$pdo = app_db();

$insert = app_config()['db_driver'] === 'sqlite' ? 'INSERT OR REPLACE' : 'REPLACE';
$put = static function (string $sql, array $params) use ($pdo, $insert): void {
    $pdo->prepare(str_replace('INSERT', $insert, $sql))->execute($params);
};

foreach ($seed['pages'] as $page) {
    $put('INSERT INTO pages (id, slug, title, payload_json) VALUES (?, ?, ?, ?)', [
        $page['id'], $page['slug'], $page['title'], json_encode($page),
    ]);
}
foreach ($seed['projects'] as $project) {
    $put('INSERT INTO projects (id, name, category, featured, payload_json) VALUES (?, ?, ?, ?, ?)', [
        $project['id'], $project['name'], $project['category'] ?? '', !empty($project['featured']) ? 1 : 0, json_encode($project),
    ]);
}
foreach ($seed['posts'] as $post) {
    $put('INSERT INTO posts (id, slug, title, status, published_at, payload_json) VALUES (?, ?, ?, ?, ?, ?)', [
        $post['id'] ?? $post['slug'], $post['slug'], $post['title'] ?? $post['slug'], $post['status'] ?? 'published',
        $post['publishedAt'] ?? null, json_encode($post),
    ]);
}
foreach ($seed['team'] as $member) {
    $put('INSERT INTO team_members (id, name, department, payload_json) VALUES (?, ?, ?, ?)', [
        $member['id'], $member['name'], $member['department'] ?? '', json_encode($member),
    ]);
}
foreach ($seed['partners'] as $partner) {
    $put('INSERT INTO partners (id, name, status, visibility, featured, payload_json) VALUES (?, ?, ?, ?, ?, ?)', [
        $partner['id'], $partner['name'], $partner['status'] ?? 'active', $partner['visibility'] ?? 'published',
        !empty($partner['featured']) ? 1 : 0, json_encode($partner),
    ]);
}
foreach ($seed['changelog'] as $index => $entry) {
    $id = $entry['id'] ?? ($entry['product'] . '-' . $entry['date'] . '-' . $index);
    $put('INSERT INTO changelog_entries (id, entry_date, product, payload_json) VALUES (?, ?, ?, ?)', [
        $id, $entry['date'], $entry['product'], json_encode($entry),
    ]);
}
foreach ($seed['packages'] as $release) {
    $id = $release['name'] . '@' . $release['version'];
    $put('INSERT INTO package_releases (id, product, version, payload_json) VALUES (?, ?, ?, ?)', [
        $id, $release['product'], $release['version'], json_encode($release),
    ]);
}
foreach ($seed['commerce'] as $product) {
    $put('INSERT INTO commerce_products (id, family, status, payload_json) VALUES (?, ?, ?, ?)', [
        $product['id'], $product['family'], $product['status'] ?? 'active', json_encode($product),
    ]);
}
foreach ($seed['news'] as $item) {
    $put('INSERT INTO news_items (id, tag, text, href, external_link, sort_order) VALUES (?, ?, ?, ?, ?, ?)', [
        $item['id'], $item['tag'], $item['text'], $item['href'], !empty($item['external']) ? 1 : 0, $item['sortOrder'] ?? 0,
    ]);
}

echo "Seeded public catalog into " . app_config()['db_driver'] . "\n";
