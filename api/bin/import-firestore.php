<?php
declare(strict_types=1);
/**
 * Import an Office export into MySQL.
 *
 * Produce the file without printing secrets:
 *   FIREBASE_SERVICE_ACCOUNT must already be in the environment.
 *   node scripts/export-firestore-office.mjs > api/seed/firestore-export.json
 * Then:
 *   php api/bin/import-firestore.php api/seed/firestore-export.json
 *
 * The export is a JSON object whose keys are collection names and whose values
 * are arrays of records with an id field. This script does not call Google.
 */
require dirname(__DIR__) . '/src/bootstrap.php';
require dirname(__DIR__) . '/src/Store.php';
require dirname(__DIR__) . '/src/Content.php';

$path = $argv[1] ?? '';
if ($path === '' || !is_file($path)) {
    fwrite(STDERR, "Usage: php api/bin/import-firestore.php export.json\n");
    exit(1);
}
$export = json_decode((string) file_get_contents($path), true);
if (!is_array($export)) {
    fwrite(STDERR, "Export is not a JSON object\n");
    exit(1);
}
install_schema();
$count = 0;
foreach ($export as $collection => $records) {
    if (!is_string($collection) || !is_array($records)) {
        continue;
    }
    foreach ($records as $record) {
        if (!is_array($record)) {
            continue;
        }
        $id = (string) ($record['id'] ?? $record['uid'] ?? '');
        if ($id === '') {
            continue;
        }
        save_record($collection, $id, $record, true);
        $count++;
    }
}
echo "Imported {$count} office records\n";
