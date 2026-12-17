const config = require("../config");
const users = require("../repositories/users");
const organizations = require("../repositories/organizations");
const { hmacSha256, safeEqual, sessionKey, verifyPassword, hashPassword } = require("../lib/crypto");

const COOKIE = "sharathi_session";
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const failures = new Map();
// Compared against when the email is unknown, so a wrong email costs as long as a wrong password.
const DUMMY_HASH = hashPassword("not-a-real-password");

// The password hash is part of the signature: changing a password signs that user out everywhere.
const sign = (userId, expiresAt, passwordHash) =>
  hmacSha256(sessionKey, `${userId}:${expiresAt}:${passwordHash}`, "base64url");

function readCookie(header = "") {
  const pair = header.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  return pair ? pair.slice(COOKIE.length + 1) : "";
}

/** Returns the signed-in user, or null. */
function currentUser(request) {
  const [userId, expiresAt, signature] = readCookie(request.headers.cookie).split(".");
  if (!(Number(expiresAt) > Date.now())) return null;
  const user = users.find(Number(userId));
  if (!user || !safeEqual(signature, sign(user.id, expiresAt, user.passwordHash))) return null;
  return user;
}

const isAuthenticated = (request) => currentUser(request) !== null;

const cookieOptions = () => ({
  httpOnly: true,
  secure: config.isProduction,
  sameSite: "lax", // Lax, not Strict: OAuth providers send the user back with a top-level GET.
  path: "/",
});

function startSession(res, user) {
  const expiresAt = Date.now() + config.auth.sessionTtlMs;
  res.cookie(COOKIE, `${user.id}.${expiresAt}.${sign(user.id, expiresAt, user.passwordHash)}`, {
    ...cookieOptions(),
    maxAge: config.auth.sessionTtlMs,
    encode: String,
  });
}

const endSession = (res) => res.clearCookie(COOKIE, cookieOptions());

/** Counts failed attempts per IP. Returns false once the IP is over the limit. */
function underLimit(ip) {
  const now = Date.now();
  for (const [key, entry] of failures) if (entry.resetAt < now) failures.delete(key);
  return (failures.get(ip)?.count || 0) < MAX_FAILURES;
}
function recordFailure(ip) {
  const entry = failures.get(ip) || { count: 0, resetAt: Date.now() + WINDOW_MS };
  entry.count += 1;
  failures.set(ip, entry);
}

/** Returns { status: "ok", user } or { status: "invalid" | "limited" }. */
function attemptLogin(ip, email, password) {
  if (!underLimit(ip)) return { status: "limited" };
  const user = users.findByEmail(email);
  const valid = verifyPassword(password, user?.passwordHash || DUMMY_HASH) && Boolean(user);
  if (!valid) {
    recordFailure(ip);
    return { status: "invalid" };
  }
  failures.delete(ip);
  return { status: "ok", user };
}

/** What the dashboard needs to know about the signed-in user. Never includes the hash. */
function describe(user) {
  const org = user.orgId ? organizations.find(user.orgId) : null;
  return {
    email: user.email,
    role: user.role,
    organization: org && { id: org.id, name: org.name, status: org.status },
  };
}

function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  req.user = user;
  next();
}

const requireSuperAdmin = (req, res, next) =>
  req.user?.role === "super_admin" ? next() : res.status(403).json({ error: "Super admins only." });

/** Organization pages: only that organization's admin, and only while it is active. */
function requireOrgAdmin(req, res, next) {
  if (req.user?.role !== "org_admin") {
    return res.status(403).json({ error: "Only an organization's admin can do this." });
  }
  const org = organizations.find(req.user.orgId);
  if (!org) return res.status(403).json({ error: "This organization no longer exists." });
  if (org.status !== "active") {
    return res.status(403).json({ error: "This organization is suspended. Contact the platform admin." });
  }
  req.org = org;
  next();
}

module.exports = {
  currentUser,
  isAuthenticated,
  startSession,
  endSession,
  attemptLogin,
  underLimit,
  recordFailure,
  describe,
  requireAuth,
  requireSuperAdmin,
  requireOrgAdmin,
};
