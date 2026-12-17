const db = require("../db");
const { encryptJson, decryptJson } = require("../lib/crypto");

const statements = {
  upsert: db.prepare(`
    INSERT INTO connections (channel, account_id, name, credentials, warning, connected_at)
    VALUES (@channel, @accountId, @name, @credentials, @warning, @connectedAt)
    ON CONFLICT (channel, account_id) DO UPDATE SET
      name = excluded.name, credentials = excluded.credentials,
      warning = excluded.warning, connected_at = excluded.connected_at`),
  updateCredentials: db.prepare(
    "UPDATE connections SET credentials = ? WHERE channel = ? AND account_id = ?",
  ),
  find: db.prepare("SELECT * FROM connections WHERE channel = ? AND account_id = ?"),
  list: db.prepare(
    "SELECT channel, account_id, name, warning, connected_at FROM connections ORDER BY connected_at",
  ),
  remove: db.prepare("DELETE FROM connections WHERE channel = ? AND account_id = ?"),
};

/** Public view: never includes credentials, so it is safe to send to the dashboard. */
const toPublic = (row) => ({
  channel: row.channel,
  accountId: row.account_id,
  name: row.name,
  warning: row.warning,
  connectedAt: row.connected_at,
});

module.exports = {
  save({ channel, accountId, name, credentials, warning = null }) {
    statements.upsert.run({
      channel,
      accountId,
      name,
      warning,
      credentials: encryptJson(credentials),
      connectedAt: Date.now(),
    });
  },
  updateCredentials(channel, accountId, credentials) {
    statements.updateCredentials.run(encryptJson(credentials), channel, accountId);
  },
  find(channel, accountId) {
    const row = statements.find.get(channel, accountId);
    return row ? { ...toPublic(row), credentials: decryptJson(row.credentials) } : null;
  },
  list: () => statements.list.all().map(toPublic),
  remove: (channel, accountId) => statements.remove.run(channel, accountId).changes > 0,
};
