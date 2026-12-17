const connections = require("../../repositories/connections");
const oauth = require("./oauth");
const { HttpError, describeApiError } = require("../../lib/errors");

/**
 * Saves the accounts a Meta login returned for one organization.
 * An account another organization already connected is left alone and reported as taken,
 * and it is not subscribed again: its webhooks stay with its owner.
 */
async function connectOwned(pages, orgId, toAccount) {
  const taken = [];
  let connected = 0;
  for (const page of pages) {
    const { page: source, ...account } = toAccount(page);
    const owner = connections.find(account.channel, account.accountId);
    if (owner && owner.orgId !== orgId) {
      taken.push(account.name);
      continue;
    }
    const warning = await oauth.subscribePage(source).then(
      () => null,
      (error) => `Webhook subscription failed: ${describeApiError(error)}`,
    );
    connections.save({ ...account, orgId, credentials: { accessToken: source.access_token }, warning });
    connected += 1;
  }
  if (!connected) {
    throw new HttpError(409, `Already connected by another organization: ${taken.join(", ")}`);
  }
  return { connected, taken };
}

module.exports = { connectOwned };
