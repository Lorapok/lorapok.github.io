<?php
declare(strict_types=1);

function office_super_admin_email(): string
{
    $configured = app_config()['office_super_admin_email'] ?? 'mdshuvo40@gmail.com';
    return strtolower(trim((string) $configured));
}

function enforce_office_identity_policy(array $user): array
{
    $email = strtolower((string) ($user['email'] ?? ''));
    if ($email !== '' && $email === office_super_admin_email()) {
        $user['role'] = 'super-admin';
        $user['status'] = 'active';
    }
    return $user;
}

function sync_user_identity_policy(array $user): array
{
    $user = enforce_office_identity_policy($user);
    $id = (string) ($user['id'] ?? '');
    if ($id === '') {
        return $user;
    }
    $stored = get_record('users', $id) ?? [];
    if (
        ($stored['role'] ?? '') !== ($user['role'] ?? '')
        || ($stored['status'] ?? '') !== ($user['status'] ?? '')
    ) {
        save_record('users', $id, array_merge($stored, $user), true);
    }
    return $user;
}

function current_user(): ?array
{
    $id = $_SESSION['uid'] ?? null;
    if (!is_string($id) || $id === '') {
        return null;
    }
    $user = get_record('users', $id);
    if (!$user) {
        return null;
    }
    $user = sync_user_identity_policy($user);
    $user['totpVerified'] = !empty($_SESSION['totp_verified']) && $_SESSION['totp_verified'] === $id;
    $user['totpEnrolled'] = !empty($user['totpSecret']);
    unset($user['totpSecret']);
    return $user;
}

function require_office_user(): array
{
    $user = current_user();
    if (!$user || ($user['status'] ?? '') !== 'active' || empty($user['totpVerified'])) {
        json_out(['ok' => false, 'error' => 'Office sign-in required'], 401);
    }
    return $user;
}

function session_payload(): array
{
    $user = current_user();
    return [
        'ok' => true,
        'mode' => 'chemicloud',
        'user' => $user,
    ];
}

function auth_google_config(): void
{
    $config = app_config();
    $apiKey = (string) ($config['firebase_web_api_key'] ?? '');
    $projectId = (string) ($config['firebase_project_id'] ?? 'lorapok-labs');
    if ($apiKey === '') {
        json_out(['ok' => false, 'error' => 'Google sign-in is not configured on this host'], 503);
    }
    json_out(['ok' => true, 'flow' => 'firebase', 'projectId' => $projectId]);
}

function jwt_payload_unverified(string $jwt): ?array
{
    $parts = explode('.', $jwt);
    if (count($parts) !== 3) {
        return null;
    }
    $payload = json_decode(base64url_decode($parts[1]) ?: '', true);
    return is_array($payload) ? $payload : null;
}

function base64url_decode(string $data): string
{
    $remainder = strlen($data) % 4;
    if ($remainder > 0) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    $decoded = base64_decode(strtr($data, '-_', '+/'), true);
    return $decoded === false ? '' : $decoded;
}

function verify_firebase_id_token(string $idToken): array
{
    $config = app_config();
    $apiKey = (string) ($config['firebase_web_api_key'] ?? '');
    if ($apiKey === '' || strlen($idToken) < 100 || strlen($idToken) > 16384) {
        json_out(['ok' => false, 'error' => 'Firebase sign-in is not configured on this host'], 503);
    }
    $context = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => "Content-Type: application/json\r\n",
            'content' => json_encode(['idToken' => $idToken]),
            'timeout' => 15,
        ],
    ]);
    $raw = file_get_contents(
        'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' . rawurlencode($apiKey),
        false,
        $context
    );
    $data = json_decode($raw ?: '', true);
    if (!is_array($data) || empty($data['users'][0]) || !empty($data['error'])) {
        json_out(['ok' => false, 'error' => 'Google could not verify this sign-in'], 401);
    }
    $account = $data['users'][0];
    $email = strtolower((string) ($account['email'] ?? ''));
    $sub = (string) ($account['localId'] ?? '');
    $verified = filter_var($account['emailVerified'] ?? false, FILTER_VALIDATE_BOOLEAN);
    if ($email === '' || $sub === '' || !$verified) {
        json_out(['ok' => false, 'error' => 'A verified Google email is required'], 401);
    }
    return [
        'email' => $email,
        'sub' => $sub,
        'name' => (string) ($account['displayName'] ?? explode('@', $email)[0]),
        'picture' => (string) ($account['photoUrl'] ?? ''),
    ];
}

function resolve_google_signin_profile(string $credential): array
{
    $payload = jwt_payload_unverified($credential);
    $issuer = (string) ($payload['iss'] ?? '');
    if (str_starts_with($issuer, 'https://securetoken.google.com/')) {
        return verify_firebase_id_token($credential);
    }
    return verify_google_id_token($credential);
}

function verify_google_id_token(string $credential): array
{
    $config = app_config();
    $clientId = (string) ($config['google_client_id'] ?? '');
    if ($clientId === '' || strlen($credential) < 100 || strlen($credential) > 8192) {
        json_out(['ok' => false, 'error' => 'Google sign-in is not configured on this host'], 503);
    }
    $context = stream_context_create(['http' => ['timeout' => 15]]);
    $raw = file_get_contents(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' . rawurlencode($credential),
        false,
        $context
    );
    $token = json_decode($raw ?: '', true);
    if (!is_array($token)) {
        json_out(['ok' => false, 'error' => 'Google could not verify this sign-in'], 401);
    }
    if (!empty($token['error_description']) || !empty($token['error'])) {
        json_out(['ok' => false, 'error' => 'Google could not verify this sign-in'], 401);
    }
    $aud = (string) ($token['aud'] ?? '');
    $email = strtolower((string) ($token['email'] ?? ''));
    $sub = (string) ($token['sub'] ?? '');
    $verified = $token['email_verified'] ?? false;
    if (!hash_equals($clientId, $aud) || $email === '' || $sub === '' || !in_array($verified, [true, 1, '1', 'true'], true)) {
        json_out(['ok' => false, 'error' => 'A verified Google email is required'], 401);
    }
    return [
        'email' => $email,
        'sub' => $sub,
        'name' => (string) ($token['name'] ?? explode('@', $email)[0]),
        'picture' => (string) ($token['picture'] ?? ''),
    ];
}

function provision_google_user(array $profile): array
{
    $email = strtolower((string) ($profile['email'] ?? ''));
    $sub = (string) ($profile['sub'] ?? ($profile['id'] ?? ''));
    if ($email === '' || $sub === '') {
        json_out(['ok' => false, 'error' => 'A verified Google email is required'], 400);
    }
    $existing = find_user_by_email($email) ?? get_record('users', $sub);
    $invite = null;
    foreach (list_records('office_invites') as $row) {
        if (strtolower((string) ($row['email'] ?? '')) === $email && ($row['status'] ?? '') === 'invited') {
            $invite = $row;
        }
    }
    $user = $existing ?? [
        'id' => $sub,
        'email' => $email,
        'displayName' => (string) ($profile['name'] ?? explode('@', $email)[0]),
        'photoURL' => (string) ($profile['picture'] ?? ''),
        'role' => $invite['role'] ?? 'viewer',
        'status' => $invite ? 'active' : 'pending',
    ];
    $user['id'] = $existing['id'] ?? $sub;
    $user['email'] = $email;
    $user['displayName'] = $user['displayName'] ?? (string) ($profile['name'] ?? '');
    $user['photoURL'] = (string) ($profile['picture'] ?? ($user['photoURL'] ?? ''));
    $user['lastLogin'] = gmdate('c');
    $user = enforce_office_identity_policy($user);
    save_record('users', $user['id'], $user, true);
    if ($invite) {
        $invite['status'] = 'accepted';
        $invite['acceptedUid'] = $user['id'];
        save_record('office_invites', (string) $invite['id'], $invite, true);
    }
    $_SESSION['uid'] = $user['id'];
    $_SESSION['totp_verified'] = '';
    return $user;
}

function auth_google_token(string $credential): void
{
    $profile = resolve_google_signin_profile($credential);
    provision_google_user($profile);
    $user = current_user();
    json_out(['ok' => true, 'user' => $user]);
}

function auth_google_start(): void
{
    $config = app_config();
    if ($config['google_client_id'] === '' || $config['google_redirect_uri'] === '') {
        json_out(['ok' => false, 'error' => 'Google sign-in is not configured on this host'], 503);
    }
    $state = bin2hex(random_bytes(16));
    $_SESSION['oauth_state'] = $state;
    $query = http_build_query([
        'client_id' => $config['google_client_id'],
        'redirect_uri' => $config['google_redirect_uri'],
        'response_type' => 'code',
        'scope' => 'openid email profile',
        'state' => $state,
        'prompt' => 'select_account',
    ]);
    header('Location: https://accounts.google.com/o/oauth2/v2/auth?' . $query);
    exit;
}

function auth_google_callback(): void
{
    $config = app_config();
    $state = $_GET['state'] ?? '';
    if (!is_string($state) || !hash_equals((string) ($_SESSION['oauth_state'] ?? ''), $state)) {
        json_out(['ok' => false, 'error' => 'Sign-in state did not match'], 400);
    }
    unset($_SESSION['oauth_state']);
    $code = $_GET['code'] ?? '';
    if (!is_string($code) || $code === '') {
        json_out(['ok' => false, 'error' => 'Google did not return a sign-in code'], 400);
    }
    $token = http_post_form('https://oauth2.googleapis.com/token', [
        'code' => $code,
        'client_id' => $config['google_client_id'],
        'client_secret' => $config['google_client_secret'],
        'redirect_uri' => $config['google_redirect_uri'],
        'grant_type' => 'authorization_code',
    ]);
    $profile = http_get_json('https://www.googleapis.com/oauth2/v2/userinfo', $token['access_token'] ?? '');
    $email = strtolower((string) ($profile['email'] ?? ''));
    $sub = (string) ($profile['id'] ?? '');
    if ($email === '' || $sub === '' || empty($profile['verified_email'])) {
        json_out(['ok' => false, 'error' => 'A verified Google email is required'], 400);
    }
    provision_google_user([
        'email' => $email,
        'sub' => $sub,
        'name' => (string) ($profile['name'] ?? ''),
        'picture' => (string) ($profile['picture'] ?? ''),
    ]);
    header('Location: ' . rtrim($config['app_origin'], '/') . '/office/');
    exit;
}

function http_post_form(string $url, array $fields): array
{
    $context = stream_context_create([
        'http' => [
            'method' => 'POST',
            'header' => "Content-Type: application/x-www-form-urlencoded\r\n",
            'content' => http_build_query($fields),
            'timeout' => 15,
        ],
    ]);
    $raw = file_get_contents($url, false, $context);
    $data = json_decode($raw ?: '', true);
    return is_array($data) ? $data : [];
}

function http_get_json(string $url, string $token): array
{
    $context = stream_context_create([
        'http' => [
            'method' => 'GET',
            'header' => "Authorization: Bearer {$token}\r\n",
            'timeout' => 15,
        ],
    ]);
    $raw = file_get_contents($url, false, $context);
    $data = json_decode($raw ?: '', true);
    return is_array($data) ? $data : [];
}

function totp_begin(): void
{
    $user = current_user();
    if (!$user) {
        json_out(['ok' => false, 'error' => 'Sign in first'], 401);
    }
    $secret = totp_secret();
    $_SESSION['pending_totp_secret'] = $secret;
    $uri = totp_uri($secret, (string) $user['email']);
    json_out(['ok' => true, 'secretKey' => $secret, 'otpauth' => $uri]);
}

function totp_confirm(string $code): void
{
    $user = current_user();
    $secret = $_SESSION['pending_totp_secret'] ?? '';
    if (!$user || !is_string($secret) || $secret === '') {
        json_out(['ok' => false, 'error' => 'Start authenticator enrollment first'], 400);
    }
    if (!totp_verify($secret, $code)) {
        json_out(['ok' => false, 'error' => 'That authenticator code is not valid'], 400);
    }
    $full = get_record('users', $user['id']) ?? $user;
    $full['totpSecret'] = $secret;
    save_record('users', $user['id'], $full, true);
    set_user_totp_secret($user['id'], $secret);
    unset($_SESSION['pending_totp_secret']);
    $_SESSION['totp_verified'] = $user['id'];
    json_out(['ok' => true]);
}

function totp_verify_login(string $code): void
{
    $user = current_user();
    if (!$user) {
        json_out(['ok' => false, 'error' => 'Sign in first'], 401);
    }
    $stored = find_user_by_email((string) $user['email']);
    $secret = $stored['totpSecret'] ?? '';
    if (!is_string($secret) || $secret === '' || !totp_verify($secret, $code)) {
        json_out(['ok' => false, 'error' => 'That authenticator code is not valid'], 400);
    }
    $_SESSION['totp_verified'] = $user['id'];
    json_out(['ok' => true]);
}
