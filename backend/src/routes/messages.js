const express = require("express");
const conversations = require("../repositories/conversations");

const router = express.Router();
const room = (req) => `org:${req.org.id}`;

router.get("/", (req, res) => {
  const list = conversations.list(req.org.id);
  res.json({ total: list.length, conversations: list });
});

router.get("/:id/history", (req, res) => {
  const conversation = conversations.find(Number(req.params.id), req.org.id);
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  res.json({ ...conversation, history: conversations.messages(conversation.id) });
});

router.delete("/", (req, res) => {
  conversations.removeAll(req.org.id);
  req.app.get("io")?.to(room(req)).emit("clear_all_messages");
  res.json({ success: true });
});

router.delete("/:id", (req, res) => {
  const id = Number(req.params.id);
  if (!conversations.remove(id, req.org.id)) return res.status(404).json({ error: "Conversation not found." });
  req.app.get("io")?.to(room(req)).emit("clear_conversation", { id });
  res.json({ success: true });
});

module.exports = router;
