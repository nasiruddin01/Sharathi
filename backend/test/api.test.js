const { test, before, after, mock } = require("node:test");
const assert = require("node:assert/strict");
const { startServer } = require("./helpers");
const aiAgent = require("../src/services/aiAgent");
const connections = require("../src/repositories/connections");
const conversations = require("../src/repositories/conversations");
const organizations = require("../src/repositories/organizations");
const graph = require("../src/channels/meta/graphClient");
const { connectOwned } = require("../src/channels/meta/connect");

let server;
let superCookie;
let riverbornCookie;
let acmeCookie;
let riverbornId;
let acmeId;

const send = (method, path, cookie, body) =>
  server.request(path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie && { cookie }) },
    body: body && JSON.stringify(body),
  });
const get = (path, cookie) => server.request(path, { headers: cookie ? { cookie } : {} });

async function login(email, password) {
  const response = await send("POST", "/api/auth/login", null, { email, password });
  assert.equal(response.status, 200, `login ${email}`);
  const header = response.headers.get("set-cookie");
  assert.match(header, /HttpOnly/);
  return header.split(";")[0];
}

before(async () => {
  server = await startServer();
  riverbornId = organizations.defaultId();
});
after(() => server.close());

test("the dashboard API needs a login", async () => {
  for (const path of ["/api/messages", "/api/platforms", "/api/settings/agent", "/api/admin/orgs"]) {
    assert.equal((await get(path)).status, 401, path);
  }
  assert.equal((await get("/healthz")).status, 200);
});

test("a forged session cookie is rejected", async () => {
  const forged = `sharathi_session=1.${Date.now() + 1e6}.forged`;
  assert.equal((await get("/api/admin/orgs", forged)).status, 401);
});

test("the super admin from .env can sign in, with the right password only", async () => {
  const wrong = await send("POST", "/api/auth/login", null, { email: "admin", password: "wrong" });
  assert.equal(wrong.status, 401);
  superCookie = await login("admin", "correct-horse-battery");
  const session = await (await get("/api/auth/session", superCookie)).json();
  assert.equal(session.user.role, "super_admin");
});

test("existing data starts in the Riverborn organization", async () => {
  const { organizations: list } = await (await get("/api/admin/orgs", superCookie)).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Riverborn");
  assert.equal(list[0].isDefault, true);
  assert.equal(list[0].adminEmail, null);
});

test("the super admin manages organizations but cannot read conversations", async () => {
  for (const path of ["/api/messages", "/api/platforms", "/api/settings/agent"]) {
    assert.equal((await get(path, superCookie)).status, 403, path);
  }
  const created = await send("POST", "/api/admin/orgs", superCookie, {
    name: "Acme",
    adminEmail: "owner@acme.test",
    adminPassword: "acme-password-1",
  });
  assert.equal(created.status, 201);
  acmeId = (await created.json()).id;
  assert.equal(
    (await send("POST", `/api/admin/orgs/${riverbornId}/admin`, superCookie, {
      email: "team@riverborn.test",
      password: "riverborn-pass-1",
    })).status,
    201,
  );
  // One admin per organization.
  assert.equal(
    (await send("POST", `/api/admin/orgs/${acmeId}/admin`, superCookie, {
      email: "second@acme.test",
      password: "acme-password-2",
    })).status,
    409,
  );
  riverbornCookie = await login("team@riverborn.test", "riverborn-pass-1");
  acmeCookie = await login("OWNER@acme.test", "acme-password-1");
});

test("organization admins cannot reach the super admin API", async () => {
  assert.equal((await get("/api/admin/orgs", acmeCookie)).status, 403);
});

test("an organization sees only its own accounts and conversations", async () => {
  connections.save({ orgId: riverbornId, channel: "facebook", accountId: "1", name: "RB Page", credentials: { accessToken: "SECRET" } });
  const chat = conversations.open({ orgId: riverbornId, channel: "facebook", accountId: "1", contactId: "u1" });
  conversations.addMessage(chat.id, { role: "user", content: "hello" });

  const riverborn = await (await get("/api/platforms", riverbornCookie)).text();
  assert.match(riverborn, /RB Page/);
  assert.doesNotMatch(riverborn, /SECRET|wa-token|x-bearer/);

  const acme = await (await get("/api/platforms", acmeCookie)).json();
  assert.equal(acme.channels.flatMap((channel) => channel.accounts).length, 0, "no Riverborn or .env accounts");
  assert.equal((await (await get("/api/messages", acmeCookie)).json()).total, 0);
  assert.equal((await get(`/api/messages/${chat.id}/history`, acmeCookie)).status, 404);
  assert.equal((await send("DELETE", `/api/messages/${chat.id}`, acmeCookie)).status, 404);
  assert.equal((await send("DELETE", "/api/platforms/facebook/accounts/1", acmeCookie)).status, 404);
  assert.ok(connections.find("facebook", "1"), "Riverborn's Page is untouched");
  assert.equal((await (await get("/api/messages", riverbornCookie)).json()).total, 1);
});

test("an account connected by one organization is not taken by another", async () => {
  const subscribe = mock.method(graph, "post", async () => ({ success: true }));
  const pages = [
    { id: "1", name: "RB Page", access_token: "ACME1" },
    { id: "2", name: "Acme Page", access_token: "ACME2" },
  ];
  const toAccount = (page) => ({ channel: "facebook", accountId: page.id, name: page.name, page });
  const result = await connectOwned(pages, acmeId, toAccount);
  assert.deepEqual(result, { connected: 1, taken: ["RB Page"] });
  assert.equal(connections.find("facebook", "1").orgId, riverbornId);
  assert.equal(connections.find("facebook", "1").credentials.accessToken, "SECRET");
  assert.equal(connections.find("facebook", "2").orgId, acmeId);
  assert.equal(subscribe.mock.callCount(), 1, "the taken Page is not re-subscribed");
  await assert.rejects(connectOwned([pages[0]], acmeId, toAccount), /another organization/);
  subscribe.mock.restore();
});

test("tokens are encrypted at rest", () => {
  const db = require("../src/db");
  assert.doesNotMatch(db.prepare("SELECT credentials FROM connections").get().credentials, /SECRET/);
});

test("connecting redirects with a single-use state tied to the organization", async () => {
  const response = await get("/api/platforms/x/connect", acmeCookie);
  const url = new URL(response.headers.get("location"));
  assert.equal(url.origin, "https://x.com");
  assert.equal(url.searchParams.get("redirect_uri"), "https://inbox.test/oauth/x/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");

  // Another organization's admin cannot finish it.
  const state = url.searchParams.get("state");
  const stolen = await get(`/oauth/x/callback?code=abc&state=${state}`, riverbornCookie);
  assert.match(new URL(stolen.headers.get("location"), "https://x").searchParams.get("error"), /another account/);

  const unknown = await get("/oauth/x/callback?code=abc&state=unknown", acmeCookie);
  assert.match(unknown.headers.get("location"), /error=/);
});

test("each organization has its own agent behaviour and company details", async () => {
  const acme = await (await get("/api/settings/agent", acmeCookie)).json();
  assert.match(acme.prompt, /Acme's assistant/);
  assert.equal(acme.knowledge, "");
  const riverborn = await (await get("/api/settings/agent", riverbornCookie)).json();
  assert.match(riverborn.knowledge, /Riverborn/);

  const prompt = "Be brief. ${process.exit(1)} `code`";
  const saved = await send("PUT", "/api/settings/agent", acmeCookie, { prompt, knowledge: "We sell rockets." });
  assert.equal(saved.status, 200);
  const after = await (await get("/api/settings/agent", acmeCookie)).json();
  assert.equal(after.prompt, prompt);
  assert.equal(after.knowledge, "We sell rockets.");
  assert.match((await (await get("/api/settings/agent", riverbornCookie)).json()).knowledge, /Riverborn/);
});

test("the simulator answers with the organization's agent and never contacts the platform", async () => {
  const reply = mock.method(aiAgent, "generateReply", async (conversation, channel, org) => `Hi from ${org.name}`);
  const post = mock.method(graph, "post", async () => ({}));
  const response = await send("POST", "/api/chat", acmeCookie, { userId: "tester", messageText: "Hi", platform: "facebook" });
  assert.equal((await response.json()).reply, "Hi from Acme");
  assert.equal(post.mock.callCount(), 0);
  reply.mock.restore();
  post.mock.restore();
});

test("disconnecting a Facebook Page also unsubscribes it at Meta", async () => {
  connections.save({ orgId: riverbornId, channel: "facebook", accountId: "42", name: "Old Page", credentials: { accessToken: "PAGE42" } });
  const unsubscribe = mock.method(graph, "delete", async () => ({ success: true }));
  const res = await send("DELETE", "/api/platforms/facebook/accounts/42", riverbornCookie);
  assert.equal(res.status, 200);
  assert.deepEqual(unsubscribe.mock.calls[0].arguments, ["/42/subscribed_apps", "PAGE42"]);
  assert.equal(connections.find("facebook", "42"), null);
  unsubscribe.mock.restore();
});

test("a failed unsubscribe still removes the Page and says so", async () => {
  connections.save({ orgId: riverbornId, channel: "facebook", accountId: "43", name: "Page", credentials: { accessToken: "T" } });
  const unsubscribe = mock.method(graph, "delete", async () => {
    throw new Error("network down");
  });
  const body = await (await send("DELETE", "/api/platforms/facebook/accounts/43", riverbornCookie)).json();
  assert.match(body.warning, /still sends/);
  assert.equal(connections.find("facebook", "43"), null);
  unsubscribe.mock.restore();
});

test("an organization connects its own WhatsApp number through Embedded Signup", async () => {
  const platforms = await (await get("/api/platforms", acmeCookie)).json();
  const whatsapp = platforms.channels.find((channel) => channel.id === "whatsapp");
  assert.equal(whatsapp.canConnect, true);
  assert.deepEqual(whatsapp.connectOptions.map((option) => option.id), ["existing"]);

  // The signup dialog redirects back to our own callback, and keeps an app number when asked.
  const plain = new URL((await get("/api/platforms/whatsapp/connect", acmeCookie)).headers.get("location"));
  assert.equal(plain.searchParams.get("config_id"), "cfg-1");
  assert.equal(plain.searchParams.get("redirect_uri"), "https://inbox.test/facebook-callback");
  assert.doesNotMatch(plain.searchParams.get("extras"), /whatsapp_business_app_onboarding/);
  const existing = new URL(
    (await get("/api/platforms/whatsapp/connect?option=existing", acmeCookie)).headers.get("location"),
  );
  assert.match(existing.searchParams.get("extras"), /whatsapp_business_app_onboarding/);

  const getCalls = mock.method(graph, "get", async (path, token, params) => {
    if (path === "/oauth/access_token") {
      assert.equal(params.redirect_uri, "https://inbox.test/facebook-callback");
      return { access_token: "BIZ-TOKEN" };
    }
    if (path === "/debug_token") {
      return {
        data: {
          is_valid: true,
          app_id: "1",
          expires_at: Date.UTC(2027, 1, 15) / 1000,
          granular_scopes: [{ scope: "whatsapp_business_management", target_ids: ["waba-1"] }],
        },
      };
    }
    if (path === "/waba-1/phone_numbers") {
      return {
        data: [{ id: "pn-1", display_phone_number: "+880 1711-000000", verified_name: "Acme", platform_type: "NOT_APPLICABLE" }],
      };
    }
    throw new Error(`unexpected GET ${path}`);
  });
  const postCalls = mock.method(graph, "post", async () => ({ success: true }));

  const callback = async (cookie) => {
    const start = new URL((await get("/api/platforms/whatsapp/connect", cookie)).headers.get("location"));
    const back = await get(`/facebook-callback?code=meta-code&state=${start.searchParams.get("state")}`, cookie);
    return new URL(back.headers.get("location"), "https://inbox.test").searchParams;
  };
  assert.equal((await callback(acmeCookie)).get("connected"), "whatsapp");

  const saved = connections.find("whatsapp", "pn-1");
  assert.equal(saved.orgId, acmeId);
  assert.equal(saved.credentials.accessToken, "BIZ-TOKEN");
  assert.equal(saved.credentials.wabaId, "waba-1");
  assert.match(saved.credentials.pin, /^\d{6}$/);
  assert.match(saved.warning, /Access ends 2027-02-15/);
  const posted = postCalls.mock.calls.map((call) => call.arguments[0]);
  assert.deepEqual(posted, ["/waba-1/subscribed_apps", "/pn-1/register"]);

  // Riverborn cannot take Acme's number.
  assert.match((await callback(riverbornCookie)).get("error"), /another organization/);
  assert.equal(connections.find("whatsapp", "pn-1").orgId, acmeId);

  getCalls.mock.restore();
  postCalls.mock.restore();
});

test("a WhatsApp login Meta does not confirm for this app is refused", async () => {
  const getCalls = mock.method(graph, "get", async (path) =>
    path === "/oauth/access_token" ? { access_token: "T" } : { data: { is_valid: true, app_id: "someone-else" } },
  );
  const start = new URL((await get("/api/platforms/whatsapp/connect", acmeCookie)).headers.get("location"));
  const back = await get(`/facebook-callback?code=x&state=${start.searchParams.get("state")}`, acmeCookie);
  assert.match(new URL(back.headers.get("location"), "https://x").searchParams.get("error"), /did not confirm/);
  getCalls.mock.restore();
});

test("a suspended organization's admin is locked out until reactivated", async () => {
  assert.equal((await send("PATCH", `/api/admin/orgs/${acmeId}`, superCookie, { status: "suspended" })).status, 200);
  assert.equal((await get("/api/platforms", acmeCookie)).status, 403);
  await send("PATCH", `/api/admin/orgs/${acmeId}`, superCookie, { status: "active" });
  assert.equal((await get("/api/platforms", acmeCookie)).status, 200);
});

test("resetting an admin's password signs them out", async () => {
  const before = acmeCookie;
  assert.equal(
    (await send("POST", `/api/admin/orgs/${acmeId}/admin/password`, superCookie, { password: "acme-password-new" })).status,
    200,
  );
  assert.equal((await get("/api/platforms", before)).status, 401);
  acmeCookie = await login("owner@acme.test", "acme-password-new");
});

test("anyone can sign up, which creates an organization with them as its admin", async () => {
  const response = await send("POST", "/api/auth/signup", null, {
    organization: "Fresh Bakery",
    email: "baker@fresh.test",
    password: "bakery-pass-1",
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const session = await (await get("/api/auth/session", cookie)).json();
  assert.equal(session.user.role, "org_admin");
  assert.equal(session.user.organization.name, "Fresh Bakery");

  const duplicate = await send("POST", "/api/auth/signup", null, {
    organization: "Copycat",
    email: "baker@fresh.test",
    password: "bakery-pass-1",
  });
  assert.equal(duplicate.status, 409);
  const weak = await send("POST", "/api/auth/signup", null, { organization: "Weak", email: "w@w.test", password: "short" });
  assert.equal(weak.status, 400);
});

test("deleting an organization disconnects its accounts and removes its data", async () => {
  const unsubscribe = mock.method(graph, "delete", async () => ({ success: true }));
  assert.equal((await send("DELETE", `/api/admin/orgs/${riverbornId}`, superCookie)).status, 409, "default org is kept");
  const res = await send("DELETE", `/api/admin/orgs/${acmeId}`, superCookie);
  assert.equal(res.status, 200);
  const unsubscribed = unsubscribe.mock.calls.map((call) => call.arguments);
  assert.deepEqual(unsubscribed, [
    ["/2/subscribed_apps", "ACME2"],
    ["/waba-1/subscribed_apps", "BIZ-TOKEN"],
  ]);
  assert.equal(connections.find("whatsapp", "pn-1"), null);
  assert.equal(connections.find("facebook", "2"), null);
  assert.equal(organizations.find(acmeId), null);
  assert.equal((await get("/api/platforms", acmeCookie)).status, 401, "its admin is gone");
  unsubscribe.mock.restore();
});
