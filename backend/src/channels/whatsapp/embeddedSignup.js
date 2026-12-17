const crypto = require("crypto");
const config = require("../../config");
const connections = require("../../repositories/connections");
const graph = require("../meta/graphClient");
const { HttpError, describeApiError } = require("../../lib/errors");
const log = require("../../lib/logger")("whatsapp-signup");

/**
 * WhatsApp Embedded Signup: the organization's admin picks or creates a WhatsApp Business
 * account and number in Meta's signup dialog, which redirects back with a code. The code becomes a
 * business token that only reaches the accounts the admin granted to this app.
 */

const appToken = () => `${config.meta.appId}|${config.meta.appSecret}`;

/** Meta's signup dialog, opened as a full-page redirect so the code exchange knows the redirect URI. */
function buildAuthUrl({ state, redirectUri, existingAppNumber }) {
  const params = new URLSearchParams({
    client_id: config.meta.appId,
    redirect_uri: redirectUri,
    state,
    config_id: config.meta.whatsappConfigId,
    response_type: "code",
    override_default_response_type: "true",
    extras: JSON.stringify({
      setup: {},
      sessionInfoVersion: "3",
      // Keeps a number that is on the WhatsApp Business app working there too.
      ...(existingAppNumber && { featureType: "whatsapp_business_app_onboarding" }),
    }),
  });
  return `https://www.facebook.com/${config.meta.graphVersion}/dialog/oauth?${params}`;
}

async function exchangeCode(code, redirectUri) {
  const { access_token: accessToken } = await graph.get("/oauth/access_token", null, {
    client_id: config.meta.appId,
    client_secret: config.meta.appSecret,
    redirect_uri: redirectUri,
    code,
  });
  return accessToken;
}

/** The WhatsApp Business accounts this token was granted, read from Meta, not from the browser. */
async function grantedBusinessAccounts(accessToken) {
  const { data } = await graph.get("/debug_token", appToken(), { input_token: accessToken });
  if (!data?.is_valid || String(data.app_id) !== String(config.meta.appId)) {
    throw new HttpError(400, "Meta did not confirm this WhatsApp login. Try again.");
  }
  const ids = (data.granular_scopes || [])
    .filter((scope) => scope.scope === "whatsapp_business_management")
    .flatMap((scope) => scope.target_ids || []);
  // Tokens from a configuration with an expiry stop working then; 0 means never.
  const expiresAt = Number(data.expires_at) > 0 ? Number(data.expires_at) * 1000 : null;
  return { wabaIds: [...new Set(ids.map(String))], expiresAt };
}

const expiryNote = (expiresAt) =>
  expiresAt
    ? `Access ends ${new Date(expiresAt).toISOString().slice(0, 10)}. Connect again before then to renew it.`
    : null;

const phoneNumbers = async (wabaId, accessToken) =>
  (
    await graph.get(`/${wabaId}/phone_numbers`, accessToken, {
      fields: "id,display_phone_number,verified_name,platform_type",
    })
  ).data || [];

/** A number not yet on the Cloud API has to be registered before it can send. */
async function register(number, accessToken) {
  if (number.platform_type === "CLOUD_API") return { pin: null, warning: null };
  const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  try {
    await graph.post(`/${number.id}/register`, accessToken, { messaging_product: "whatsapp", pin });
    return { pin, warning: null };
  } catch (error) {
    return { pin: null, warning: `Number registration failed: ${describeApiError(error)}` };
  }
}

/**
 * Connects the numbers granted in Embedded Signup to one organization.
 * phoneNumberId, when the popup reported it, limits this to the number the admin just set up.
 */
/** Runs one Meta call, turning a failure into a clear message that names the step. */
async function step(name, call) {
  try {
    return await call();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const reason = describeApiError(error);
    log.warn("Embedded Signup step failed", { step: name, reason });
    throw new HttpError(502, `WhatsApp setup failed while ${name}: ${reason}`);
  }
}

async function connect({ code, orgId, redirectUri, phoneNumberId }) {
  if (!code) throw new HttpError(400, "Missing code from Meta.");
  const accessToken = await step("exchanging Meta's code", () => exchangeCode(code, redirectUri));
  const { wabaIds, expiresAt } = await step("reading the shared accounts", () => grantedBusinessAccounts(accessToken));
  if (!wabaIds.length) throw new HttpError(400, "No WhatsApp Business account was shared with this app.");

  const taken = [];
  let connected = 0;
  for (const wabaId of wabaIds) {
    const numbers = (await step("listing phone numbers", () => phoneNumbers(wabaId, accessToken))).filter(
      (number) => !phoneNumberId || String(number.id) === String(phoneNumberId),
    );
    if (!numbers.length) continue;

    let subscribeWarning = null;
    const mine = numbers.filter((number) => {
      const owner = connections.find("whatsapp", String(number.id));
      if (owner && owner.orgId !== orgId) taken.push(number.display_phone_number);
      return !owner || owner.orgId === orgId;
    });
    if (!mine.length) continue;
    // Routes this business account's message webhooks to the app.
    await graph.post(`/${wabaId}/subscribed_apps`, accessToken).catch((error) => {
      subscribeWarning = `Webhook subscription failed: ${describeApiError(error)}`;
    });

    for (const number of mine) {
      const { pin, warning } = await register(number, accessToken);
      connections.save({
        orgId,
        channel: "whatsapp",
        accountId: String(number.id),
        name: [number.verified_name, number.display_phone_number].filter(Boolean).join(" · "),
        credentials: { accessToken, wabaId, expiresAt, ...(pin && { pin }) },
        warning: subscribeWarning || warning || expiryNote(expiresAt),
      });
      connected += 1;
      log.info("WhatsApp number connected", { orgId, wabaId });
    }
  }
  if (!connected) {
    throw new HttpError(
      409,
      taken.length
        ? `Already connected by another organization: ${taken.join(", ")}`
        : "No WhatsApp number was found in the shared account. Finish adding a number in Meta's window.",
    );
  }
  return { connected, taken };
}

/** Stops webhooks for the business account, unless another of our numbers still uses it. */
async function disconnect(connection) {
  const { wabaId, accessToken } = connection.credentials || {};
  if (!wabaId || !accessToken) return;
  const sharedWith = connections
    .listWithCredentials(connection.orgId)
    .filter((other) => other.channel === "whatsapp" && other.accountId !== connection.accountId)
    .some((other) => other.credentials?.wabaId === wabaId);
  if (!sharedWith) await graph.delete(`/${wabaId}/subscribed_apps`, accessToken);
}

module.exports = { buildAuthUrl, connect, disconnect };
