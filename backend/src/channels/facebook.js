const config = require("../config");
const connections = require("../repositories/connections");
const graph = require("./meta/graphClient");
const oauth = require("./meta/oauth");
const { parseMessagingEvents } = require("./meta/webhook");
const { HttpError, describeApiError } = require("../lib/errors");

const SCOPES = ["pages_show_list", "pages_messaging", "pages_manage_metadata", "pages_read_engagement"];

module.exports = {
  id: "facebook",
  label: "Facebook",
  kind: "dm",
  maxLength: 2000,
  requiredEnv: ["META_APP_ID", "META_APP_SECRET", "META_VERIFY_TOKEN"],
  redirectUri: oauth.redirectUri,

  buildAuthUrl: ({ state }) => oauth.buildAuthUrl({ state, scopes: SCOPES }),

  async handleCallback({ code }) {
    const pages = await oauth.fetchManagedPages(code);
    if (!pages.length) throw new HttpError(400, "No Facebook Pages found for this user.");

    for (const page of pages) {
      const warning = await oauth.subscribePage(page).then(
        () => null,
        (error) => `Webhook subscription failed: ${describeApiError(error)}`,
      );
      connections.save({
        channel: "facebook",
        accountId: page.id,
        name: page.name,
        credentials: { accessToken: page.access_token },
        warning,
      });
    }
    return pages.length;
  },

  /** Called before the connection is deleted, so Meta stops sending this Page's messages. */
  async disconnect(connection) {
    await oauth.unsubscribePage(connection.accountId, connection.credentials.accessToken);
  },

  // Fallback for a single Page configured with PAGE_ACCESS_TOKEN instead of the login flow.
  staticAccounts: () =>
    config.meta.pageAccessToken ? [{ accountId: "env", name: "Page from PAGE_ACCESS_TOKEN" }] : [],

  parseEvents: parseMessagingEvents,

  async send({ accountId, contactId, text }) {
    const token =
      connections.find("facebook", accountId)?.credentials.accessToken || config.meta.pageAccessToken;
    if (!token) throw new Error("No access token for this Facebook Page. Reconnect it.");
    await graph.post("/me/messages", token, {
      recipient: { id: contactId },
      messaging_type: "RESPONSE",
      message: { text },
    });
  },
};
