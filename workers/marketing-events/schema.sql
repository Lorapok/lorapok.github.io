CREATE TABLE IF NOT EXISTS deliveries (
  product TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  locked_until INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  PRIMARY KEY (product, event_id)
);
CREATE INDEX IF NOT EXISTS deliveries_created_at ON deliveries (created_at);

CREATE TABLE IF NOT EXISTS consents (
  product TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (product, visitor_id)
);
CREATE INDEX IF NOT EXISTS consents_expires_at ON consents (expires_at);

CREATE TABLE IF NOT EXISTS event_quota (
  product TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  event_count INTEGER NOT NULL,
  PRIMARY KEY (product, visitor_id)
);
CREATE INDEX IF NOT EXISTS event_quota_window_start ON event_quota (window_start);
