const axios = require("axios");
const config = require("../../config");

const client = axios.create({
  baseURL: `https://graph.facebook.com/${config.meta.graphVersion}`,
  timeout: 15_000,
});

// Tokens go in the Authorization header so they never appear in URLs or access logs.
const authorized = (token) => ({ headers: { Authorization: `Bearer ${token}` } });

module.exports = {
  get: async (path, token, params) =>
    (await client.get(path, { ...(token && authorized(token)), params })).data,
  post: async (path, token, body, params) =>
    (await client.post(path, body, { ...authorized(token), params })).data,
  delete: async (path, token) => (await client.delete(path, authorized(token))).data,
};
