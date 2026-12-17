const config = require("../../config");
const { hmacSha256, safeEqual } = require("../../lib/crypto");

/** GET handshake Meta performs when the callback URL is registered. */
function verifySubscription(query) {
  const valid =
    query["hub.mode"] === "subscribe" &&
    config.meta.verifyToken !== "" &&
    safeEqual(query["hub.verify_token"], config.meta.verifyToken);
  return valid ? String(query["hub.challenge"]) : null;
}

function verifySignature(rawBody, headers) {
  if (!config.meta.appSecret) return false;
  const expected = `sha256=${hmacSha256(config.meta.appSecret, rawBody, "hex")}`;
  return safeEqual(headers["x-hub-signature-256"], expected);
}

/** Messenger and Instagram share the same `entry[].messaging[]` shape. */
function parseMessagingEvents(body) {
  return (body.entry || []).flatMap((entry) =>
    (entry.messaging || [])
      .filter((event) => event.sender?.id && event.message?.text && !event.message.is_echo)
      .map((event) => ({
        eventId: event.message.mid,
        accountId: String(event.recipient?.id || entry.id),
        contactId: String(event.sender.id),
        text: event.message.text,
      })),
  );
}

module.exports = { verifySubscription, verifySignature, parseMessagingEvents };
