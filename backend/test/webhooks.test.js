const { test, before, after, beforeEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const { startServer, waitFor } = require("./helpers");
const { hmacSha256 } = require("../src/lib/crypto");
const aiAgent = require("../src/services/aiAgent");
const channels = require("../src/channels");
const conversations = require("../src/repositories/conversations");
const connections = require("../src/repositories/connections");
const organizations = require("../src/repositories/organizations");

let server;
let orgId;
const sent = [];
const list = () => conversations.list(orgId);

before(async () => {
  server = await startServer();
  orgId = organizations.defaultId();
  // Events are answered only for accounts an organization connected.
  for (const [channel, accountId] of [["facebook", "page1"], ["instagram", "page1"], ["linkedin", "99"]]) {
    connections.save({ orgId, channel, accountId, name: accountId, credentials: { accessToken: "T" } });
  }
  mock.method(aiAgent, "generateReply", async () => "Riverborn builds AI systems.");
  for (const channel of channels.all) {
    mock.method(channel, "send", async (message) => void sent.push({ channel: channel.id, ...message }));
  }
});
after(() => server.close());
beforeEach(() => {
  sent.length = 0;
  conversations.removeAll(orgId);
});

const post = (path, body, headers) =>
  server.request(path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body });

const postMeta = (payload) => {
  const body = JSON.stringify(payload);
  return post("/webhook/meta", body, {
    "X-Hub-Signature-256": `sha256=${hmacSha256("meta-secret", body, "hex")}`,
  });
};

const messaging = (object, mid, message = {}) => ({
  object,
  entry: [
    {
      id: "page1",
      messaging: [
        { sender: { id: "user1" }, recipient: { id: "page1" }, message: { mid, text: "What is Riverborn?", ...message } },
      ],
    },
  ],
});

test("Meta verification handshake", async () => {
  const query = (token) => `/webhook/meta?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`;
  const ok = await server.request(query("verify-me"));
  assert.equal(await ok.text(), "42");
  assert.equal((await server.request(query("wrong"))).status, 403);
});

test("webhooks with a bad signature are rejected", async () => {
  const body = JSON.stringify(messaging("page", "bad"));
  assert.equal((await post("/webhook/meta", body, { "X-Hub-Signature-256": "sha256=00" })).status, 401);
  assert.equal((await post("/webhook/meta", body)).status, 401);
  assert.equal((await post("/webhook/x", body)).status, 401);
  assert.equal((await post("/webhook/linkedin", body)).status, 401);
  assert.equal(list().length, 0);
});

for (const [object, channel] of [
  ["page", "facebook"],
  ["instagram", "instagram"],
]) {
  test(`${channel} messages are answered once, even when redelivered`, async () => {
    const payload = messaging(object, `mid-${channel}`);
    await postMeta(payload);
    await postMeta(payload);
    await waitFor(() => list()[0]?.lastMessage?.role === "assistant");
    assert.equal(sent.length, 1);
    assert.deepEqual(
      { channel: sent[0].channel, accountId: sent[0].accountId, contactId: sent[0].contactId },
      { channel, accountId: "page1", contactId: "user1" },
    );
  });
}

test("echoes of our own messages are ignored", async () => {
  await postMeta(messaging("page", "mid-echo", { is_echo: true }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(list().length, 0);
});

test("WhatsApp text messages are answered, other numbers and statuses are not", async () => {
  const value = (phoneNumberId, extra) => ({
    field: "messages",
    value: { metadata: { phone_number_id: phoneNumberId }, ...extra },
  });
  const message = (id) => ({ id, from: "8801700000000", type: "text", text: { body: "Price?" } });
  await postMeta({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          value("555", {
            contacts: [{ wa_id: "8801700000000", profile: { name: "Rahim" } }],
            messages: [message("wamid.1")],
          }),
          value("999", { messages: [message("wamid.2")] }),
          value("555", { statuses: [{ id: "wamid.0", status: "read" }] }),
        ],
      },
    ],
  });
  await waitFor(() => sent.length === 1);
  assert.equal(sent[0].contactId, "8801700000000");
  assert.equal(list().length, 1);
  assert.equal(list()[0].contactName, "Rahim");
});

test("a WhatsApp number an organization connected is answered for that organization", async () => {
  const other = organizations.create("Other Co");
  connections.save({ orgId: other.id, channel: "whatsapp", accountId: "321", name: "Other", credentials: { accessToken: "OTHER" } });
  await postMeta({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "321" }, messages: [{ id: "wamid.9", from: "8801900000000", type: "text", text: { body: "Hi" } }] } }] }],
  });
  await waitFor(() => sent.some((message) => message.accountId === "321"));
  assert.equal(conversations.list(other.id).length, 1);
  assert.equal(list().some((conversation) => conversation.accountId === "321"), false);
});

test("LinkedIn comments are answered, our own and likes are not", async () => {
  // Reference vector from LinkedIn's webhook documentation format.
  const code = "890e4665-4dfe-4ab1-b689-ed553bceeed0";
  const challenge = await (await server.request(`/webhook/linkedin?challengeCode=${code}`)).json();
  assert.equal(challenge.challengeResponse, hmacSha256("li-secret", code, "hex"));
  assert.equal((await server.request("/webhook/linkedin?challengeCode=hmacsha256=evil")).status, 400);

  const notification = (id, action, owner) => ({
    notificationId: id,
    action,
    organizationalEntity: "urn:li:organization:99",
    sourcePost: "urn:li:activity:1",
    decoratedGeneratedActivity: {
      comment: { entity: "urn:li:comment:(urn:li:activity:1, 2)", owner, text: "Do you build voice agents?" },
    },
  });
  const body = JSON.stringify({
    type: "ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS",
    notifications: [
      notification(1, "COMMENT", "urn:li:person:abc"),
      notification(2, "COMMENT", "urn:li:organization:99"),
      notification(3, "LIKE", "urn:li:person:abc"),
    ],
  });
  await post("/webhook/linkedin", body, { "X-LI-Signature": hmacSha256("li-secret", `hmacsha256=${body}`, "hex") });
  await waitFor(() => sent.length === 1);
  assert.deepEqual(sent[0].context, {
    postUrn: "urn:li:activity:1",
    commentUrn: "urn:li:comment:(urn:li:activity:1,2)",
  });
});

test("X challenge signs only valid tokens", async () => {
  const token = "a".repeat(48);
  const body = await (await server.request(`/webhook/x?crc_token=${token}`)).json();
  assert.equal(body.response_token, `sha256=${hmacSha256("x-secret", token, "base64")}`);
  assert.equal((await server.request("/webhook/x?crc_token=%7B%22data%22%3A1%7D")).status, 400);

  const forged = await server.request(`/webhook/x?crc_token=${token}&nonce=1`, {
    headers: { "X-Twitter-Webhooks-Signature-OAuth2": "sha256=forged" },
  });
  assert.equal(forged.status, 400);
});

test("a failed delivery is kept and marked in the inbox", async () => {
  const facebook = channels.get("facebook");
  facebook.send.mock.mockImplementationOnce(async () => {
    throw new Error("token expired");
  });
  await postMeta(messaging("page", "mid-fail"));
  await waitFor(() => list()[0]?.lastMessage?.role === "assistant");
  const [last] = conversations.messages(list()[0].id).slice(-1);
  assert.equal(last.status, "failed");
  assert.equal(last.error, "token expired");
});

test("messages for an account no organization connected are ignored", async () => {
  const payload = messaging("page", "mid-stranger");
  payload.entry[0].id = "stranger";
  payload.entry[0].messaging[0].recipient.id = "stranger";
  await postMeta(payload);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(sent.length, 0);
  assert.equal(list().length, 0);
});

test("a suspended organization's agent stays silent", async () => {
  organizations.setStatus(orgId, "suspended");
  try {
    await postMeta(messaging("page", "mid-suspended"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(sent.length, 0);
  } finally {
    organizations.setStatus(orgId, "active");
  }
});
