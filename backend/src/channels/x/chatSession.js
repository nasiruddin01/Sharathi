const config = require("../../config");
const api = require("./api");

const PUBLIC_KEY_TTL_MS = 5 * 60 * 1000;
const sessions = new Map();

function createPublicKeyResolver(accountId) {
  const cache = new Map();
  return async (userIds) => {
    const records = {};
    await Promise.all(
      userIds.map(async (userId) => {
        const cached = cache.get(userId);
        if (cached && cached.expiresAt > Date.now()) {
          records[userId] = cached.keys;
          return;
        }
        const { data } = await api.asUser(accountId, "get", `/users/${userId}/public_keys`);
        if (!data?.length) return;
        cache.set(userId, { keys: data, expiresAt: Date.now() + PUBLIC_KEY_TTL_MS });
        records[userId] = data;
      }),
    );
    return records;
  };
}

async function openSession(accountId) {
  if (!config.x.chatPrivateKeys || !config.x.chatKeyVersion) {
    throw new Error("X Chat keys are missing. Run `npm run setup:x-keys -w backend`.");
  }
  // The SDK is ESM-only, hence the dynamic import.
  const { createChat } = await import("@xdevplatform/chat-xdk-server");
  const chat = await createChat({
    resolvePublicKeys: createPublicKeyResolver(accountId),
    resolveConversationKeys: async (conversationId) => {
      const { data } = await api.asUser(accountId, "get", `/chat/conversations/${conversationId}/keys`);
      return data || [];
    },
  });
  const keys = Buffer.from(config.x.chatPrivateKeys, "base64");
  chat.importKeys({ keys, signingKeyVersion: config.x.chatKeyVersion });
  keys.fill(0);
  chat.setIdentity({ userId: accountId, signingKeyVersion: config.x.chatKeyVersion });
  chat.setCacheKeys(true);
  return chat;
}

/** One long-lived chat per account: it caches verified conversation keys. */
function getSession(accountId) {
  if (!sessions.has(accountId)) {
    const session = openSession(accountId);
    session.catch(() => sessions.delete(accountId));
    sessions.set(accountId, session);
  }
  return sessions.get(accountId);
}

module.exports = { getSession };
