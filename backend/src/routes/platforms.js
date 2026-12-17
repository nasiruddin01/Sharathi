const express = require("express");
const config = require("../config");
const channels = require("../channels");
const connections = require("../repositories/connections");
const organizations = require("../repositories/organizations");
const oauthState = require("../services/oauthState");
const channelAccounts = require("../services/channelAccounts");

const router = express.Router();

router.get("/", (req, res) => {
  const connected = connections.list(req.org.id);
  // Accounts set in .env (like the WhatsApp number) belong to the default organization only.
  const ownsEnvAccounts = req.org.id === organizations.defaultId();
  res.json({
    channels: channels.all.map((channel) => ({
      id: channel.id,
      label: channel.label,
      kind: channel.kind,
      accounts: [
        ...connected.filter((account) => account.channel === channel.id),
        ...(ownsEnvAccounts ? channel.staticAccounts?.() || [] : []).map((account) => ({
          ...account,
          managedByEnv: true,
        })),
      ],
      canConnect: Boolean(channel.buildAuthUrl) && channels.missingToConnect(channel).length === 0,
      connectOptions: channel.connectOptions || [],
      // Server setup is the platform operator's job; organization admins only see whether it is ready.
      setupNeeded: channels.missingEnv(channel).length > 0,
      redirectUri: channel.redirectUri?.() || null,
      webhookUrl: `${config.publicBaseUrl}/webhook/${["x", "linkedin"].includes(channel.id) ? channel.id : "meta"}`,
    })),
  });
});

router.get("/:channel/connect", (req, res) => {
  const channel = channels.get(req.params.channel);
  if (!channel?.buildAuthUrl) return res.sendStatus(404);
  if (channels.missingToConnect(channel).length) {
    return res.status(409).json({ error: `${channel.label} is not set up on this server yet.` });
  }
  const options = typeof req.query.option === "string" ? { [req.query.option]: "1" } : {};
  res.redirect(channel.buildAuthUrl({ ...oauthState.begin(channel.id, req.org.id), options }));
});

router.delete("/:channel/accounts/:accountId", async (req, res) => {
  const connection = connections.find(req.params.channel, req.params.accountId);
  // Another organization's account looks exactly like a missing one.
  if (!connection || connection.orgId !== req.org.id) {
    return res.status(404).json({ error: "Account not found." });
  }
  const warning = await channelAccounts.disconnect(connection);
  res.json({ success: true, warning });
});

module.exports = router;
