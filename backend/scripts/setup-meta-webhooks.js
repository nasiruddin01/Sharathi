#!/usr/bin/env node
// Points the Meta app's webhooks at this deployment.
//   node scripts/setup-meta-webhooks.js https://your-host           shows what would change
//   node scripts/setup-meta-webhooks.js https://your-host --apply   applies it
// The server must already be running there: Meta calls it to verify the URL.
const config = require("../src/config");
const graph = require("../src/channels/meta/graphClient");
const { describeApiError } = require("../src/lib/errors");

const FIELDS = {
  page: ["messages", "messaging_postbacks"],
  instagram: ["messages"],
  whatsapp_business_account: ["messages"],
};

async function main() {
  const [baseUrl] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const apply = process.argv.includes("--apply");
  const { appId, appSecret, verifyToken } = config.meta;
  if (!baseUrl?.startsWith("https://")) throw new Error("Pass the public https:// base URL.");
  if (!appId || !appSecret || !verifyToken) {
    throw new Error("Set META_APP_ID, META_APP_SECRET and META_VERIFY_TOKEN in backend/.env.");
  }

  const appToken = `${appId}|${appSecret}`;
  const callbackUrl = `${baseUrl.replace(/\/+$/, "")}/webhook/meta`;
  const { data: current = [] } = await graph.get(`/${appId}/subscriptions`, appToken);

  for (const [object, required] of Object.entries(FIELDS)) {
    const existing = current.find((item) => item.object === object);
    const existingFields = (existing?.fields || []).map((field) => field.name);
    const fields = [...new Set([...existingFields, ...required])];
    console.log(`${object}: ${existing?.callback_url || "not set"} -> ${callbackUrl} [${fields.join(", ")}]`);
    if (!apply) continue;
    try {
      await graph.post(`/${appId}/subscriptions`, appToken, null, {
        object,
        callback_url: callbackUrl,
        verify_token: verifyToken,
        fields: fields.join(","),
        include_values: true,
      });
      console.log("  done");
    } catch (error) {
      console.log(`  failed: ${describeApiError(error)}`);
      process.exitCode = 1;
    }
  }

  const { accessToken, businessAccountId } = config.whatsapp;
  if (apply && accessToken && businessAccountId) {
    await graph.post(`/${businessAccountId}/subscribed_apps`, accessToken);
    console.log("WhatsApp Business Account subscribed to this app.");
  }
  if (!apply) console.log("\nNothing changed. Add --apply to update the Meta app.");
}

main().catch((error) => {
  console.error(describeApiError(error));
  process.exit(1);
});
