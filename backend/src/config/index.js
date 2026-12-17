const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });

const env = process.env;
const isProduction = env.NODE_ENV === "production";
const port = Number(env.PORT) || 3000;
const stripSlash = (url) => url.replace(/\/+$/, "");

const config = {
  isProduction,
  port,
  // Production sits behind Caddy on the same machine, so never bind publicly.
  host: env.HOST || (isProduction ? "127.0.0.1" : "0.0.0.0"),
  publicBaseUrl: stripSlash(env.PUBLIC_BASE_URL || `http://localhost:${port}`),
  dataDir: path.resolve(env.DATA_DIR || path.join(__dirname, "../../data")),

  auth: {
    // The first super admin is created from these on boot; later changes are made in the app.
    superAdminEmail: (env.SUPER_ADMIN_EMAIL || "admin").trim().toLowerCase(),
    adminPassword: env.ADMIN_PASSWORD || "",
    // Anyone can create an organization unless this is "false".
    allowSignup: env.ALLOW_SIGNUP !== "false",
    sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
  },
  // Encrypts platform tokens at rest and signs dashboard sessions.
  encryptionKey: env.TOKEN_ENCRYPTION_KEY || "",

  ai: {
    apiKey: env.OPENAI_API_KEY || "",
    model: env.OPENAI_MODEL || "gpt-4o",
    maxTokens: 400,
    historyLimit: 10,
  },

  meta: {
    graphVersion: env.META_GRAPH_VERSION || "v27.0",
    appId: env.META_APP_ID || "",
    appSecret: env.META_APP_SECRET || "",
    verifyToken: env.META_VERIFY_TOKEN || "",
    redirectUri: env.META_REDIRECT_URI || "",
    pageAccessToken: env.PAGE_ACCESS_TOKEN || "",
    // Facebook Login for Business configuration used by WhatsApp Embedded Signup.
    whatsappConfigId: env.META_WHATSAPP_CONFIG_ID || "",
  },

  whatsapp: {
    accessToken: env.WHATSAPP_ACCESS_TOKEN || "",
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || "",
    businessAccountId: env.WHATSAPP_BUSINESS_ACCOUNT_ID || "",
  },

  x: {
    clientId: env.X_CLIENT_ID || "",
    clientSecret: env.X_CLIENT_SECRET || "",
    bearerToken: env.X_BEARER_TOKEN || "",
    chatPrivateKeys: env.X_CHAT_PRIVATE_KEYS || "",
    chatKeyVersion: env.X_CHAT_KEY_VERSION || "",
  },

  linkedin: {
    appId: env.LINKEDIN_APP_ID || "",
    clientId: env.LINKEDIN_CLIENT_ID || "",
    clientSecret: env.LINKEDIN_CLIENT_SECRET || "",
    apiVersion: env.LINKEDIN_API_VERSION || "202611",
  },
};

/** Refuse to boot a public server that would be unauthenticated or insecure. */
function assertProductionConfig() {
  if (!isProduction) return;
  const problems = [];
  if (config.auth.adminPassword.length < 12) problems.push("ADMIN_PASSWORD (12+ characters)");
  if (!/^[0-9a-f]{64}$/i.test(config.encryptionKey)) problems.push("TOKEN_ENCRYPTION_KEY (64 hex characters)");
  if (!config.publicBaseUrl.startsWith("https://")) problems.push("PUBLIC_BASE_URL (https://...)");
  if (problems.length) {
    throw new Error(`Invalid production configuration. Set: ${problems.join(", ")}`);
  }
}

module.exports = { ...config, assertProductionConfig };
