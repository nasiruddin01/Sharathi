const { randomToken } = require("../lib/crypto");

const TTL_MS = 10 * 60 * 1000;
const pending = new Map();

/**
 * Starts a login for one organization. The state protects against CSRF and records which
 * organization the accounts will belong to; the verifier is for PKCE.
 */
function begin(channelId, orgId) {
  const now = Date.now();
  for (const [state, entry] of pending) if (entry.expiresAt < now) pending.delete(state);

  const state = randomToken();
  const entry = { channelId, orgId, codeVerifier: randomToken(48), expiresAt: now + TTL_MS };
  pending.set(state, entry);
  return { state, codeVerifier: entry.codeVerifier };
}

/** Each state works exactly once. */
function finish(state) {
  const entry = pending.get(state);
  pending.delete(state);
  return entry && entry.expiresAt >= Date.now() ? entry : null;
}

module.exports = { begin, finish };
