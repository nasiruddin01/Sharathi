#!/usr/bin/env node
// One-time: gives the server the X Chat keys of the connected X account.
// Run it on the server, after connecting X in the dashboard.
//   - Account never used X Chat: creates and registers new keys.
//   - Account already has keys: asks for its X Chat PIN and reuses them. New keys are
//     never registered over existing ones, because that would break X Chat in the X app.
const fs = require("fs");
const path = require("path");
const readline = require("readline");
require("../src/config");
const connections = require("../src/repositories/connections");
const api = require("../src/channels/x/api");
const { describeApiError } = require("../src/lib/errors");

const envPath = process.env.ENV_FILE || path.join(__dirname, "../.env");

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer.trim());
    });
    rl._writeToOutput = () => {};
  });
}

async function unlockExisting(createChat, record) {
  const backup = record.juicebox_config;
  if (!backup) throw new Error("X returned no key backup for this account. Open X Chat in the X app and set a PIN first.");
  const chat = await createChat({
    juiceboxConfig: JSON.stringify(backup),
    getAuthToken: async (realmId) => {
      const realm = (backup.token_map || []).find((item) => item.key === realmId);
      if (!realm?.value?.token) throw new Error(`X returned no token for key-backup realm ${realmId}.`);
      return realm.value.token;
    },
  });
  await chat.unlock(await askHidden("X Chat PIN (not shown): "));
  return { chat, version: String(record.public_key_version) };
}

async function registerNew(createChat, accountId) {
  const chat = await createChat();
  const { publicKey: key } = chat.generateKeypairs();
  const { data } = await api.asUser(accountId, "post", `/users/${accountId}/public_keys`, {
    body: {
      public_key: {
        identity_public_key_signature: key.identityPublicKeySignature,
        public_key: key.publicKey,
        public_key_fingerprint: key.publicKeyFingerprint,
        registration_method: key.registrationMethod,
        signing_public_key: key.signingPublicKey,
        signing_public_key_signature: key.signingPublicKeySignature,
      },
    },
  });
  return { chat, version: String(data.public_key_version) };
}

function saveToEnv(values) {
  const kept = (fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "")
    .split("\n")
    .filter((line) => !Object.keys(values).some((name) => line.startsWith(`${name}=`)))
    .join("\n")
    .trimEnd();
  const added = Object.entries(values).map(([name, value]) => `${name}=${value}`);
  fs.writeFileSync(envPath, `${kept}\n${added.join("\n")}\n`, { mode: 0o600 });
}

async function main() {
  const account = connections.list().find((item) => item.channel === "x");
  if (!account) throw new Error("Connect the X account in the dashboard first.");

  const { createChat } = await import("@xdevplatform/chat-xdk-server");
  const { data: records = [] } = await api.asUser(
    account.accountId,
    "get",
    `/users/${account.accountId}/public_keys`,
  );
  const latest = records.sort((a, b) => Number(b.public_key_version) - Number(a.public_key_version))[0];
  const { chat, version } = latest
    ? await unlockExisting(createChat, latest)
    : await registerNew(createChat, account.accountId);

  const keys = chat.exportKeys();
  saveToEnv({ X_CHAT_PRIVATE_KEYS: Buffer.from(keys).toString("base64"), X_CHAT_KEY_VERSION: version });
  keys.fill(0);
  chat.free();
  console.log(`Saved the X Chat keys for ${account.name}. Restart the server to use them.`);
}

main().catch((error) => {
  console.error(describeApiError(error));
  process.exit(1);
});
