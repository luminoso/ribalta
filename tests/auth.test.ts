import assert from "node:assert/strict";
import { generateKeyPairSync, sign as signRsa } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

const { config } = await import("../server/env.ts");
const { openDb } = await import("../server/db.ts");
const { createApp } = await import("../server/app.ts");
const { createSession, methods, network, newPassword, readSession, tryPassword } =
  await import("../server/auth.ts");

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
/** What the pretend provider says about whoever signs in. */
let user: Record<string, unknown> = {};
let nonce = "";
let issuer = "";
const provider = createServer((req, res) => {
  const json = (body: unknown) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  };
  if (req.url === "/.well-known/openid-configuration") {
    return json({
      issuer,
      authorization_endpoint: `${issuer}/auth`,
      token_endpoint: `${issuer}/token`,
      userinfo_endpoint: `${issuer}/userinfo`,
      jwks_uri: `${issuer}/jwks`,
      response_types_supported: ["code"],
      id_token_signing_alg_values_supported: ["RS256"],
    });
  }
  if (req.url === "/jwks") {
    return json({
      keys: [{ ...publicKey.export({ format: "jwk" }), alg: "RS256", use: "sig", kid: "1" }],
    });
  }
  if (req.url === "/userinfo") return json({ sub: "42", ...user });
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: issuer, sub: "42", aud: "events", iat: now, exp: now + 60, nonce };
  const head = `${b64({ alg: "RS256", kid: "1" })}.${b64(claims)}`;
  const mac = signRsa("sha256", Buffer.from(head), privateKey).toString("base64url");
  json({ access_token: "t", token_type: "bearer", expires_in: 60, id_token: `${head}.${mac}` });
});

let db = openDb(":memory:");
let app = createApp(db);
before(async () => {
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
  issuer = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
});
after(() => provider.close());
beforeEach(() => {
  db = openDb(":memory:");
  app = createApp(db);
  Object.assign(config, {
    signInPauseMs: 0,
    // A test request has no connection to take an address from.
    trustProxy: true,
    adminPassword: "correct horse",
    passwordLogin: true,
    publicUrl: "https://events.test",
    oidc: {
      issuer,
      clientId: "events",
      clientSecret: "secret",
      users: ["ana", "ana@ex.pt"],
      groups: ["admins"],
      name: "Authelia",
    },
  });
});

/** Goes to the provider and back. Returns where the browser ends up and its session. */
async function signInWithProvider(change: { state?: string; nonce?: string } = {}) {
  const start = await app.request("/api/admin/oidc/start");
  const to = new URL(start.headers.get("location")!);
  assert.equal(to.searchParams.get("redirect_uri"), "https://events.test/api/admin/oidc/callback");
  assert.equal(to.searchParams.get("code_challenge_method"), "S256");
  nonce = change.nonce ?? to.searchParams.get("nonce")!;
  const state = change.state ?? to.searchParams.get("state");
  const back = await app.request(`/api/admin/oidc/callback?code=c&state=${state}`, {
    headers: {
      Cookie: start.headers.getSetCookie()[0]!.split(";")[0]!,
      "X-Forwarded-For": "10.0.0.9",
    },
  });
  const session = back.headers
    .getSetCookie()
    .find((c) => c.startsWith("admin_session="))
    ?.split(";")[0];
  return { to: back.headers.get("location"), session };
}

test("five wrong passwords lock an address, even for the right one", async () => {
  for (let i = 1; i <= 4; i++) {
    assert.deepEqual(await tryPassword(db, "10.0.0.1", "guess"), {
      ok: false,
      tried: true,
      retryAfter: null,
    });
  }
  const fifth = await tryPassword(db, "10.0.0.1", "guess");
  assert.ok(!fifth.ok && fifth.retryAfter! > 890);
  assert.equal((await tryPassword(db, "10.0.0.1", "correct horse")).ok, false);
  assert.equal((await tryPassword(db, "10.0.0.2", "correct horse")).ok, true);
});

test("guesses sent at the same moment are counted one by one", async () => {
  const all = await Promise.all(
    Array.from({ length: 30 }, () => tryPassword(db, "10.0.0.3", "guess")),
  );
  assert.equal(all.filter((a) => !a.ok && a.retryAfter === null).length, 4);
});

test("an IPv6 network counts as one address", () => {
  assert.equal(network("2001:db8:1:2::1"), network("2001:db8:1:2:ffff:1:2:3"));
  assert.notEqual(network("2001:db8:1:2::1"), network("2001:db8:1:3::1"));
  assert.equal(network("::ffff:10.0.0.1"), "10.0.0.1");
});

test("a session cannot be edited, and ends when its way in is closed", () => {
  const { value } = createSession(db, "password", "admin");
  assert.equal(readSession(db, value), "admin");
  const [payload, mac] = value.split(".");
  const longer = {
    ...(JSON.parse(Buffer.from(payload!, "base64url").toString()) as object),
    until: 9e15,
  };
  for (const bad of [`${b64(longer)}.${mac}`, payload, `${payload}.`, "a.b", "", undefined]) {
    assert.equal(readSession(db, bad), null);
  }
  config.passwordLogin = false;
  assert.equal(readSession(db, value), null);
});

test("with the password off, the right one is refused", async () => {
  config.passwordLogin = false;
  const res = await app.request("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "correct horse" }),
  });
  assert.equal(res.status, 403);
});

test("provider: a listed user, group or verified address gets in", async () => {
  for (const who of [
    { preferred_username: "Ana" },
    { preferred_username: "rui", groups: ["admins"] },
    { email: "ana@ex.pt", email_verified: true },
  ]) {
    user = who;
    const { to, session } = await signInWithProvider();
    assert.equal(to, "/admin");
    const stats = await app.request("/api/admin/stats", { headers: { Cookie: session! } });
    assert.equal(stats.status, 200);
  }
});

test("provider: everyone else is refused", async () => {
  for (const who of [
    {},
    { preferred_username: "rui", groups: ["family"] },
    { preferred_username: "rui", email: "ana@ex.pt" },
    { preferred_username: "rui", email: "ana@ex.pt", email_verified: false },
    // A username that looks like a listed address proves nothing.
    { preferred_username: "ana@ex.pt", email: "rui@ex.pt", email_verified: true },
  ]) {
    user = who;
    assert.deepEqual(await signInWithProvider(), {
      to: "/admin?signin=refused",
      session: undefined,
    });
  }
});

test("provider: a sign-in this browser did not start is refused", async () => {
  user = { preferred_username: "ana" };
  assert.equal((await signInWithProvider({ state: "other" })).to, "/admin?signin=expired");
  assert.equal((await signInWithProvider({ nonce: "other" })).to, "/admin?signin=failed");
  const cold = await app.request("/api/admin/oidc/callback?code=c&state=s");
  assert.equal(cold.headers.get("location"), "/admin?signin=expired");
});

test("provider: changing who may sign in ends the sessions", async () => {
  user = { preferred_username: "ana" };
  const { session } = await signInWithProvider();
  const status = async () =>
    (await app.request("/api/admin/stats", { headers: { Cookie: session! } })).status;
  assert.equal(await status(), 200);
  config.oidc!.users = ["rui"];
  assert.equal(await status(), 401);
});

test("a generated password works, is stored only as a hash, and can be replaced", async () => {
  config.adminPassword = "";
  assert.equal(methods(db).password, false);
  assert.equal((await tryPassword(db, "10.0.1.1", "")).ok, false);
  const first = newPassword(db);
  assert.match(first, /^([a-z2-9]{5}-){3}[a-z2-9]{5}$/);
  assert.equal(JSON.stringify(db.prepare("SELECT * FROM settings").all()).includes(first), false);
  assert.equal((await tryPassword(db, "10.0.1.1", first)).ok, true);
  const { value } = createSession(db, "password", "admin");
  assert.equal(readSession(db, value), "admin");

  const second = newPassword(db);
  assert.equal(readSession(db, value), null, "the old password's sessions end");
  assert.equal((await tryPassword(db, "10.0.1.1", first)).ok, false);
  assert.equal((await tryPassword(db, "10.0.1.1", second)).ok, true);
  config.adminPassword = "from the environment";
  assert.equal((await tryPassword(db, "10.0.1.1", second)).ok, false);
  assert.equal((await tryPassword(db, "10.0.1.1", "from the environment")).ok, true);
});
