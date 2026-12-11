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
