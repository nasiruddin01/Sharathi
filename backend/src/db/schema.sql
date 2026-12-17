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

-- A customer workspace. Every connection and conversation belongs to exactly one.
CREATE TABLE IF NOT EXISTS organizations (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  prompt     TEXT,                       -- NULL uses the generic default
  knowledge  TEXT NOT NULL DEFAULT '',   -- company and product facts the agent may use
  created_at INTEGER NOT NULL
);

-- super_admin manages organizations only; org_admin runs exactly one organization.
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('super_admin', 'org_admin')),
  org_id        INTEGER UNIQUE REFERENCES organizations (id) ON DELETE CASCADE,
  created_at    INTEGER NOT NULL,
  CHECK ((role = 'super_admin') = (org_id IS NULL))
);
