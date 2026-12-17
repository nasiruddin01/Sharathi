const crypto = require("crypto");
const config = require("../config");

// Development falls back to a fixed key; assertProductionConfig() blocks that in production.
const masterKey = /^[0-9a-f]{64}$/i.test(config.encryptionKey)
  ? Buffer.from(config.encryptionKey, "hex")
  : crypto.createHash("sha256").update("sharathi-development-only").digest();

const deriveKey = (purpose) =>
  Buffer.from(crypto.hkdfSync("sha256", masterKey, "sharathi", purpose, 32));
const tokenKey = deriveKey("platform-tokens");
const sessionKey = deriveKey("dashboard-sessions");

function encryptJson(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", tokenKey, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

function decryptJson(encoded) {
  const raw = Buffer.from(encoded, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", tokenKey, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  const body = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
  return JSON.parse(body.toString("utf8"));
}

function hmacSha256(secret, data, encoding) {
  return crypto.createHmac("sha256", secret).update(data).digest(encoding);
}

/** Constant-time comparison that also tolerates missing or mismatched-length input. */
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const digest = (value) => crypto.createHash("sha256").update(value).digest();
  return crypto.timingSafeEqual(digest(a), digest(b));
}

const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
const sha256Base64Url = (value) => crypto.createHash("sha256").update(value).digest("base64url");

module.exports = {
  encryptJson,
  decryptJson,
  hmacSha256,
  safeEqual,
  randomToken,
  sha256Base64Url,
  sessionKey,
};
