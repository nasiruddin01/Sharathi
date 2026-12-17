const config = require("../config");
const { hmacSha256, safeEqual, sessionKey } = require("../lib/crypto");

const COOKIE = "sharathi_session";
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const failures = new Map();

// Without a password (local development only) the dashboard is open.
const isEnabled = () => config.auth.adminPassword !== "";

// Changing the admin password changes every signature, which signs everyone out.
const sign = (expiresAt) =>
  hmacSha256(sessionKey, `${expiresAt}:${config.auth.adminPassword}`, "base64url");

function readCookie(header = "") {
  const pair = header.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  return pair ? pair.slice(COOKIE.length + 1) : "";
}

function isAuthenticated(request) {
  if (!isEnabled()) return true;
  const [expiresAt, signature] = readCookie(request.headers.cookie).split(".");
  return Number(expiresAt) > Date.now() && safeEqual(signature, sign(expiresAt));
}

const cookieOptions = () => ({
  httpOnly: true,
  secure: config.isProduction,
  sameSite: "lax", // Lax, not Strict: OAuth providers send the user back with a top-level GET.
  path: "/",
});

function startSession(res) {
  const expiresAt = Date.now() + config.auth.sessionTtlMs;
  res.cookie(COOKIE, `${expiresAt}.${sign(expiresAt)}`, {
    ...cookieOptions(),
    maxAge: config.auth.sessionTtlMs,
    encode: String,
  });
}

const endSession = (res) => res.clearCookie(COOKIE, cookieOptions());

/** Returns "ok", "invalid" or "limited". */
function attemptLogin(ip, password) {
  const now = Date.now();
  for (const [key, entry] of failures) if (entry.resetAt < now) failures.delete(key);
  const entry = failures.get(ip) || { count: 0, resetAt: now + WINDOW_MS };
  if (entry.count >= MAX_FAILURES) return "limited";
  if (safeEqual(password, config.auth.adminPassword)) {
    failures.delete(ip);
    return "ok";
  }
  entry.count += 1;
  failures.set(ip, entry);
  return "invalid";
}

const requireAuth = (req, res, next) =>
  isAuthenticated(req) ? next() : res.status(401).json({ error: "Please sign in." });

module.exports = { isAuthenticated, startSession, endSession, attemptLogin, requireAuth };
