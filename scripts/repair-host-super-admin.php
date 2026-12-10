<?php
declare(strict_types=1);
/**
 * One-shot CLI repair: ensure the protected Super Admin user is active in MySQL.
 * Run on the ChemiCloud account: php scripts/repair-host-super-admin.php
 * (from public_html parent, or: php api/../scripts/... with bootstrap)
 */
require __DIR__ . '/../api/src/bootstrap.php';
require __DIR__ . '/../api/src/Store.php';
require __DIR__ . '/../api/src/Auth.php';

$email = office_super_admin_email();
$found = null;
foreach (list_records('users') as $row) {
    if (strtolower((string) ($row['email'] ?? '')) === $email) {
        $found = $row;
        break;
    }
}
if (!$found) {
    fwrite(STDERR, "No user row for {$email}. Sign in once with Google first.\n");
    exit(1);
}
$found = sync_user_identity_policy($found);
echo json_encode([
    'ok' => true,
    'email' => $found['email'] ?? $email,
    'role' => $found['role'] ?? null,
    'status' => $found['status'] ?? null,
], JSON_PRETTY_PRINT) . "\n";