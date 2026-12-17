const config = require("../config");
const graph = require("./meta/graphClient");

module.exports = {
  id: "whatsapp",
  label: "WhatsApp",
  kind: "dm",
  maxLength: 4096,
  requiredEnv: [
    "META_APP_SECRET",
    "META_VERIFY_TOKEN",
    "WHATSAPP_ACCESS_TOKEN",
    "WHATSAPP_PHONE_NUMBER_ID",
    "WHATSAPP_BUSINESS_ACCOUNT_ID",
  ],

  // WhatsApp uses a permanent System User token from .env instead of a login flow.
  staticAccounts: () =>
    config.whatsapp.accessToken && config.whatsapp.phoneNumberId
      ? [{ accountId: config.whatsapp.phoneNumberId, name: "WhatsApp Business number" }]
      : [],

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
      )
      // One Meta app can receive events for several numbers; only answer on ours.
      .filter((event) => event.accountId === config.whatsapp.phoneNumberId),

  async send({ accountId, contactId, text }) {
    if (!config.whatsapp.accessToken) throw new Error("WHATSAPP_ACCESS_TOKEN is not set.");
    await graph.post(`/${accountId}/messages`, config.whatsapp.accessToken, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: contactId,
      type: "text",
      text: { body: text, preview_url: false },
    });
  },
};
