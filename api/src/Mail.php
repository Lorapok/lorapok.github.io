<?php
declare(strict_types=1);

function mailbox_row_to_api(array $row): array
{
    return [
        'address' => $row['address'],
        'localPart' => $row['local_part'],
        'domain' => $row['domain'],
        'displayName' => $row['display_name'],
        'ownerUid' => $row['owner_uid'],
        'ownerEmail' => $row['owner_email'],
        'forwardTo' => $row['forward_to'],
        'avatarUrl' => $row['avatar_url'],
        'signature' => $row['signature'] ?? '',
        'status' => $row['status'],
        'publicKeyJwk' => $row['public_key_jwk'] ? json_decode($row['public_key_jwk'], true) : null,
        'encryptedPrivateKey' => $row['encrypted_private_key'] ? json_decode($row['encrypted_private_key'], true) : null,
        'keyVersion' => (int) $row['key_version'],
        'createdBy' => $row['created_by'],
        'createdAt' => $row['created_at'],
        'updatedAt' => $row['updated_at'],
    ];
}

function message_row_to_api(array $row): array
{
    $envelope = payload_decode($row['envelope_json']);
    return array_merge($envelope, [
        'id' => $row['id'],
        'mailbox' => $row['mailbox'],
        'threadId' => $row['thread_id'],
        'messageIdHeader' => $row['message_id_header'],
        'folder' => $row['folder'],
        'isRead' => (bool) $row['is_read'],
        'isStarred' => (bool) $row['is_starred'],
        'labels' => payload_decode($row['labels_json']),
        'senderAddress' => $row['sender_address'],
        'receivedAt' => $row['received_at'],
    ]);
}

function mailbox_is_admin(array $user): bool
{
    return in_array($user['role'] ?? '', ['super-admin', 'admin', 'owner'], true);
}

function assert_mailbox_access(array $user, string $address): void
{
    if (mailbox_is_admin($user)) {
        return;
    }
    $stmt = app_db()->prepare('SELECT owner_email FROM mailboxes WHERE address = ?');
    $stmt->execute([$address]);
    $row = $stmt->fetch();
    if (!$row || strtolower((string) $row['owner_email']) !== strtolower((string) $user['email'])) {
        json_out(['ok' => false, 'error' => 'This mailbox is not available to the signed-in Office user'], 403);
    }
}

function dispatch_mail(string $method, string $path): void
{
    $user = require_office_user();
    $pdo = app_db();
    $isAdmin = mailbox_is_admin($user);

    if ($method === 'GET' && $path === '/mail/mailboxes') {
        if ($isAdmin) {
            $stmt = $pdo->query('SELECT * FROM mailboxes ORDER BY address ASC');
        } else {
            $stmt = $pdo->prepare('SELECT * FROM mailboxes WHERE owner_email = ? ORDER BY address ASC');
            $stmt->execute([$user['email']]);
        }
        json_out([
            'ok' => true,
            'isSuperAdmin' => $isAdmin,
            'vapidPublicKey' => null,
            'mailboxes' => array_map('mailbox_row_to_api', $stmt->fetchAll()),
        ]);
    }

    if ($method === 'POST' && $path === '/mail/mailboxes') {
        if (!$isAdmin) {
            json_out(['ok' => false, 'error' => 'Only an Office admin can create a mailbox'], 403);
        }
        $body = read_json_body();
        $local = strtolower(preg_replace('/[^a-z0-9._-]/', '', (string) ($body['localPart'] ?? '')) ?? '');
        $address = $local . '@lorapok.tech';
        $now = gmdate('c');
        $stmt = $pdo->prepare('INSERT INTO mailboxes (address, local_part, domain, display_name, owner_uid, owner_email, forward_to, avatar_url, signature, status, key_version, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)');
        $stmt->execute([
            $address, $local, 'lorapok.tech', (string) ($body['displayName'] ?? $local),
            (string) ($body['ownerUid'] ?? ''), (string) ($body['ownerEmail'] ?? $user['email']),
            (string) ($body['forwardTo'] ?? ''), (string) ($body['avatarUrl'] ?? ''),
            (string) ($body['signature'] ?? ''), 'active', (string) $user['email'], $now, $now,
        ]);
        $stmt = $pdo->prepare('SELECT * FROM mailboxes WHERE address = ?');
        $stmt->execute([$address]);
        json_out(['ok' => true, 'mailbox' => mailbox_row_to_api($stmt->fetch())]);
    }

    if ($method === 'GET' && $path === '/mail/messages') {
        $mailbox = (string) ($_GET['mailbox'] ?? '');
        assert_mailbox_access($user, $mailbox);
        $folder = (string) ($_GET['folder'] ?? 'inbox');
        $stmt = $pdo->prepare('SELECT * FROM messages WHERE mailbox = ? AND folder = ? ORDER BY received_at DESC');
        $stmt->execute([$mailbox, $folder]);
        json_out(['ok' => true, 'messages' => array_map('message_row_to_api', $stmt->fetchAll())]);
    }

    if ($method === 'POST' && $path === '/mail/messages/send') {
        $body = read_json_body();
        $id = bin2hex(random_bytes(8));
        $now = gmdate('c');
        $stmt = $pdo->prepare('INSERT INTO messages (id, mailbox, thread_id, message_id_header, in_reply_to, folder, is_read, is_starred, labels_json, has_attachments, sender_address, sender_avatar_url, e2ee_mode, envelope_json, received_at) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $id,
            (string) ($body['mailbox'] ?? ''),
            (string) ($body['threadId'] ?? $id),
            '<' . $id . '@lorapok.tech>',
            $body['inReplyTo'] ?? null,
            'sent',
            '[]',
            empty($body['attachments']) ? 0 : 1,
            (string) $user['email'],
            '',
            'edge-e2ee',
            json_encode($body['sentEnvelope'] ?? $body, JSON_UNESCAPED_UNICODE),
            $now,
        ]);
        json_out(['ok' => true, 'messageIdHeader' => '<' . $id . '@lorapok.tech>', 'threadId' => (string) ($body['threadId'] ?? $id)]);
    }

    if ($method === 'POST' && $path === '/mail/messages/draft') {
        $body = read_json_body();
        $id = (string) ($body['draftId'] ?? bin2hex(random_bytes(8)));
        $now = gmdate('c');
        $stmt = $pdo->prepare('INSERT INTO messages (id, mailbox, thread_id, message_id_header, folder, is_read, is_starred, labels_json, has_attachments, sender_address, e2ee_mode, envelope_json, received_at) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([
            $id, (string) ($body['mailbox'] ?? ''), (string) ($body['threadId'] ?? $id),
            '<' . $id . '@lorapok.tech>', 'drafts', '[]', empty($body['hasAttachments']) ? 0 : 1,
            (string) $user['email'], 'edge-e2ee', json_encode($body['draftEnvelope'] ?? [], JSON_UNESCAPED_UNICODE), $now,
        ]);
        json_out(['ok' => true, 'draftId' => $id, 'threadId' => (string) ($body['threadId'] ?? $id)]);
    }

    if ($method === 'GET' && $path === '/mail/unread-summary') {
        $stmt = $pdo->prepare('SELECT * FROM messages WHERE is_read = 0 AND folder = ? ORDER BY received_at DESC LIMIT 20');
        $stmt->execute(['inbox']);
        $rows = $stmt->fetchAll();
        json_out([
            'ok' => true,
            'totalUnread' => count($rows),
            'byMailbox' => [],
            'recentUnread' => array_map('message_row_to_api', $rows),
        ]);
    }

    if (($method === 'PATCH' || $method === 'DELETE') && preg_match('#^/mail/mailboxes/([^/]+)$#', $path, $match)) {
        if (!$isAdmin) {
            json_out(['ok' => false, 'error' => 'Only an Office admin can change a mailbox'], 403);
        }
        $address = rawurldecode($match[1]);
        if ($method === 'DELETE') {
            $pdo->prepare('DELETE FROM mailboxes WHERE address = ?')->execute([$address]);
            json_out(['ok' => true]);
        }
        $body = read_json_body();
        $current = $pdo->prepare('SELECT * FROM mailboxes WHERE address = ?');
        $current->execute([$address]);
        $row = $current->fetch();
        if (!$row) {
            json_out(['ok' => false, 'error' => 'Mailbox not found'], 404);
        }
        $pdo->prepare('UPDATE mailboxes SET owner_email = ?, forward_to = ?, status = ?, display_name = ?, updated_at = ? WHERE address = ?')->execute([
            (string) ($body['ownerEmail'] ?? $row['owner_email']),
            (string) ($body['forwardTo'] ?? $row['forward_to']),
            (string) ($body['status'] ?? $row['status']),
            (string) ($body['displayName'] ?? $row['display_name']),
            gmdate('c'),
            $address,
        ]);
        $current->execute([$address]);
        json_out(['ok' => true, 'mailbox' => mailbox_row_to_api($current->fetch())]);
    }

    if ($method === 'PUT' && preg_match('#^/mail/mailboxes/([^/]+)/(keys|profile)$#', $path, $match)) {
        $address = rawurldecode($match[1]);
        assert_mailbox_access($user, $address);
        $body = read_json_body();
        if ($match[2] === 'keys') {
            $pdo->prepare('UPDATE mailboxes SET public_key_jwk = ?, encrypted_private_key = ?, updated_at = ? WHERE address = ?')->execute([
                json_encode($body['publicKeyJwk'] ?? null),
                json_encode($body['encryptedPrivateKey'] ?? null),
                gmdate('c'),
                $address,
            ]);
        } else {
            $pdo->prepare('UPDATE mailboxes SET avatar_url = ?, display_name = ?, signature = ?, updated_at = ? WHERE address = ?')->execute([
                (string) ($body['avatarUrl'] ?? ''),
                (string) ($body['displayName'] ?? ''),
                (string) ($body['signature'] ?? ''),
                gmdate('c'),
                $address,
            ]);
        }
        json_out(['ok' => true]);
    }

    if (($method === 'PATCH' || $method === 'DELETE') && preg_match('#^/mail/messages/([^/]+)$#', $path, $match)) {
        $stmt = $pdo->prepare('SELECT * FROM messages WHERE id = ?');
        $stmt->execute([$match[1]]);
        $row = $stmt->fetch();
        if (!$row) {
            json_out(['ok' => false, 'error' => 'Message not found'], 404);
        }
        assert_mailbox_access($user, (string) $row['mailbox']);
        if ($method === 'DELETE') {
            $pdo->prepare('DELETE FROM messages WHERE id = ?')->execute([$match[1]]);
            json_out(['ok' => true]);
        }
        $body = read_json_body();
        $pdo->prepare('UPDATE messages SET is_read = ?, is_starred = ?, folder = ?, labels_json = ?, snoozed_until = ? WHERE id = ?')->execute([
            array_key_exists('isRead', $body) ? (int) (bool) $body['isRead'] : (int) $row['is_read'],
            array_key_exists('isStarred', $body) ? (int) (bool) $body['isStarred'] : (int) $row['is_starred'],
            (string) ($body['folder'] ?? $row['folder']),
            json_encode($body['labels'] ?? payload_decode($row['labels_json'])),
            $body['snoozedUntil'] ?? $row['snoozed_until'],
            $match[1],
        ]);
        json_out(['ok' => true]);
    }

    if ($method === 'POST' && $path === '/mail/push/subscribe') {
        json_out(['ok' => true, 'push' => 'unsupported-on-shared-host']);
    }

    if ($method === 'GET' && $path === '/mail/audit') {
        $stmt = $pdo->query('SELECT * FROM mailbox_audit ORDER BY created_at DESC LIMIT 100');
        json_out(['ok' => true, 'audit' => $stmt->fetchAll()]);
    }

    json_out(['ok' => false, 'error' => 'Mailbox route not found'], 404);
}
