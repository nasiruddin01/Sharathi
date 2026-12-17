const axios = require("axios");
const config = require("../config");
const connections = require("../repositories/connections");
const { hmacSha256, safeEqual } = require("../lib/crypto");
const { HttpError, describeApiError } = require("../lib/errors");

// LinkedIn offers no public API for Page or member inboxes. What it does allow is
// reading and answering comments on a Page's posts (Community Management API).
const SCOPES = ["rw_organization_admin", "r_organization_social_feed", "w_organization_social_feed"];
const REFRESH_MARGIN_MS = 24 * 60 * 60 * 1000;

const rest = axios.create({ baseURL: "https://api.linkedin.com/rest", timeout: 15_000 });
const redirectUri = () => `${config.publicBaseUrl}/oauth/linkedin/callback`;
const orgUrn = (id) => `urn:li:organization:${id}`;

const headers = (token) => ({
  Authorization: `Bearer ${token}`,
  "Linkedin-Version": config.linkedin.apiVersion,
  "X-Restli-Protocol-Version": "2.0.0",
});

/** Rest.li 2.0 reserves parentheses and commas, which encodeURIComponent leaves as-is. */
const encodeUrn = (urn) => encodeURIComponent(urn).replace(/\(/g, "%28").replace(/\)/g, "%29");

async function requestToken(params) {
  const { data } = await axios.post(
    "https://www.linkedin.com/oauth/v2/accessToken",
    new URLSearchParams({
      ...params,
      client_id: config.linkedin.clientId,
      client_secret: config.linkedin.clientSecret,
    }),
    { timeout: 15_000 },
  );
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

async function getToken(accountId) {
  const connection = connections.find("linkedin", accountId);
  if (!connection) throw new Error("This LinkedIn Page is not connected.");
  const { credentials } = connection;
  if (credentials.expiresAt - REFRESH_MARGIN_MS > Date.now() || !credentials.refreshToken) {
    return credentials.accessToken;
  }
  const next = await requestToken({ grant_type: "refresh_token", refresh_token: credentials.refreshToken });
  connections.updateCredentials("linkedin", accountId, {
    ...next,
    refreshToken: next.refreshToken || credentials.refreshToken,
  });
  return next.accessToken;
}

async function subscribe(token, personUrn, organizationUrn) {
  const key = [
    `developerApplication:${encodeUrn(`urn:li:developerApplication:${config.linkedin.appId}`)}`,
    `user:${encodeUrn(personUrn)}`,
    `entity:${encodeUrn(organizationUrn)}`,
    "eventType:ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS",
  ].join(",");
  await rest.put(
    `/eventSubscriptions/(${key})`,
    { webhook: `${config.publicBaseUrl}/webhook/linkedin` },
    { headers: headers(token) },
  );
}

module.exports = {
  id: "linkedin",
  label: "LinkedIn",
  kind: "comment",
  maxLength: 1250,
  requiredEnv: ["LINKEDIN_APP_ID", "LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
  redirectUri,

  buildAuthUrl({ state }) {
    const params = new URLSearchParams({
      response_type: "code",
      client_id: config.linkedin.clientId,
      redirect_uri: redirectUri(),
      scope: SCOPES.join(" "),
      state,
    });
    return `https://www.linkedin.com/oauth/v2/authorization?${params}`;
  },

  async handleCallback({ code, orgId }) {
    const credentials = await requestToken({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
    });
    const { data } = await rest.get("/organizationAcls", {
      params: { q: "roleAssignee", role: "ADMINISTRATOR", state: "APPROVED" },
      headers: headers(credentials.accessToken),
    });
    if (!data.elements?.length) {
      throw new HttpError(400, "You are not an administrator of any LinkedIn Page.");
    }

    const taken = [];
    let connected = 0;
    for (const acl of data.elements) {
      const organizationUrn = acl.organization || acl.organizationTarget;
      const accountId = organizationUrn.split(":").pop();
      const owner = connections.find("linkedin", accountId);
      const name = await rest
        .get(`/organizations/${accountId}`, { headers: headers(credentials.accessToken) })
        .then((response) => response.data.localizedName)
        .catch(() => `LinkedIn Page ${accountId}`);
      // One LinkedIn Page belongs to one organization.
      if (owner && owner.orgId !== orgId) {
        taken.push(name);
        continue;
      }
      const warning = await subscribe(credentials.accessToken, acl.roleAssignee, organizationUrn).then(
        () => null,
        (error) => `Webhook subscription failed: ${describeApiError(error)}`,
      );
      connections.save({ orgId, channel: "linkedin", accountId, name, credentials, warning });
      connected += 1;
    }
    if (!connected) throw new HttpError(409, `Already connected by another organization: ${taken.join(", ")}`);
    return { connected, taken };
  },

  answerChallenge({ challengeCode }) {
    if (!config.linkedin.clientSecret || typeof challengeCode !== "string") return null;
    // Only sign UUIDs, so this endpoint cannot be used to forge event signatures.
    if (!/^[0-9a-f-]{36}$/i.test(challengeCode)) return null;
    return {
      challengeCode,
      challengeResponse: hmacSha256(config.linkedin.clientSecret, challengeCode, "hex"),
    };
  },

  verifySignature(rawBody, requestHeaders) {
    if (!config.linkedin.clientSecret) return false;
    const signed = Buffer.concat([Buffer.from("hmacsha256="), rawBody]);
    return safeEqual(
      requestHeaders["x-li-signature"],
      hmacSha256(config.linkedin.clientSecret, signed, "hex"),
    );
  },

  parseEvents: (body) =>
    (body.notifications || [])
      .filter((item) => item.action === "COMMENT")
      .map((item) => ({ item, comment: item.decoratedGeneratedActivity?.comment }))
      .filter(({ item, comment }) => comment?.text && comment.owner !== item.organizationalEntity)
      .map(({ item, comment }) => ({
        eventId: String(item.notificationId),
        accountId: item.organizationalEntity.split(":").pop(),
        contactId: comment.owner,
        text: comment.text,
        context: { postUrn: item.sourcePost, commentUrn: comment.entity.replace(/\s/g, "") },
      })),

  async send({ accountId, text, context }) {
    await rest.post(
      `/socialActions/${encodeUrn(context.commentUrn)}/comments`,
      {
        actor: orgUrn(accountId),
        object: context.postUrn,
        parentComment: context.commentUrn,
        message: { text },
      },
      { headers: headers(await getToken(accountId)) },
    );
  },
};
