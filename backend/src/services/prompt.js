const fs = require("fs");
const path = require("path");
const settings = require("../repositories/settings");
const { defaultPrompt } = require("../prompts/defaultPrompt");

const PROMPT_KEY = "agent_prompt";
const knowledge = fs.readFileSync(path.join(__dirname, "../knowledge/riverborn.md"), "utf8");

const getPrompt = () => settings.get(PROMPT_KEY, defaultPrompt);
const setPrompt = (prompt) => settings.set(PROMPT_KEY, prompt);

function channelRules(channel, noReplyToken) {
  if (channel.kind !== "comment") {
    return `You are replying to a private message on ${channel.label}.`;
  }
  return `You are replying publicly to a comment on Riverborn's own ${channel.label} post. Everyone can read it.
- Reply only if the comment asks something or shows interest in working with Riverborn. Otherwise output exactly ${noReplyToken}
- Use at most 2 sentences. Never ask for or repeat personal details; point to hello@riverborn.com instead.`;
}

/** Order matters: editable behaviour, then facts, then the rules for this channel. */
function buildSystemPrompt(channel, noReplyToken) {
  return [getPrompt(), `# Facts about Riverborn\n${knowledge}`, `# This channel\n${channelRules(channel, noReplyToken)}`].join(
    "\n\n",
  );
}

module.exports = { getPrompt, setPrompt, buildSystemPrompt };
