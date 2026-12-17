const db = require("../db");

const statements = {
  create: db.prepare("INSERT INTO organizations (name, created_at) VALUES (?, ?) RETURNING *"),
  find: db.prepare("SELECT * FROM organizations WHERE id = ?"),
  // Counts only: the super admin manages organizations but never reads their conversations.
  list: db.prepare(`
    SELECT o.id, o.name, o.status, o.created_at, u.email AS admin_email,
      (SELECT COUNT(*) FROM connections c WHERE c.org_id = o.id) AS connection_count
    FROM organizations o LEFT JOIN users u ON u.org_id = o.id
    ORDER BY o.created_at`),
  channelsOf: db.prepare("SELECT channel, COUNT(*) AS count FROM connections WHERE org_id = ? GROUP BY channel"),
  rename: db.prepare("UPDATE organizations SET name = ? WHERE id = ?"),
  setStatus: db.prepare("UPDATE organizations SET status = ? WHERE id = ?"),
  setAgent: db.prepare("UPDATE organizations SET prompt = ?, knowledge = ? WHERE id = ?"),
  remove: db.prepare("DELETE FROM organizations WHERE id = ?"),
  defaultId: db.prepare("SELECT value FROM settings WHERE key = 'default_org_id'"),
};

const toOrganization = (row) => ({
  id: row.id,
  name: row.name,
  status: row.status,
  prompt: row.prompt,
  knowledge: row.knowledge,
  createdAt: row.created_at,
});

module.exports = {
  create: (name) => toOrganization(statements.create.get(name, Date.now())),
  find(id) {
    const row = statements.find.get(id);
    return row ? toOrganization(row) : null;
  },
  list: () =>
    statements.list.all().map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      createdAt: row.created_at,
      adminEmail: row.admin_email,
      connectionCount: row.connection_count,
      channels: Object.fromEntries(statements.channelsOf.all(row.id).map((c) => [c.channel, c.count])),
    })),
  rename: (id, name) => statements.rename.run(name, id).changes > 0,
  setStatus: (id, status) => statements.setStatus.run(status, id).changes > 0,
  setAgent: (id, { prompt, knowledge }) => statements.setAgent.run(prompt, knowledge, id).changes > 0,
  remove: (id) => statements.remove.run(id).changes > 0,
  /** The organization that owns accounts configured in .env (such as the WhatsApp number). */
  defaultId: () => Number(statements.defaultId.get()?.value) || null,
};
