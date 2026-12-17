const fs = require("fs");
const path = require("path");
const { legacyRiverbornPrompt } = require("../prompts/defaultPrompt");

const hasColumn = (db, table, column) =>
  db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column);

/**
 * Upgrades a single-tenant database in place. Idempotent: safe on every boot.
 * Existing accounts and chats move into a first organization, Riverborn, so nothing stops working.
 */
module.exports = function migrate(db) {
  db.transaction(() => {
    for (const table of ["connections", "conversations"]) {
      if (!hasColumn(db, table, "org_id")) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN org_id INTEGER REFERENCES organizations (id) ON DELETE CASCADE`);
      }
    }
    db.exec("CREATE INDEX IF NOT EXISTS connections_org ON connections (org_id)");
    db.exec("CREATE INDEX IF NOT EXISTS conversations_org ON conversations (org_id, updated_at DESC)");

    const hasLegacyData =
      db.prepare("SELECT 1 FROM connections WHERE org_id IS NULL UNION SELECT 1 FROM conversations WHERE org_id IS NULL").get();
    const isFirstBoot = !db.prepare("SELECT 1 FROM organizations").get();
    if (!isFirstBoot && !hasLegacyData) return;

    let orgId = Number(db.prepare("SELECT value FROM settings WHERE key = 'default_org_id'").get()?.value) || null;
    if (!orgId) {
      const savedPrompt = db.prepare("SELECT value FROM settings WHERE key = 'agent_prompt'").get()?.value;
      const knowledge = fs.readFileSync(path.join(__dirname, "../knowledge/riverborn.md"), "utf8");
      orgId = db
        .prepare("INSERT INTO organizations (name, prompt, knowledge, created_at) VALUES (?, ?, ?, ?)")
        .run("Riverborn", savedPrompt || legacyRiverbornPrompt, knowledge, Date.now()).lastInsertRowid;
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('default_org_id', ?)").run(String(orgId));
    }
    db.prepare("UPDATE connections SET org_id = ? WHERE org_id IS NULL").run(orgId);
    db.prepare("UPDATE conversations SET org_id = ? WHERE org_id IS NULL").run(orgId);
  })();
};
