const connections = require("../repositories/connections");
const graph = require("./meta/graphClient");
const oauth = require("./meta/oauth");
const { parseMessagingEvents } = require("./meta/webhook");
const { HttpError, describeApiError } = require("../lib/errors");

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

  async handleCallback({ code }) {
    const pages = (await oauth.fetchManagedPages(code)).filter((page) => page.instagram_business_account);
    if (!pages.length) {
      throw new HttpError(
        400,
        "No Instagram professional account found. Link it to a Facebook Page you manage first.",
      );
    }

    for (const page of pages) {
      const account = page.instagram_business_account;
      const warning = await oauth.subscribePage(page).then(
        () => null,
        (error) => `Webhook subscription failed: ${describeApiError(error)}`,
      );
      connections.save({
        channel: "instagram",
        accountId: account.id,
        name: account.username ? `@${account.username}` : page.name,
        credentials: { accessToken: page.access_token },
        warning,
      });
    }
    return pages.length;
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
