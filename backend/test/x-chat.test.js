const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers");
const config = require("../src/config");
const api = require("../src/channels/x/api");
const x = require("../src/channels/x");

// Runs the real X Chat SDK on both sides; only the HTTP API is faked.
test("X Chat messages are decrypted, and replies are encrypted for the customer", async () => {
  const { createChat } = await import("@xdevplatform/chat-xdk-server");
  const US = "1111111111111111111";
  const CUSTOMER = "2222222222222222222";
  const conversationId = `${US}-${CUSTOMER}`;

  const publicKeys = {};
  async function createUser(userId) {
    const chat = await createChat({ resolvePublicKeys: async (ids) => Object.fromEntries(ids.map((id) => [id, publicKeys[id]])) });
    const { publicKey: key } = chat.generateKeypairs();
    publicKeys[userId] = [
      {
        public_key_version: "1",
        public_key: key.publicKey,
        signing_public_key: key.signingPublicKey,
        identity_public_key_signature: key.identityPublicKeySignature,
      },
    ];
    chat.setIdentity({ userId, signingKeyVersion: "1" });
    chat.setCacheKeys(true);
    return chat;
  }
  const us = await createUser(US);
  const customer = await createUser(CUSTOMER);
  config.x.chatPrivateKeys = Buffer.from(us.exportKeys()).toString("base64");
  config.x.chatKeyVersion = "1";

  const posts = [];
  mock.method(api, "asUser", async (accountId, method, path, { body } = {}) => {
    const user = path.match(/^\/users\/(\d+)\/public_keys$/)?.[1];
    if (user) return { data: publicKeys[user] };
    if (method === "post") posts.push({ path, body });
    return { data: [] };
  });

  const keyChange = await customer.prepareConversationKeyChangeAsync({ conversationId });
  const outgoing = customer.encryptMessage({ conversationId, text: "What does Riverborn do?" });
  const keyEvent = keyChange.actionSignatures[0].encodedMessageEventDetail;
  assert.ok(keyEvent);

  // The server assembles the delivered key-change event, so seed our session with the
  // raw key the way a verified key change would.
  const { getSession } = require("../src/channels/x/chatSession");
  const session = await getSession(US);
  const decrypted = session.decryptEvent({
    eventB64: outgoing.eventB64,
    conversationKeys: { [keyChange.conversationKeyVersion]: keyChange.conversationKey },
    signingKeys: [
      {
        userId: CUSTOMER,
        publicKeyVersion: "1",
        publicKey: publicKeys[CUSTOMER][0].signing_public_key,
        identityPublicKey: publicKeys[CUSTOMER][0].public_key,
        identityPublicKeySignature: publicKeys[CUSTOMER][0].identity_public_key_signature,
      },
    ],
  });
  assert.equal(decrypted.type, "message");
  assert.equal(decrypted.content.contentType, "text");
  assert.equal(decrypted.content.text, "What does Riverborn do?");

  await x.send({
    accountId: US,
    contactId: CUSTOMER,
    text: "We build AI systems.",
    context: { conversationId, isRequest: false },
  });
  assert.deepEqual(
    posts.map((item) => item.path),
    [`/chat/conversations/${conversationId}/keys`, `/chat/conversations/${conversationId}/messages`],
  );
  assert.ok(posts[1].body.encoded_message_create_event);
  assert.doesNotMatch(JSON.stringify(posts[1].body), /We build AI systems/);
});
