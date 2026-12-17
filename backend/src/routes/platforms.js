const express = require("express");
const config = require("../config");
const channels = require("../channels");
const connections = require("../repositories/connections");
const oauthState = require("../services/oauthState");

const router = express.Router();

router.get("/", (req, res) => {
  const connected = connections.list();
  res.json({
    channels: channels.all.map((channel) => ({
      id: channel.id,
      label: channel.label,
      kind: channel.kind,
      accounts: [
        ...connected.filter((account) => account.channel === channel.id),
        ...(channel.staticAccounts?.() || []).map((account) => ({ ...account, managedByEnv: true })),
      ],
      canConnect: Boolean(channel.buildAuthUrl) && channels.missingToConnect(channel).length === 0,
      missingEnv: channels.missingEnv(channel),
      redirectUri: channel.redirectUri?.() || null,
      webhookUrl: `${config.publicBaseUrl}/webhook/${["x", "linkedin"].includes(channel.id) ? channel.id : "meta"}`,
    })),
  });
});

router.get("/:channel/connect", (req, res) => {
  const channel = channels.get(req.params.channel);
  if (!channel?.buildAuthUrl) return res.sendStatus(404);
  const missing = channels.missingToConnect(channel);
  if (missing.length) return res.status(409).json({ error: `Missing settings: ${missing.join(", ")}` });
  res.redirect(channel.buildAuthUrl(oauthState.begin(channel.id)));
});

router.delete("/:channel/accounts/:accountId", (req, res) => {
  const removed = connections.remove(req.params.channel, req.params.accountId);
  if (!removed) return res.status(404).json({ error: "Account not found." });
  res.json({ success: true });
});

module.exports = router;
