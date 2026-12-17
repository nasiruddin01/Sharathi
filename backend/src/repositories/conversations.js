const db = require("../db");

const EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const statements = {
  upsert: db.prepare(`
    INSERT INTO conversations (channel, account_id, contact_id, contact_name, updated_at)
    VALUES (@channel, @accountId, @contactId, @contactName, @now)
    ON CONFLICT (channel, account_id, contact_id) DO UPDATE SET
      contact_name = COALESCE(excluded.contact_name, contact_name), updated_at = excluded.updated_at
    RETURNING *`),
  find: db.prepare("SELECT * FROM conversations WHERE id = ?"),
  list: db.prepare(`
    SELECT c.*, m.role, m.content, m.status, m.created_at AS message_at
    FROM conversations c
    LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE conversation_id = c.id)
    ORDER BY c.updated_at DESC LIMIT 500`),
  touch: db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?"),
  addMessage: db.prepare(`
    INSERT INTO messages (conversation_id, role, content, status, error, created_at)
    VALUES (@conversationId, @role, @content, @status, @error, @now) RETURNING *`),
  recent: db.prepare(
    "SELECT * FROM (SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id",
  ),
  remove: db.prepare("DELETE FROM conversations WHERE id = ?"),
  removeAll: db.prepare("DELETE FROM conversations"),
  claimEvent: db.prepare("INSERT OR IGNORE INTO processed_events (id, created_at) VALUES (?, ?)"),
  pruneEvents: db.prepare("DELETE FROM processed_events WHERE created_at < ?"),
};

const toMessage = (row) => ({
  id: row.id,
  role: row.role,
  content: row.content,
  status: row.status,
  error: row.error,
  timestamp: row.created_at,
});

const toConversation = (row) => ({
  id: row.id,
  platform: row.channel,
  accountId: row.account_id,
  contactId: row.contact_id,
  contactName: row.contact_name,
  updatedAt: row.updated_at,
});

module.exports = {
  open({ channel, accountId, contactId, contactName = null }) {
    return toConversation(
      statements.upsert.get({ channel, accountId, contactId, contactName, now: Date.now() }),
    );
  },
  find(id) {
    const row = statements.find.get(id);
    return row ? toConversation(row) : null;
  },
  list: () =>
    statements.list.all().map((row) => ({
      ...toConversation(row),
      lastMessage: row.role
        ? { role: row.role, content: row.content, status: row.status, timestamp: row.message_at }
        : null,
    })),
  addMessage(conversationId, { role, content, status = "ok", error = null }) {
    const now = Date.now();
    statements.touch.run(now, conversationId);
    return toMessage(statements.addMessage.get({ conversationId, role, content, status, error, now }));
  },
  messages: (conversationId, limit = 200) => statements.recent.all(conversationId, limit).map(toMessage),
  remove: (id) => statements.remove.run(id).changes > 0,
  removeAll: () => statements.removeAll.run(),

  /** Returns true only the first time an event id is seen. */
  claimEvent: (eventId) => statements.claimEvent.run(eventId, Date.now()).changes === 1,
  pruneEvents: () => statements.pruneEvents.run(Date.now() - EVENT_RETENTION_MS),
};
