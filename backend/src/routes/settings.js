const express = require("express");
const promptService = require("../services/prompt");

const router = express.Router();
const MAX_PROMPT_LENGTH = 20_000;

router.get("/prompt", (req, res) => res.json({ prompt: promptService.getPrompt() }));

router.post("/prompt", (req, res) => {
  const newPrompt = req.body?.newPrompt;
  if (typeof newPrompt !== "string" || !newPrompt.trim() || newPrompt.length > MAX_PROMPT_LENGTH) {
    return res.status(400).json({ error: `newPrompt must be 1-${MAX_PROMPT_LENGTH} characters.` });
  }
  promptService.setPrompt(newPrompt.trim());
  res.json({ success: true });
});

module.exports = router;
