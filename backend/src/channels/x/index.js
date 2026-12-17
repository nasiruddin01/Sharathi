const crypto = require("crypto");
const config = require("../../config");
const connections = require("../../repositories/connections");
const { hmacSha256, safeEqual, sha256Base64Url } = require("../../lib/crypto");
const { HttpError, describeApiError } = require("../../lib/errors");
const api = require("./api");
const { getSession } = require("./chatSession");

// X retires the legacy plain-text DM API on 31 Dec 2026, so this channel uses
// the end-to-end encrypted X Chat API only.
const SCOPES = ["tweet.read", "users.read", "dm.read", "dm.write", "offline.access"];
const CRC_TOKEN = /^[A-Za-z0-9_-]{48}$/;

const redirectUri = () => `${config.publicBaseUrl}/oauth/x/callback`;
const webhookUrl = () => `${config.publicBaseUrl}/webhook/x`;
const sign = (data) => `sha256=${hmacSha256(config.x.clientSecret, data, "base64")}`;

async function ensureWebhook() {
  const { data = [] } = await api.asApp("get", "/webhooks");
  const existing = data.find((webhook) => webhook.url === webhookUrl());
  if (existing) return existing.id;
  const created = await api.asApp("post", "/webhooks", { body: { url: webhookUrl() } });
  return (created.data || created).id;
}

async function subscribe(accountId) {
  const webhookId = await ensureWebhook();
  const { data = [] } = await api.asApp("get", "/activity/subscriptions");
  const exists = data.some(
    (item) => item.event_type === "chat.received" && item.filter?.user_id === accountId,
  );
  if (exists) return;
  await api.asUser(accountId, "post", "/activity/subscriptions", {
    body: {
      event_type: "chat.received",
      filter: { user_id: accountId },
      tag: "sharathi-inbox",
      webhook_id: webhookId,
    },
  });
}

async function createConversationKey(chat, accountId, conversationId) {
  const prepared = await chat.prepareConversationKeyChangeAsync({ conversationId });
  await api.asUser(accountId, "post", `/chat/conversations/${prepared.restConversationId}/keys`, {
    body: prepared.requestBody,
  });
}

module.exports = {
  id: "x",
  label: "X (Twitter)",
  kind: "dm",
  maxLength: 4000,
  requiredEnv: [
    "X_CLIENT_ID",
    "X_CLIENT_SECRET",
    "X_BEARER_TOKEN",
    "X_CHAT_PRIVATE_KEYS",
    "X_CHAT_KEY_VERSION",
  ],
  // The account must be connected before its chat keys can be created.
  requiredToConnect: ["X_CLIENT_ID", "X_CLIENT_SECRET", "X_BEARER_TOKEN"],
  redirectUri,

  buildAuthUrl({ state, codeVerifier }) {
    const params = new URLSearchParams({
      response_type: "code",
      client_id: config.x.clientId,
      redirect_uri: redirectUri(),
      scope: SCOPES.join(" "),
      state,
      code_challenge: sha256Base64Url(codeVerifier),
      code_challenge_method: "S256",
    });
    return `https://x.com/i/oauth2/authorize?${params}`;
  },

  async handleCallback({ code, codeVerifier, orgId }) {
    const credentials = await api.requestToken({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      code_verifier: codeVerifier,
    });
    const { data: user } = await api.request("get", "/users/me", credentials.accessToken);
    const account = { orgId, channel: "x", accountId: user.id, name: `@${user.username}`, credentials };
    // One X account belongs to one organization.
    if (!connections.save(account)) throw new HttpError(409, `${account.name} is connected by another organization.`);

    const warning = await subscribe(user.id).then(
      () => null,
      (error) => `Webhook subscription failed: ${describeApiError(error)}`,
    );
    if (warning) connections.save({ ...account, warning });
    return { connected: 1, taken: [] };
  },

  /** Only well-formed, signed challenges are answered; see X's "Validate the CRC request". */
  answerChallenge(query, headers) {
    const { crc_token: token, nonce = "" } = query;
    if (!config.x.clientSecret || !CRC_TOKEN.test(String(token))) return null;
    const signature = headers["x-twitter-webhooks-signature-oauth2"];
    if (signature && !safeEqual(signature, sign(`crc_token=${token}&nonce=${nonce}`))) return null;
    return { response_token: sign(token) };
  },

  verifySignature: (rawBody, headers) =>
    config.x.clientSecret !== "" &&
    safeEqual(headers["x-twitter-webhooks-signature-oauth2"], sign(rawBody)),

  async parseEvents(body) {
    const { event_type: type, event_uuid: eventId, filter, payload } = body.data || {};
    const isGroup = payload?.conversation_id?.startsWith("g");
    if (type !== "chat.received" || !payload?.encoded_event || isGroup) return [];

    const accountId = String(filter.user_id);
    const chat = await getSession(accountId);
    const { events, errors } = await chat.decryptEventsAsync({
      events: [payload.conversation_key_change_event, payload.encoded_event].filter(Boolean),
    });
    const event = events.map((item) => item.event).find((item) => item.type === "message");
    if (!event) {
      const reason = Object.values(errors)[0];
      if (reason) throw new Error(`Could not decrypt X message: ${reason}`);
      return [];
    }

    const isRequest = payload.is_message_request === true;
    const contactId = String(event.senderId);
    if (event.content?.contentType !== "text" || contactId === accountId) return [];
    if (!event.verified && !isRequest) return [];
    return [
      {
        eventId,
        accountId,
        contactId,
        text: event.content.text,
        context: { conversationId: payload.conversation_id.replace(":", "-"), isRequest },
      },
    ];
  },

  async send({ accountId, contactId, text, context }) {
    const { conversationId, isRequest } = context;
    const asUser = (method, path, options) => api.asUser(accountId, method, path, options);

    if (isRequest) {
      // A 404 means an earlier message in the same thread already accepted it.
      await asUser("post", `/chat/message_requests/${conversationId}/accept`).catch((error) => {
        if (error.response?.status !== 404) throw error;
      });
      const { data: contact } = await asUser("get", `/users/${contactId}`, {
        params: { "user.fields": "receives_your_chat" },
      });
      if (contact.receives_your_chat === "unencrypted") {
        await asUser("post", `/chat/conversations/${conversationId}/messages`, {
          body: { message_id: crypto.randomUUID(), content: { message: { text } } },
        });
        return;
      }
    }

    const chat = await getSession(accountId);
    const encrypt = () => chat.encryptMessageAsync({ conversationId, text });
    const message = await encrypt().catch(async () => {
      // No usable key yet, which is normal for a conversation that was just accepted.
      await createConversationKey(chat, accountId, conversationId);
      return encrypt();
    });
    await asUser("post", `/chat/conversations/${message.restConversationId}/messages`, {
      body: message.requestBody,
    });
  },
};
