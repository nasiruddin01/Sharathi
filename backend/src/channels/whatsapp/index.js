const config = require("../../config");
const connections = require("../../repositories/connections");
const graph = require("../meta/graphClient");
const oauth = require("../meta/oauth");
const embeddedSignup = require("./embeddedSignup");

/** The number set in .env (the platform's own), if any. */
const envNumber = () =>
  config.whatsapp.accessToken && config.whatsapp.phoneNumberId
    ? { accountId: config.whatsapp.phoneNumberId, name: "WhatsApp Business number" }
    : null;

module.exports = {
  id: "whatsapp",
  label: "WhatsApp",
  kind: "dm",
  maxLength: 4096,
  requiredEnv: ["META_APP_ID", "META_APP_SECRET", "META_VERIFY_TOKEN", "META_WHATSAPP_CONFIG_ID"],

  // Organizations connect their own numbers through Meta's Embedded Signup dialog.
  redirectUri: oauth.redirectUri,
  // Offered on the dashboard as a second way to connect: a number already on the WhatsApp Business app.
  connectOptions: [{ id: "existing", label: "Number already on WhatsApp Business app?" }],
  buildAuthUrl: ({ state, options = {} }) =>
    embeddedSignup.buildAuthUrl({
      state,
      redirectUri: oauth.redirectUri(),
      existingAppNumber: options.existing === "1",
    }),
  handleCallback: ({ code, orgId }) => embeddedSignup.connect({ code, orgId, redirectUri: oauth.redirectUri() }),
  disconnect: embeddedSignup.disconnect,

  staticAccounts: () => (envNumber() ? [envNumber()] : []),

  // Every number's events arrive here; the inbox ignores numbers no organization owns.
  parseEvents: (body) =>
    (body.entry || [])
      .flatMap((entry) => entry.changes || [])
      .filter((change) => change.field === "messages")
      .flatMap(({ value }) =>
        (value.messages || [])
          .filter((message) => message.type === "text" && message.text?.body)
          .map((message) => ({
            eventId: message.id,
            accountId: String(value.metadata.phone_number_id),
            contactId: String(message.from),
            contactName:
              value.contacts?.find((contact) => contact.wa_id === message.from)?.profile?.name || null,
            text: message.text.body,
          })),
      ),

  async send({ accountId, contactId, text }) {
    const token =
      connections.find("whatsapp", accountId)?.credentials.accessToken ||
      (accountId === config.whatsapp.phoneNumberId ? config.whatsapp.accessToken : null);
    if (!token) throw new Error("No access token for this WhatsApp number. Reconnect it.");
    await graph.post(`/${accountId}/messages`, token, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: contactId,
      type: "text",
      text: { body: text, preview_url: false },
    });
  },
};
