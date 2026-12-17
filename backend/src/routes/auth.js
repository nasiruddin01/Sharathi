const express = require("express");
const auth = require("../middleware/auth");

const router = express.Router();

router.get("/session", (req, res) => res.json({ authenticated: auth.isAuthenticated(req) }));

router.post("/login", (req, res) => {
  const result = auth.attemptLogin(req.ip, req.body?.password);
  if (result === "limited") {
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  }
  if (result === "invalid") return res.status(401).json({ error: "Wrong password." });
  auth.startSession(res);
  res.json({ success: true });
});

router.post("/logout", (req, res) => {
  auth.endSession(res);
  res.json({ success: true });
});

module.exports = router;
