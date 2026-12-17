// Must be required first: configures an isolated in-memory app.
Object.assign(process.env, {
  NODE_ENV: "test",
  DB_IN_MEMORY: "true",
  ADMIN_PASSWORD: "correct-horse-battery",
  TOKEN_ENCRYPTION_KEY: "ab".repeat(32),
  PUBLIC_BASE_URL: "https://inbox.test",
  OPENAI_API_KEY: "test",
  META_APP_ID: "1",
  META_APP_SECRET: "meta-secret",
  META_VERIFY_TOKEN: "verify-me",
  META_REDIRECT_URI: "",
  PAGE_ACCESS_TOKEN: "",
  META_WHATSAPP_CONFIG_ID: "cfg-1",
  WHATSAPP_ACCESS_TOKEN: "wa-token",
  WHATSAPP_PHONE_NUMBER_ID: "555",
  WHATSAPP_BUSINESS_ACCOUNT_ID: "777",
  X_CLIENT_ID: "x-client",
  X_CLIENT_SECRET: "x-secret",
  X_BEARER_TOKEN: "x-bearer",
  X_CHAT_PRIVATE_KEYS: "",
  X_CHAT_KEY_VERSION: "",
  LINKEDIN_APP_ID: "2",
  LINKEDIN_CLIENT_ID: "li-client",
  LINKEDIN_CLIENT_SECRET: "li-secret",
});

const http = require("http");
const { createApp } = require("../src/app");

async function startServer() {
  const server = http.createServer(createApp());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    request: (path, options = {}) => fetch(base + path, { redirect: "manual", ...options }),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Waits for background webhook work to finish. */
async function waitFor(check, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for condition");
}

module.exports = { startServer, waitFor };
