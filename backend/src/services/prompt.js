const { defaultPrompt } = require("../prompts/defaultPrompt");

/** An organization's saved behaviour, or the generic default with its name filled in. */
const promptFor = (org) => org.prompt || defaultPrompt.replaceAll("{company}", org.name);

function channelRules(org, channel, noReplyToken) {
  if (channel.kind !== "comment") {
    return `You are replying to a private message on ${channel.label}.`;
  }
  return `You are replying publicly to a comment on ${org.name}'s own ${channel.label} post. Everyone can read it.
- Reply only if the comment asks something or shows interest in ${org.name}. Otherwise output exactly ${noReplyToken}
- Use at most 2 sentences. Never ask for or repeat personal details; point to the contact details in the facts instead.`;
}

/** Order matters: editable behaviour, then the organization's facts, then the rules for this channel. */
function buildSystemPrompt(org, channel, noReplyToken) {
  const facts = org.knowledge.trim() || "No company details have been added yet. Say so and offer to have the team follow up.";
  return [
    promptFor(org),
    `# Facts about ${org.name}\n${facts}`,
    `# This channel\n${channelRules(org, channel, noReplyToken)}`,
  ].join("\n\n");
}

module.exports = { promptFor, buildSystemPrompt };
