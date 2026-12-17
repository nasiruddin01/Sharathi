const path = require("path");
const express = require("express");
const { requireAuth, requireSuperAdmin, requireOrgAdmin } = require("./middleware/auth");
const { ensureSuperAdmin } = require("./services/accounts");
const db = require("./db");
const log = require("./lib/logger")("http");

const clientBuild = path.join(__dirname, "../../frontend/dist");

function createApp() {
  ensureSuperAdmin();
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");

  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });
    next();
  });

  app.get("/healthz", (req, res) => {
    db.prepare("SELECT 1").get();
    res.json({ status: "ok" });
  });

  // Before express.json(): webhooks need the raw body.
  app.use("/webhook", require("./routes/webhooks"));
  app.use(require("./routes/oauth"));

  app.use("/api", express.json({ limit: "100kb" }));
  app.use("/api/auth", require("./routes/auth"));
  app.use("/api", requireAuth);
  app.use("/api/admin", requireSuperAdmin, require("./routes/admin"));
  // Everything below is one organization's own data, reachable only by its admin.
  app.use("/api/messages", requireOrgAdmin, require("./routes/messages"));
  app.use("/api/platforms", requireOrgAdmin, require("./routes/platforms"));
  app.use("/api/settings", requireOrgAdmin, require("./routes/settings"));
  app.use("/api/chat", requireOrgAdmin, require("./routes/chat"));
  app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

  app.use(express.static(clientBuild));
  app.get("/{*path}", (req, res) => res.sendFile(path.join(clientBuild, "index.html")));

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status || error.statusCode || 500;
    if (status >= 500) log.error("Request failed", { path: req.path, reason: error.message });
    res.status(status).json({ error: status >= 500 ? "Internal server error." : error.message });
  });

  return app;
}

module.exports = { createApp };
