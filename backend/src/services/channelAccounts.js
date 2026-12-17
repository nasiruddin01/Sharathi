const channels = require("../channels");
const connections = require("../repositories/connections");
const { describeApiError } = require("../lib/errors");
const log = require("../lib/logger")("channel-accounts");

/**
 * Removes a connected account. Best effort at the platform (so it stops sending events),
 * always here. Returns a warning when the platform call failed.
 */
async function disconnect(connection) {
  let warning = null;
  try {
    await channels.get(connection.channel)?.disconnect?.(connection);
  } catch (error) {
    warning = `Removed here, but the platform still sends its events: ${describeApiError(error)}`;
    log.warn("Platform disconnect failed", { channel: connection.channel, reason: warning });
  }
  connections.remove(connection.channel, connection.accountId);
  return warning;
}

module.exports = { disconnect };
