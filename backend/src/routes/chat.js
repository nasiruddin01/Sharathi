const express = require("express");
const inbox = require("../services/inbox");

const router = express.Router();

/** Talks to the organization's agent without sending anything to a real platform. */
router.post("/", async (req, res) => {
  const { userId, messageText, platform = "direct" } = req.body || {};
  if (typeof userId !== "string" || typeof messageText !== "string" || !userId.trim() || !messageText.trim()) {
    return res.status(400).json({ error: "userId and messageText are required." });
  }
  const reply = await inbox.simulate({
    org: req.org,
    channelId: platform,
    contactId: userId.trim(),
    text: messageText,
  });
  res.json({ reply, userId });
});

module.exports = router;
