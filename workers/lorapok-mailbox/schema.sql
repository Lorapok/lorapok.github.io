CREATE TABLE IF NOT EXISTS mailboxes (
  address TEXT PRIMARY KEY,
  local_part TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT 'lorapok.tech',
  display_name TEXT NOT NULL DEFAULT '',
  owner_uid TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL,
  forward_to TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  signature TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  public_key_jwk TEXT,
  encrypted_private_key TEXT,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mailboxes_owner_email ON mailboxes(owner_email);
CREATE INDEX IF NOT EXISTS idx_mailboxes_owner_uid ON mailboxes(owner_uid);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  mailbox TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  message_id_header TEXT NOT NULL,
  in_reply_to TEXT,
  folder TEXT NOT NULL DEFAULT 'inbox',
  is_read INTEGER NOT NULL DEFAULT 0,
  is_starred INTEGER NOT NULL DEFAULT 0,
  labels TEXT NOT NULL DEFAULT '[]',
  snoozed_until TEXT,
  has_attachments INTEGER NOT NULL DEFAULT 0,
  sender_address TEXT NOT NULL,
  sender_avatar_url TEXT NOT NULL DEFAULT '',
  e2ee_mode TEXT NOT NULL DEFAULT 'edge-e2ee',
  envelope_json TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_mailbox_folder ON messages(mailbox, folder, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(mailbox, thread_id);
CREATE INDEX IF NOT EXISTS idx_messages_msgid ON messages(message_id_header);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  mailbox TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_push_mailbox ON push_subscriptions(mailbox);

CREATE TABLE IF NOT EXISTS mailbox_audit (
  id TEXT PRIMARY KEY,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target_mailbox TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON mailbox_audit(created_at DESC);
