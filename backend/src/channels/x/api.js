const axios = require("axios");
const config = require("../../config");
const connections = require("../../repositories/connections");

const client = axios.create({ baseURL: "https://api.x.com/2", timeout: 15_000 });
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const refreshing = new Map();

async function requestToken(params) {
  const { data } = await client.post("/oauth2/token", new URLSearchParams(params), {
    auth: { username: config.x.clientId, password: config.x.clientSecret },
  });
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };
}

/** X refresh tokens are single-use, so concurrent callers must share one refresh. */
async function getUserToken(accountId) {
  const connection = connections.find("x", accountId);
  if (!connection) throw new Error("This X account is not connected.");
  const { credentials } = connection;
  if (credentials.expiresAt - REFRESH_MARGIN_MS > Date.now()) return credentials.accessToken;

  if (!refreshing.has(accountId)) {
    const refresh = requestToken({ grant_type: "refresh_token", refresh_token: credentials.refreshToken })
      .then((next) => {
        connections.updateCredentials("x", accountId, next);
        return next.accessToken;
      })
      .finally(() => refreshing.delete(accountId));
    refreshing.set(accountId, refresh);
  }
  return refreshing.get(accountId);
}

async function request(method, path, token, { body, params } = {}) {
  const { data } = await client.request({
    method,
    url: path,
    data: body,
    params,
    headers: { Authorization: `Bearer ${token}` },
  });
  return data;
}

const asUser = async (accountId, method, path, options) =>
  request(method, path, await getUserToken(accountId), options);
const asApp = (method, path, options) => request(method, path, config.x.bearerToken, options);

module.exports = { requestToken, request, asUser, asApp };
