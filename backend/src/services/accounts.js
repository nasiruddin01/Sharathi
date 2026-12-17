const config = require("../config");
const db = require("../db");
const users = require("../repositories/users");
const organizations = require("../repositories/organizations");
const { HttpError } = require("../lib/errors");
const log = require("../lib/logger")("accounts");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 10;

function validateCredentials(email, password) {
  if (typeof email !== "string" || !EMAIL.test(email.trim())) throw new HttpError(400, "Enter a valid email.");
  if (typeof password !== "string" || password.length < MIN_PASSWORD || password.length > 200) {
    throw new HttpError(400, `Use a password of at least ${MIN_PASSWORD} characters.`);
  }
  if (users.findByEmail(email)) throw new HttpError(409, "An account with this email already exists.");
}

function validateName(name) {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed.length < 2 || trimmed.length > 80) {
    throw new HttpError(400, "Organization name must be 2-80 characters.");
  }
  return trimmed;
}

/** Creates an organization together with its one admin, atomically. */
function createOrganization({ name, adminEmail, adminPassword }) {
  const orgName = validateName(name);
  validateCredentials(adminEmail, adminPassword);
  return db.transaction(() => {
    const org = organizations.create(orgName);
    const admin = users.create({ email: adminEmail, password: adminPassword, role: "org_admin", orgId: org.id });
    return { org, admin };
  })();
}

/** Gives an organization without an admin (such as the migrated Riverborn one) its admin. */
function addAdmin(orgId, { email, password }) {
  if (!organizations.find(orgId)) throw new HttpError(404, "Organization not found.");
  if (users.findByOrg(orgId)) throw new HttpError(409, "This organization already has an admin.");
  validateCredentials(email, password);
  return users.create({ email, password, role: "org_admin", orgId });
}

function resetAdminPassword(orgId, password) {
  const admin = users.findByOrg(orgId);
  if (!admin) throw new HttpError(404, "This organization has no admin yet.");
  if (typeof password !== "string" || password.length < MIN_PASSWORD || password.length > 200) {
    throw new HttpError(400, `Use a password of at least ${MIN_PASSWORD} characters.`);
  }
  users.setPassword(admin.id, password);
}

/** Creates the first super admin from .env. Does nothing once one exists. */
function ensureSuperAdmin() {
  if (users.hasSuperAdmin() || !config.auth.adminPassword) return;
  users.create({ email: config.auth.superAdminEmail, password: config.auth.adminPassword, role: "super_admin" });
  log.info("Super admin created", { email: config.auth.superAdminEmail });
}

module.exports = { createOrganization, addAdmin, resetAdminPassword, ensureSuperAdmin, validateName };
