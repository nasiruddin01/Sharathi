const config = require("../../config");
const graph = require("./graphClient");
const { HttpError } = require("../../lib/errors");

const redirectUri = () => config.meta.redirectUri || `${config.publicBaseUrl}/facebook-callback`;

function buildAuthUrl({ state, scopes }) {
  const params = new URLSearchParams({
    client_id: config.meta.appId,
    redirect_uri: redirectUri(),
    scope: scopes.join(","),
    response_type: "code",
    state,
  });
  return `https://www.facebook.com/${config.meta.graphVersion}/dialog/oauth?${params}`;
}

/** Exchanges the code for a long-lived user token and returns the Pages it manages. */
async function fetchManagedPages(code) {
  const { appId, appSecret } = config.meta;
  const shortLived = await graph.get("/oauth/access_token", null, {
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri(),
    code,
  });
  const longLived = await graph.get("/oauth/access_token", null, {
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLived.access_token,
  });
  const pages = await graph.get("/me/accounts", longLived.access_token, {
    fields: "id,name,access_token,instagram_business_account{id,username}",
    limit: 100,
  });
  return allowedPages(pages.data || []);
}

/** Keeps only the Pages listed in META_ALLOWED_PAGE_IDS, when that list is set. */
function allowedPages(pages) {
  const allowed = config.meta.allowedPageIds;
  if (!allowed.length) return pages;
  const kept = pages.filter((page) => allowed.includes(page.id));
  if (!kept.length) {
    throw new HttpError(400, "None of the Pages you allowed are in META_ALLOWED_PAGE_IDS.");
  }
  return kept;
}

/** Routes the Page's messaging webhooks (and those of its linked Instagram account) to this app. */
const subscribePage = (page) =>
  graph.post(`/${page.id}/subscribed_apps`, page.access_token, null, {
    subscribed_fields: "messages,messaging_postbacks",
  });

/** Stops the Page's webhooks reaching this app. */
const unsubscribePage = (pageId, token) => graph.delete(`/${pageId}/subscribed_apps`, token);

module.exports = { redirectUri, buildAuthUrl, fetchManagedPages, allowedPages, subscribePage, unsubscribePage };
