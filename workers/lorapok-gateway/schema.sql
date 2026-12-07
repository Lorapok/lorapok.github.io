-- Lorapok Labs Unified Microservice & Office Database Schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  health_url TEXT NOT NULL,
  category TEXT NOT NULL, -- 'core' | 'office' | 'commerce' | 'clinical' | 'ai'
  protocol TEXT NOT NULL DEFAULT 'REST',
  status TEXT NOT NULL DEFAULT 'active',
  version TEXT DEFAULT '1.0.0',
  last_checked_at TEXT,
  last_latency_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS service_events (
  id TEXT PRIMARY KEY,
  source_service TEXT NOT NULL,
  target_service TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'queued', -- 'queued' | 'delivered' | 'failed'
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (source_service) REFERENCES services(id)
);

CREATE INDEX IF NOT EXISTS idx_service_events_target ON service_events(target_service, created_at DESC);

CREATE TABLE IF NOT EXISTS office_documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL, -- 'SOP' | 'Architecture' | 'Runbook' | 'Legal' | 'Meeting Notes'
  content_md TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  pinned INTEGER NOT NULL DEFAULT 0,
  author_email TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_office_docs_category ON office_documents(category, updated_at DESC);

CREATE TABLE IF NOT EXISTS jitsi_rooms (
  id TEXT PRIMARY KEY,
  room_name TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  host_domain TEXT NOT NULL DEFAULT 'meet.lorapok.tech',
  lobby_enabled INTEGER NOT NULL DEFAULT 1,
  host_email TEXT NOT NULL,
  scheduled_for TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS news_items (
  id TEXT PRIMARY KEY,
  tag TEXT NOT NULL,
  headline TEXT NOT NULL,
  href TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
