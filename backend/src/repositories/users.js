const db = require("../db");
const { hashPassword } = require("../lib/crypto");

const statements = {
  create: db.prepare(`
    INSERT INTO users (email, password_hash, role, org_id, created_at)
    VALUES (@email, @passwordHash, @role, @orgId, @now) RETURNING *`),
  find: db.prepare("SELECT * FROM users WHERE id = ?"),
  findByEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
  findByOrg: db.prepare("SELECT * FROM users WHERE org_id = ?"),
  setPassword: db.prepare("UPDATE users SET password_hash = ? WHERE id = ?"),
  countSuperAdmins: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin'"),
};

const toUser = (row) =>
  row && {
    id: row.id,
    email: row.email,
    role: row.role,
    orgId: row.org_id,
    passwordHash: row.password_hash,
  };

const normalizeEmail = (email) => String(email || "").trim().toLowerCase();

module.exports = {
  normalizeEmail,
  create: ({ email, password, role, orgId = null }) =>
    toUser(
      statements.create.get({
        email: normalizeEmail(email),
        passwordHash: hashPassword(password),
        role,
        orgId,
        now: Date.now(),
      }),
    ),
  find: (id) => toUser(statements.find.get(id)),
  findByEmail: (email) => toUser(statements.findByEmail.get(normalizeEmail(email))),
  findByOrg: (orgId) => toUser(statements.findByOrg.get(orgId)),
  setPassword: (id, password) => statements.setPassword.run(hashPassword(password), id).changes > 0,
  hasSuperAdmin: () => statements.countSuperAdmins.get().n > 0,
};
