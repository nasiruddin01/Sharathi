-- A connected business account: a Facebook Page, Instagram account, X account, etc.
CREATE TABLE IF NOT EXISTS connections (
  channel       TEXT NOT NULL,
  account_id    TEXT NOT NULL,
  name          TEXT NOT NULL,
  credentials   TEXT NOT NULL, -- AES-256-GCM encrypted JSON
  warning       TEXT,
  connected_at  INTEGER NOT NULL,
  PRIMARY KEY (channel, account_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id           INTEGER PRIMARY KEY,
  channel      TEXT NOT NULL,
  account_id   TEXT NOT NULL,
  contact_id   TEXT NOT NULL,
  contact_name TEXT,
  updated_at   INTEGER NOT NULL,
  UNIQUE (channel, account_id, contact_id)
);
CREATE INDEX IF NOT EXISTS conversations_updated ON conversations (updated_at DESC);

CREATE TABLE IF NOT EXISTS messages (
  id              INTEGER PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'ok', -- ok | failed | simulated
  error           TEXT,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages (conversation_id, id);

-- Platforms redeliver webhooks; remembering event ids prevents double replies.
CREATE TABLE IF NOT EXISTS processed_events (
  id         TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
