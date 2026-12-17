const db = require("../db");

const EVENT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const statements = {
  upsert: db.prepare(`
    INSERT INTO conversations (org_id, channel, account_id, contact_id, contact_name, updated_at)
    VALUES (@orgId, @channel, @accountId, @contactId, @contactName, @now)
    ON CONFLICT (channel, account_id, contact_id) DO UPDATE SET
      contact_name = COALESCE(excluded.contact_name, contact_name), updated_at = excluded.updated_at
    WHERE conversations.org_id = excluded.org_id
    RETURNING *`),
  // An account that moved to another organization leaves its old chats with the old one.
  archive: db.prepare(`
    UPDATE conversations SET account_id = account_id || '#archived-' || id
    WHERE channel = @channel AND account_id = @accountId AND contact_id = @contactId AND org_id <> @orgId`),
  find: db.prepare("SELECT * FROM conversations WHERE id = ? AND org_id = ?"),
  list: db.prepare(`
    SELECT c.*, m.role, m.content, m.status, m.created_at AS message_at
    FROM conversations c
    LEFT JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE conversation_id = c.id)
    WHERE c.org_id = ?
    ORDER BY c.updated_at DESC LIMIT 500`),
  touch: db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?"),
  addMessage: db.prepare(`
    INSERT INTO messages (conversation_id, role, content, status, error, created_at)
    VALUES (@conversationId, @role, @content, @status, @error, @now) RETURNING *`),
  recent: db.prepare(
    "SELECT * FROM (SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id",
  ),
  remove: db.prepare("DELETE FROM conversations WHERE id = ? AND org_id = ?"),
  removeAll: db.prepare("DELETE FROM conversations WHERE org_id = ?"),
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
  orgId: row.org_id,
  platform: row.channel,
  accountId: row.account_id,
  contactId: row.contact_id,
  contactName: row.contact_name,
  updatedAt: row.updated_at,
});

module.exports = {
  open({ orgId, channel, accountId, contactId, contactName = null }) {
    if (!orgId) throw new Error("conversations.open needs an orgId.");
    const params = { orgId, channel, accountId, contactId, contactName, now: Date.now() };
    return toConversation(
      db.transaction(() => {
        statements.archive.run(params);
        return statements.upsert.get(params);
      })(),
    );
  },
  find(id, orgId) {
    const row = statements.find.get(id, orgId);
    return row ? toConversation(row) : null;
  },
  list: (orgId) =>
    statements.list.all(orgId).map((row) => ({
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
  remove: (id, orgId) => statements.remove.run(id, orgId).changes > 0,
  removeAll: (orgId) => statements.removeAll.run(orgId),

  /** Returns true only the first time an event id is seen. */
  claimEvent: (eventId) => statements.claimEvent.run(eventId, Date.now()).changes === 1,
  pruneEvents: () => statements.pruneEvents.run(Date.now() - EVENT_RETENTION_MS),
};
