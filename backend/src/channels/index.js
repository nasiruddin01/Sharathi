/**
 * Channel registry. Each channel implements:
 *   id, label, kind ("dm" | "comment"), maxLength, requiredEnv
 *   parseEvents(body)  -> [{ eventId, accountId, contactId, contactName?, text, context? }]
 *   send({ accountId, contactId, text, context })
 * and, when accounts are connected through OAuth:
 *   redirectUri(), buildAuthUrl({ state, codeVerifier }), handleCallback({ code, codeVerifier })
 * or, for Meta's in-page signup popup (WhatsApp):
 *   embeddedSignup() -> public popup settings, connectEmbedded({ code, orgId, phoneNumberId })
 */
const channels = [
  require("./facebook"),
  require("./instagram"),
  require("./whatsapp"),
  require("./x"),
  require("./linkedin"),
];

const byId = new Map(channels.map((channel) => [channel.id, channel]));
const missing = (names) => names.filter((name) => !process.env[name]);

module.exports = {
  all: channels,
  get: (id) => byId.get(id) || null,
  missingEnv: (channel) => missing(channel.requiredEnv),
  missingToConnect: (channel) => missing(channel.requiredToConnect || channel.requiredEnv),
};
