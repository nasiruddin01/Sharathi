const express = require("express");
const config = require("../config");
const auth = require("../middleware/auth");
const accounts = require("../services/accounts");

const router = express.Router();

router.get("/session", (req, res) => {
  const user = auth.currentUser(req);
  res.json({
    authenticated: Boolean(user),
    user: user ? auth.describe(user) : null,
    allowSignup: config.auth.allowSignup,
  });
});

router.post("/login", (req, res) => {
  const { email, password } = req.body || {};
  const result = auth.attemptLogin(req.ip, email, password);
  if (result.status === "limited") {
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  }
  if (result.status === "invalid") return res.status(401).json({ error: "Wrong email or password." });
  auth.startSession(res, result.user);
  res.json({ success: true, user: auth.describe(result.user) });
});

/** Open sign-up: creates an organization and makes the person its admin. */
router.post("/signup", (req, res) => {
  if (!config.auth.allowSignup) return res.status(403).json({ error: "Sign-up is closed." });
  // Every sign-up counts against the same per-IP limit as failed logins.
  if (!auth.underLimit(req.ip)) {
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  }
  auth.recordFailure(req.ip);
  const { organization, email, password } = req.body || {};
  const { admin } = accounts.createOrganization({ name: organization, adminEmail: email, adminPassword: password });
  auth.startSession(res, admin);
  res.status(201).json({ success: true, user: auth.describe(admin) });
});

router.post("/logout", (req, res) => {
  auth.endSession(res);
  res.json({ success: true });
});

module.exports = router;
