const { test, before, after, mock } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers");
const aiAgent = require("../src/services/aiAgent");
const connections = require("../src/repositories/connections");
const graph = require("../src/channels/meta/graphClient");

let server;
let cookie;
const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", cookie },
  body: JSON.stringify(body),
});

before(async () => {
  server = await startServer();
});
after(() => server.close());

test("the dashboard API needs a login", async () => {
  for (const path of ["/api/messages", "/api/platforms", "/api/settings/prompt", "/api/platforms/facebook/connect"]) {
    assert.equal((await server.request(path)).status, 401, path);
  }
  assert.equal((await server.request("/healthz")).status, 200);
});

test("a forged session cookie is rejected", async () => {
  const forged = `sharathi_session=${Date.now() + 1e6}.forged`;
  assert.equal((await server.request("/api/messages", { headers: { cookie: forged } })).status, 401);
});

test("login works with the right password only", async () => {
  assert.equal((await server.request("/api/auth/login", json({ password: "wrong" }))).status, 401);
  const response = await server.request("/api/auth/login", json({ password: "correct-horse-battery" }));
  assert.equal(response.status, 200);
  const header = response.headers.get("set-cookie");
  assert.match(header, /HttpOnly/);
  cookie = header.split(";")[0];
  assert.equal((await server.request("/api/messages", { headers: { cookie } })).status, 200);
});

test("the platform list never exposes tokens", async () => {
  connections.save({ channel: "facebook", accountId: "1", name: "Page", credentials: { accessToken: "SECRET" } });
  const body = await (await server.request("/api/platforms", { headers: { cookie } })).text();
  assert.doesNotMatch(body, /SECRET|wa-token|x-bearer/);
  assert.deepEqual(
    JSON.parse(body).channels.map((channel) => channel.id),
    ["facebook", "instagram", "whatsapp", "x", "linkedin"],
  );
});

test("tokens are encrypted at rest", () => {
  const db = require("../src/db");
  assert.doesNotMatch(db.prepare("SELECT credentials FROM connections").get().credentials, /SECRET/);
  assert.equal(connections.find("facebook", "1").credentials.accessToken, "SECRET");
});

test("connecting redirects with a single-use state", async () => {
  const response = await server.request("/api/platforms/x/connect", { headers: { cookie } });
  const url = new URL(response.headers.get("location"));
  assert.equal(url.origin, "https://x.com");
  assert.equal(url.searchParams.get("redirect_uri"), "https://inbox.test/oauth/x/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");

  const unknown = await server.request("/oauth/x/callback?code=abc&state=unknown", { headers: { cookie } });
  assert.match(unknown.headers.get("location"), /error=/);
});

test("the prompt is stored as data and returned verbatim", async () => {
  const newPrompt = "Be brief. ${process.exit(1)} `code`";
  assert.equal((await server.request("/api/settings/prompt", json({ newPrompt }))).status, 200);
  const response = await server.request("/api/settings/prompt", { headers: { cookie } });
  assert.equal((await response.json()).prompt, newPrompt);
});

test("the simulator answers without contacting the platform", async () => {
  const reply = mock.method(aiAgent, "generateReply", async () => "Hi!");
  const send = mock.method(graph, "post", async () => ({}));
  const response = await server.request(
    "/api/chat",
    json({ userId: "tester", messageText: "What is Riverborn?", platform: "facebook" }),
  );
  assert.equal((await response.json()).reply, "Hi!");
  assert.equal(send.mock.callCount(), 0);
  reply.mock.restore();
  send.mock.restore();
});

test("disconnecting a Facebook Page also unsubscribes it at Meta", async () => {
  connections.save({ channel: "facebook", accountId: "42", name: "Old Page", credentials: { accessToken: "PAGE42" } });
  const unsubscribe = mock.method(graph, "delete", async () => ({ success: true }));
  const res = await server.request("/api/platforms/facebook/accounts/42", { method: "DELETE", headers: { cookie } });
  assert.equal(res.status, 200);
  assert.deepEqual(unsubscribe.mock.calls[0].arguments, ["/42/subscribed_apps", "PAGE42"]);
  assert.equal(connections.find("facebook", "42"), null);
  unsubscribe.mock.restore();
});

test("a failed unsubscribe still removes the Page and says so", async () => {
  connections.save({ channel: "facebook", accountId: "43", name: "Page", credentials: { accessToken: "T" } });
  const unsubscribe = mock.method(graph, "delete", async () => {
    throw new Error("network down");
  });
  const body = await (
    await server.request("/api/platforms/facebook/accounts/43", { method: "DELETE", headers: { cookie } })
  ).json();
  assert.match(body.warning, /still sends/);
  assert.equal(connections.find("facebook", "43"), null);
  unsubscribe.mock.restore();
});

test("only Pages in META_ALLOWED_PAGE_IDS are connected", () => {
  const config = require("../src/config");
  const { allowedPages } = require("../src/channels/meta/oauth");
  const pages = [{ id: "1" }, { id: "2" }, { id: "3" }];
  assert.equal(allowedPages(pages).length, 3, "an empty list allows every Page");
  config.meta.allowedPageIds = ["2"];
  try {
    assert.deepEqual(allowedPages(pages), [{ id: "2" }]);
    assert.throws(() => allowedPages([{ id: "9" }]), /META_ALLOWED_PAGE_IDS/);
  } finally {
    config.meta.allowedPageIds = [];
  }
});
