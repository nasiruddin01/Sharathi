const http = require("http");
const { Server } = require("socket.io");
const config = require("./config");

config.assertProductionConfig();

const { createApp } = require("./app");
const { currentUser } = require("./middleware/auth");
const conversations = require("./repositories/conversations");
const inbox = require("./services/inbox");
const db = require("./db");
const log = require("./lib/logger")("server");

const app = createApp();
const server = http.createServer(app);
const io = new Server(server, {
  // Same-origin only, and only for organization admins: live messages are organization data.
  allowRequest: (req, done) => done(null, Boolean(currentUser(req)?.orgId)),
});
// Each dashboard hears only its own organization's messages.
io.on("connection", (socket) => {
  const user = currentUser(socket.request);
  if (user?.orgId) socket.join(`org:${user.orgId}`);
  else socket.disconnect(true);
});

app.set("io", io);
inbox.attach(io);

conversations.pruneEvents();
setInterval(conversations.pruneEvents, 24 * 60 * 60 * 1000).unref();

server.listen(config.port, config.host, () => log.info(`Listening on http://${config.host}:${config.port}`));

function shutdown() {
  log.info("Shutting down");
  io.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
