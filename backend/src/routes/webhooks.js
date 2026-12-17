const express = require("express");
const channels = require("../channels");
const metaWebhook = require("../channels/meta/webhook");
const inbox = require("../services/inbox");
const { describeApiError } = require("../lib/errors");
const log = require("../lib/logger")("webhook");

const router = express.Router();

// Signatures cover the exact bytes received, so keep the raw body and parse it ourselves.
router.use(express.raw({ type: () => true, limit: "1mb" }));

const META_OBJECTS = {
  page: "facebook",
  instagram: "instagram",
  whatsapp_business_account: "whatsapp",
};

/** Verifies and acknowledges at once, then works in the background: platforms retry slow webhooks. */
function receiver(verifySignature, resolveChannel) {
  return (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!verifySignature(rawBody, req.headers)) {
      log.warn("Rejected webhook with an invalid signature", { path: req.path });
      return res.sendStatus(401);
    }
    let body;
    try {
      body = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return res.sendStatus(400);
    }
    res.status(200).send("EVENT_RECEIVED");

    const channel = resolveChannel(body);
    if (channel) {
      handleEvents(channel, body).catch((error) =>
        log.error("Webhook processing failed", { channel: channel.id, reason: describeApiError(error) }),
      );
    }
  };
}

async function handleEvents(channel, body) {
  const events = await channel.parseEvents(body);
  await Promise.all(events.map((event) => inbox.receive(channel, event)));
}

const sendChallenge = (answer) => (req, res) => {
  const response = answer(req.query, req.headers);
  if (response === null) return res.sendStatus(400);
  res.json(response);
};

router.get("/meta", (req, res) => {
  const challenge = metaWebhook.verifySubscription(req.query);
  if (challenge === null) return res.sendStatus(403);
  res.type("text/plain").send(challenge);
});
router.post(
  "/meta",
  receiver(metaWebhook.verifySignature, (body) => channels.get(META_OBJECTS[body.object])),
);

for (const id of ["x", "linkedin"]) {
  const channel = channels.get(id);
  router.get(`/${id}`, sendChallenge(channel.answerChallenge));
  router.post(`/${id}`, receiver(channel.verifySignature, () => channel));
}

module.exports = router;
