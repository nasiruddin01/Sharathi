const connections = require("../repositories/connections");
const graph = require("./meta/graphClient");
const oauth = require("./meta/oauth");
const { parseMessagingEvents } = require("./meta/webhook");
const { HttpError } = require("../lib/errors");
const { connectOwned } = require("./meta/connect");

// Requested separately from Facebook: asking for a permission the Meta app does
// not have yet would otherwise break the Facebook login as well.
const SCOPES = [
  "instagram_basic",
  "instagram_manage_messages",
  "pages_show_list",
  "pages_messaging",
  "pages_manage_metadata",
  "pages_read_engagement",
];

module.exports = {
  id: "instagram",
  label: "Instagram",
  kind: "dm",
  maxLength: 1000,
  requiredEnv: ["META_APP_ID", "META_APP_SECRET", "META_VERIFY_TOKEN"],
  redirectUri: oauth.redirectUri,

  buildAuthUrl: ({ state }) => oauth.buildAuthUrl({ state, scopes: SCOPES }),

  async handleCallback({ code, orgId }) {
    const pages = (await oauth.fetchManagedPages(code)).filter((page) => page.instagram_business_account);
    if (!pages.length) {
      throw new HttpError(
        400,
        "No Instagram professional account found. Link it to a Facebook Page you manage first.",
      );
    }
    return connectOwned(pages, orgId, (page) => ({
      channel: "instagram",
      accountId: page.instagram_business_account.id,
      name: page.instagram_business_account.username
        ? `@${page.instagram_business_account.username}`
        : page.name,
      page,
    }));
  },

  parseEvents: parseMessagingEvents,

  async send({ accountId, contactId, text }) {
    const connection = connections.find("instagram", accountId);
    if (!connection) throw new Error("This Instagram account is not connected.");
    await graph.post("/me/messages", connection.credentials.accessToken, {
      recipient: { id: contactId },
      message: { text },
    });
  },
};
