const express = require("express");
const organizations = require("../repositories/organizations");
const promptService = require("../services/prompt");

const router = express.Router();
const MAX_PROMPT_LENGTH = 20_000;
const MAX_KNOWLEDGE_LENGTH = 100_000;

const validText = (value, max, { allowEmpty }) =>
  typeof value === "string" && value.length <= max && (allowEmpty || value.trim() !== "");

/** The organization's agent: how it talks (prompt) and what it knows (company and products). */
router.get("/agent", (req, res) => {
  res.json({
    organization: req.org.name,
    prompt: promptService.promptFor(req.org),
    knowledge: req.org.knowledge,
  });
});

router.put("/agent", (req, res) => {
  const { prompt, knowledge } = req.body || {};
  if (!validText(prompt, MAX_PROMPT_LENGTH, { allowEmpty: false })) {
    return res.status(400).json({ error: `The behaviour must be 1-${MAX_PROMPT_LENGTH} characters.` });
  }
  if (!validText(knowledge, MAX_KNOWLEDGE_LENGTH, { allowEmpty: true })) {
    return res.status(400).json({ error: `Company details can be at most ${MAX_KNOWLEDGE_LENGTH} characters.` });
  }
  organizations.setAgent(req.org.id, { prompt: prompt.trim(), knowledge: knowledge.trim() });
  res.json({ success: true });
});

module.exports = router;
