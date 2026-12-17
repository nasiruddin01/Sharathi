const express = require("express");
const channels = require("../channels");
const auth = require("../middleware/auth");
const oauthState = require("../services/oauthState");
const { describeApiError } = require("../lib/errors");
const log = require("../lib/logger")("oauth");

const router = express.Router();

async function callback(req, res) {
  const finish = (params) => {
    if (params.error) log.warn("Connection not completed", { reason: params.error });
    res.redirect(`/?${new URLSearchParams(params)}`);
  };
  if (!auth.isAuthenticated(req)) return finish({ error: "Please sign in and connect again." });

  const { code, state, error_description: denied, error } = req.query;
  const pending = oauthState.finish(String(state || ""));
  if (!pending) return finish({ error: "This login link expired. Please connect again." });
  if (!code) return finish({ error: denied || error || "Login was cancelled." });

  const channel = channels.get(pending.channelId);
  try {
    await channel.handleCallback({ code: String(code), codeVerifier: pending.codeVerifier });
    finish({ connected: channel.id });
  } catch (failure) {
    const reason = describeApiError(failure);
    log.error("Connection failed", { channel: channel.id, reason });
    res.redirect(`/?${new URLSearchParams({ error: `${channel.label}: ${reason}` })}`);
  }
}

// Kept from v1 so the redirect URI already registered in the Meta app still works.
router.get("/facebook-callback", callback);
router.get("/oauth/:channel/callback", callback);

module.exports = router;
