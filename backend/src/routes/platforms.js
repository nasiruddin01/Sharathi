const express = require("express");
const config = require("../config");
const channels = require("../channels");
const connections = require("../repositories/connections");
const oauthState = require("../services/oauthState");
const { describeApiError } = require("../lib/errors");
const log = require("../lib/logger")("platforms");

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

router.delete("/:channel/accounts/:accountId", async (req, res) => {
  const { channel: channelId, accountId } = req.params;
  const connection = connections.find(channelId, accountId);
  if (!connection) return res.status(404).json({ error: "Account not found." });

  // Best effort: the account is removed here even if the platform call fails.
  let warning = null;
  try {
    await channels.get(channelId)?.disconnect?.(connection);
  } catch (error) {
    warning = `Removed here, but the platform still sends its events: ${describeApiError(error)}`;
    log.warn("Platform disconnect failed", { channel: channelId, reason: warning });
  }
  connections.remove(channelId, accountId);
  res.json({ success: true, warning });
});

module.exports = router;
