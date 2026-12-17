const express = require("express");
const conversations = require("../repositories/conversations");

const router = express.Router();

router.get("/", (req, res) => {
  const list = conversations.list();
  res.json({ total: list.length, conversations: list });
});

router.get("/:id/history", (req, res) => {
  const conversation = conversations.find(req.params.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  res.json({ ...conversation, history: conversations.messages(conversation.id) });
});

router.delete("/", (req, res) => {
  conversations.removeAll();
  req.app.get("io")?.emit("clear_all_messages");
  res.json({ success: true });
});

router.delete("/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!conversations.remove(id)) return res.status(404).json({ error: "Conversation not found." });
  req.app.get("io")?.emit("clear_conversation", { id });
  res.json({ success: true });
});

module.exports = router;
