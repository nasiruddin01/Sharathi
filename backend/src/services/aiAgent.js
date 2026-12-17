const OpenAI = require("openai");
const config = require("../config");
const conversations = require("../repositories/conversations");
const promptService = require("./prompt");
const log = require("../lib/logger")("ai-agent");

const NO_REPLY = "[NO_REPLY]";
const FALLBACK_REPLY =
  "Sorry, I can't answer right now. Our team will get back to you shortly. You can also write to hello@riverborn.com.";

let client;
const openai = () => (client ??= new OpenAI({ apiKey: config.ai.apiKey, timeout: 30_000, maxRetries: 2 }));

/** Returns the reply text, or null when a public comment should be left unanswered. */
async function generateReply(conversation, channel) {
  const isPublic = channel.kind === "comment";
  const history = conversations
    .messages(conversation.id, config.ai.historyLimit)
    .filter((message) => message.status !== "failed")
    .map(({ role, content }) => ({ role, content }));

  try {
    const startedAt = Date.now();
    const response = await openai().chat.completions.create({
      model: config.ai.model,
      max_tokens: config.ai.maxTokens,
      temperature: 0.4,
      messages: [
        { role: "system", content: promptService.buildSystemPrompt(channel, NO_REPLY) },
        ...history,
      ],
    });
    const reply = response.choices[0]?.message?.content?.trim();
    if (!reply) throw new Error("The model returned an empty reply.");
    log.info("Reply generated", { channel: channel.id, ms: Date.now() - startedAt });
    return isPublic && reply.includes(NO_REPLY) ? null : reply;
  } catch (error) {
    log.error("Reply generation failed", { channel: channel.id, status: error.status, reason: error.message });
    return isPublic ? null : FALLBACK_REPLY;
  }
}

module.exports = { generateReply };
