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
      canConnect:
        Boolean(channel.buildAuthUrl || channel.embeddedSignup?.()) && channels.missingToConnect(channel).length === 0,
      // Settings for Meta's in-page signup popup (public values only).
      embeddedSignup: channel.embeddedSignup?.() || null,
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
  res.redirect(channel.buildAuthUrl(oauthState.begin(channel.id, req.org.id)));
});

// WhatsApp Embedded Signup: the browser hands over the code from Meta's popup.
router.post("/:channel/embedded-signup", async (req, res) => {
  const channel = channels.get(req.params.channel);
  if (!channel?.connectEmbedded || !channel.embeddedSignup?.()) return res.sendStatus(404);
  const { code, phoneNumberId } = req.body || {};
  if (typeof code !== "string" || (phoneNumberId != null && typeof phoneNumberId !== "string")) {
    return res.status(400).json({ error: "Invalid request." });
  }
  res.json(await channel.connectEmbedded({ code, orgId: req.org.id, phoneNumberId }));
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
