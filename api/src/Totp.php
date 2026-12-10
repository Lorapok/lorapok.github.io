<?php
declare(strict_types=1);

function totp_secret(int $bytes = 20): string
{
    return totp_base32(random_bytes($bytes));
}

function totp_base32(string $bytes): string
{
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $bits = '';
    foreach (str_split($bytes) as $char) {
        $bits .= str_pad(decbin(ord($char)), 8, '0', STR_PAD_LEFT);
    }
    $out = '';
    foreach (str_split($bits, 5) as $chunk) {
        if (strlen($chunk) < 5) {
            $chunk = str_pad($chunk, 5, '0', STR_PAD_RIGHT);
        }
        $out .= $alphabet[bindec($chunk)];
    }
    return $out;
}

function totp_decode(string $secret): string
{
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $secret = strtoupper(preg_replace('/[^A-Z2-7]/', '', $secret) ?? '');
    $bits = '';
    foreach (str_split($secret) as $char) {
        $pos = strpos($alphabet, $char);
        if ($pos === false) {
            continue;
        }
        $bits .= str_pad(decbin($pos), 5, '0', STR_PAD_LEFT);
    }
    $bytes = '';
    foreach (str_split($bits, 8) as $chunk) {
        if (strlen($chunk) === 8) {
            $bytes .= chr(bindec($chunk));
        }
    }
    return $bytes;
}

function totp_code(string $secret, ?int $time = null, int $period = 30, int $digits = 6): string
{
    $time = $time ?? time();
    $counter = pack('N*', 0) . pack('N*', intdiv($time, $period));
    $hash = hash_hmac('sha1', $counter, totp_decode($secret), true);
    $offset = ord(substr($hash, -1)) & 0x0f;
    $binary = unpack('N', substr($hash, $offset, 4))[1] & 0x7fffffff;
    return str_pad((string) ($binary % (10 ** $digits)), $digits, '0', STR_PAD_LEFT);
}

function totp_verify(string $secret, string $code, int $window = 1): bool
{
    if (!preg_match('/^\d{6}$/', $code)) {
        return false;
    }
    $now = time();
    for ($i = -$window; $i <= $window; $i++) {
        if (hash_equals(totp_code($secret, $now + ($i * 30)), $code)) {
            return true;
        }
    }
    return false;
}

function totp_uri(string $secret, string $email): string
{
    return 'otpauth://totp/' . rawurlencode('Lorapok Labs Office:' . $email)
        . '?secret=' . rawurlencode($secret)
        . '&issuer=' . rawurlencode('Lorapok Labs Office')
        . '&algorithm=SHA1&digits=6&period=30';
}
