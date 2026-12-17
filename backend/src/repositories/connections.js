const db = require("../db");
const { encryptJson, decryptJson } = require("../lib/crypto");

const statements = {
  // The WHERE keeps an account with the organization that connected it first.
  upsert: db.prepare(`
    INSERT INTO connections (channel, account_id, org_id, name, credentials, warning, connected_at)
    VALUES (@channel, @accountId, @orgId, @name, @credentials, @warning, @connectedAt)
    ON CONFLICT (channel, account_id) DO UPDATE SET
      name = excluded.name, credentials = excluded.credentials,
      warning = excluded.warning, connected_at = excluded.connected_at
    WHERE connections.org_id = excluded.org_id`),
  updateCredentials: db.prepare(
    "UPDATE connections SET credentials = ? WHERE channel = ? AND account_id = ?",
  ),
  find: db.prepare("SELECT * FROM connections WHERE channel = ? AND account_id = ?"),
  list: db.prepare(
    "SELECT channel, account_id, org_id, name, warning, connected_at FROM connections WHERE org_id = ? ORDER BY connected_at",
  ),
  listWithCredentials: db.prepare("SELECT * FROM connections WHERE org_id = ?"),
  remove: db.prepare("DELETE FROM connections WHERE channel = ? AND account_id = ?"),
};

/** Public view: never includes credentials, so it is safe to send to the dashboard. */
const toPublic = (row) => ({
  channel: row.channel,
  accountId: row.account_id,
  orgId: row.org_id,
  name: row.name,
  warning: row.warning,
  connectedAt: row.connected_at,
});
const withCredentials = (row) => ({ ...toPublic(row), credentials: decryptJson(row.credentials) });

module.exports = {
  /**
   * Saves an account for an organization. Returns false, and changes nothing, when another
   * organization already connected the same account: one account belongs to one organization.
   */
  save({ orgId, channel, accountId, name, credentials, warning = null }) {
    if (!orgId) throw new Error("connections.save needs an orgId.");
    const result = statements.upsert.run({
      orgId,
      channel,
      accountId,
      name,
      warning,
      credentials: encryptJson(credentials),
      connectedAt: Date.now(),
    });
    return result.changes > 0;
  },
  updateCredentials(channel, accountId, credentials) {
    statements.updateCredentials.run(encryptJson(credentials), channel, accountId);
  },
  find(channel, accountId) {
    const row = statements.find.get(channel, accountId);
    return row ? withCredentials(row) : null;
  },
  list: (orgId) => statements.list.all(orgId).map(toPublic),
  listWithCredentials: (orgId) => statements.listWithCredentials.all(orgId).map(withCredentials),
  remove: (channel, accountId) => statements.remove.run(channel, accountId).changes > 0,
};
