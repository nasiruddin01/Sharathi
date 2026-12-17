const express = require("express");
const organizations = require("../repositories/organizations");
const connections = require("../repositories/connections");
const accounts = require("../services/accounts");
const channelAccounts = require("../services/channelAccounts");
const { HttpError } = require("../lib/errors");

/** Super admin: manages organizations. Deliberately has no access to their conversations. */
const router = express.Router();

const findOrg = (req) => {
  const org = organizations.find(Number(req.params.id));
  if (!org) throw new HttpError(404, "Organization not found.");
  return org;
};

router.get("/orgs", (req, res) => {
  const defaultId = organizations.defaultId();
  res.json({ organizations: organizations.list().map((org) => ({ ...org, isDefault: org.id === defaultId })) });
});

router.post("/orgs", (req, res) => {
  const { name, adminEmail, adminPassword } = req.body || {};
  const { org } = accounts.createOrganization({ name, adminEmail, adminPassword });
  res.status(201).json({ id: org.id });
});

router.patch("/orgs/:id", (req, res) => {
  const org = findOrg(req);
  const { name, status } = req.body || {};
  if (name !== undefined) organizations.rename(org.id, accounts.validateName(name));
  if (status !== undefined) {
    if (!["active", "suspended"].includes(status)) throw new HttpError(400, "status must be active or suspended.");
    organizations.setStatus(org.id, status);
  }
  res.json({ success: true });
});

router.post("/orgs/:id/admin", (req, res) => {
  const org = findOrg(req);
  accounts.addAdmin(org.id, req.body || {});
  res.status(201).json({ success: true });
});

router.post("/orgs/:id/admin/password", (req, res) => {
  const org = findOrg(req);
  accounts.resetAdminPassword(org.id, req.body?.password);
  res.json({ success: true });
});

/** Disconnects every account (so platforms stop sending events), then deletes all the org's data. */
router.delete("/orgs/:id", async (req, res) => {
  const org = findOrg(req);
  if (org.id === organizations.defaultId()) {
    throw new HttpError(409, "The default organization owns the accounts set in .env. Suspend it instead.");
  }
  const warnings = [];
  for (const connection of connections.listWithCredentials(org.id)) {
    const warning = await channelAccounts.disconnect(connection);
    if (warning) warnings.push(`${connection.name}: ${warning}`);
  }
  organizations.remove(org.id);
  res.json({ success: true, warnings });
});

module.exports = router;
