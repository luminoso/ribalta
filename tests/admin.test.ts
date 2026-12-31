import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { ACTION_TYPES } from "../shared/types.ts";
import type {
  ActivityPage,
  AdminAction,
  AiTest,
  AiSettings,
  RulesJob,
  SettingsPage,
  SourceRow,
} from "../shared/types.ts";

delete process.env.OPENROUTER_API_KEY;
const { DEFAULT_SOURCES } = await import("../server/sources.ts");
const { config } = await import("../server/env.ts");
const { openDb, readSetting } = await import("../server/db.ts");
const { upcomingEvents } = await import("../server/events.ts");
const { browserLang, createApp } = await import("../server/app.ts");
const { createSession, newPassword } = await import("../server/auth.ts");
const { PROVIDERS } = await import("../server/providers.ts");
const { aiConfig } = await import("../server/scrape/ai.ts");
const { skeleton } = await import("../server/scrape/generate.ts");
const { logAdmin, adminLog } = await import("../server/audit.ts");

const card = (n: number, badge = "") =>
  `<li class="show"><a href="/e/${n}"><h3>Show ${n}</h3></a><span class="when">${(n % 28) + 1} janeiro 2099</span>${badge}</li>`;
const listing = `<html><head><style>.x{}</style></head><body><nav><a href="/">Home</a></nav><ul>${Array.from(
  { length: 30 },
  (_, i) => card(i + 1, i === 20 ? '<b class="full">Esgotado</b>' : ""),
).join("")}</ul><script>track()</script></body></html>`;

let answers: unknown[] = [];
let asked: {
  headers: Record<string, unknown>;
  body: { messages: { content: string }[] } & Record<string, unknown>;
}[] = [];
const server = createServer(async (req, res) => {
  if (req.url === "/or/models/user") {
    res.setHeader("Content-Type", "application/json");
    if (req.headers.authorization !== "Bearer good") {
      res.statusCode = 401;
      return res.end("{}");
    }
    return res.end(JSON.stringify({ data: [{ id: "a/flash", canonical_slug: "a/flash-1" }] }));
  }
  if (req.url === "/or/models") {
    res.setHeader("Content-Type", "application/json");
    const model = (id: string, supported_parameters: string[], prompt = "0.000001") => ({
      id,
      supported_parameters,
      pricing: { prompt, completion: prompt },
    });
    return res.end(
      JSON.stringify({
        data: [
          {
            ...model("~a/flash-latest", ["structured_outputs"]),
            alias_target: { slug: "a/flash" },
          },
          model("a/flash", ["structured_outputs"]),
          model("b/other", ["structured_outputs"]),
          model("a/flash:batch", ["structured_outputs"]),
          model("a/old", ["tools"]),
          model("a/router", ["structured_outputs"], "-1"),
        ],
      }),
    );
  }
  if (req.url === "/v1/models") {
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ data: [{ id: "small" }, { id: "big" }] }));
  }
  if (req.url === "/v1/chat/completions") {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    asked.push({ headers: req.headers, body: JSON.parse(body) as (typeof asked)[number]["body"] });
    res.setHeader("Content-Type", "application/json");
    return res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(answers.shift()) } }],
        usage: { cost: 0.01 },
      }),
    );
  }
  res.setHeader("Content-Type", "text/html");
  res.end(
    req.url === "/"
      ? listing
      : `<p class="about">Um concerto de jazz com músicos da cidade e convidados.</p><i class="d">12 janeiro 2099 21h30</i>`,
  );
});

let base = "";
let db = openDb(":memory:");
let app = createApp(db);
let cookie = "";
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());
beforeEach(() => {
  Object.assign(config, {
    adminPassword: "correct horse",
    trustProxy: true,
    signInPauseMs: 0,
    describe: false,
  });
  db = openDb(":memory:");
  app = createApp(db);
  cookie = `admin_session=${createSession(db, "password", "admin").value}`;
  answers = [];
  asked = [];
});

async function call<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signedIn = true,
): Promise<{ status: number; data: T }> {
  const res = await app.request(`/api/admin${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": "10.0.0.9",
      ...(signedIn ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as T };
}
const useService = (change: object = {}) =>
  call<AiSettings>("/ai", "PUT", {
    provider: "compatible",
    baseUrl: `${base}/v1`,
    model: "small",
    describe: false,
    ...change,
  });
const activity = async (query = "") => (await call<ActivityPage>(`/activity${query}`)).data;
const log = async () =>
  (await activity()).items.filter((i): i is AdminAction => i.type !== "reading");

// ---- Providers ----

test("a service with no key works, and gets no OpenRouter fields", async () => {
  const { data } = await useService();
  assert.equal(data.ready, true);
  assert.deepEqual(
    (await call<{ id: string }[]>("/ai/models?provider=compatible")).data.map((m) => m.id),
    ["big", "small"],
  );
  answers = [{ events: [] }];
  await call("/preview", "POST", {
    url: `${base}/`,
    fetchMode: "direct",
    parser: "ai",
    recipe: "{}",
    aiHint: "",
    refetch: true,
  });
  assert.equal(asked[0]!.headers.authorization, undefined);
  assert.equal(asked[0]!.body.provider, undefined);
});

test("a key stays with the address it was entered for, and each provider keeps its own", async () => {
  await useService({ apiKey: "sk-first" });
  await call("/ai", "PUT", {
    provider: "openrouter",
    baseUrl: "",
    model: "m",
    describe: false,
    apiKey: "sk-or",
  });
  assert.equal(aiConfig(db).baseUrl, "https://openrouter.ai/api/v1");
  assert.equal(aiConfig(db).apiKey, "sk-or");
  await useService();
  assert.equal(aiConfig(db).apiKey, "sk-first");
  await useService({ baseUrl: "http://elsewhere.test/v1" });
  assert.equal(aiConfig(db).apiKey, "");
  assert.equal(JSON.stringify(await log()).includes("sk-"), false, "keys are never logged");
});

// ---- Admin log ----

test("sign-ins, wrong passwords and changes are logged with who and what", async () => {
  await call("/login", "POST", { password: "guess" }, false);
  await call("/login", "POST", { password: "correct horse" }, false);
  db.exec("UPDATE sources SET enabled = 1 WHERE id = 'teatroaveirense'");
  const source = (await call<SourceRow[]>("/sources")).data[0]!;
  await call(`/sources/${source.id}/enabled`, "PUT", { enabled: false });
  await call(`/sources/${source.id}/enabled`, "PUT", { enabled: false });
  await call(`/sources/${source.id}`, "PUT", source);
  await call(`/sources/${source.id}`, "PUT", { ...source, name: "Outro", recipe: "{}" });
  await call(`/sources/${source.id}`, "DELETE");
  assert.deepEqual(
    (await log())
      .map((a) => [a.who, a.ip, a.failed ? `${a.type} failed` : a.type, a.what])
      .reverse(),
    [
      [null, "10.0.0.9", "sign-in failed", "Wrong password"],
      ["admin", "10.0.0.9", "sign-in", "Signed in with the password"],
      ["admin", "10.0.0.9", "source", `Turned off ${source.name}`],
      ["admin", "10.0.0.9", "source", `Edited ${source.name}: name to Outro, rules`],
      ["admin", "10.0.0.9", "source", `Deleted the source Outro (${source.url})`],
    ],
  );
  assert.equal((await call("/activity", "GET", undefined, false)).status, 401);
});

test("password guessing cannot push real changes out of the log", () => {
  logAdmin(db, { who: "admin", ip: "1", type: "source", failed: false, what: "Edited" });
  for (let i = 0; i < 510; i++)
    logAdmin(db, { who: null, ip: "2", type: "sign-in", failed: true, what: "Wrong password" });
  const all = adminLog(db, ACTION_TYPES, "9999", 9999);
  assert.equal(all.length, 501);
  assert.equal(all.at(-1)!.what, "Edited");
});

// ---- Rules written by the model ----

test("the shortened page keeps the odd card and drops the bulk", () => {
  const s = skeleton(listing);
  assert.match(s, /Show 1</);
  assert.match(s, /class="full"/);
  assert.match(s, /\[26 more like these\]/);
  assert.doesNotMatch(s, /track\(\)|Show 9<|\.x\{/);
  const real = readFileSync(new URL("fixtures/ta-listing.html", import.meta.url), "utf8");
  assert.ok(skeleton(real).length < real.length / 1.5);
});

const F = { sel: null, attr: null, regex: null, const: null, own: null, until: null };
const none = {
  title: null,
  subtitle: null,
  url: null,
  venue: null,
  city: null,
  category: null,
  date: null,
  image: null,
  summary: null,
  price: null,
  soldOut: null,
};
const rules = (item: string) => ({
  item,
  jsonld: null,
  endDateIsShow: null,
  key: null,
  fields: {
    ...none,
    title: { ...F, sel: "h3" },
    url: { ...F, sel: "a", attr: "href" },
    date: { ...F, sel: ".when" },
  },
  exclude: [],
});
async function write() {
  const start = await call<{ id: string }>("/rules", "POST", {
    url: `${base}/`,
    fetchMode: "direct",
    notes: "Leave out cinema",
  });
  assert.equal(start.status, 202);
  for (;;) {
    const { data } = await call<RulesJob>(`/rules/${start.data.id}`);
    if (data.state !== "working") return data;
    await new Promise((r) => setTimeout(r, 50));
  }
}

test("rules are tried on the page, and mistakes go back to the model", async () => {
  await useService();
  answers = [
    rules(".nothing"),
    rules("li.show"),
    { date: { ...F, sel: ".d" }, description: { ...F, sel: ".about" }, price: null, image: null },
  ];
  const job = await write();
  assert.ok(job.state === "done");
  assert.deepEqual(JSON.parse(job.result.recipe), {
    item: "li.show",
    fields: { title: "h3", url: { sel: "a", attr: "href" }, date: ".when" },
    exclude: [],
    detail: { date: ".d", description: ".about" },
  });
  assert.deepEqual(job.result.problems, []);
  assert.equal(job.result.tries, 3);
  assert.equal(job.result.samples[0]!.sessions[0]!.start, "2099-01-12T21:30");
  assert.match(asked[0]!.body.messages[1]!.content, /Leave out cinema/);
  assert.match(asked[1]!.body.messages.at(-1)!.content, /"\.nothing" matches nothing/);
  assert.match((await log())[0]!.what, /3 questions, \$0\.030/);
});

test("a broken selector is a mistake to fix, and three failures end it", async () => {
  await useService();
  answers = [rules("li["), rules("li["), rules(".nothing")];
  const job = await write();
  assert.ok(job.state === "failed");
  assert.match(job.error, /found no events in 3 tries/);
  assert.equal(asked.length, 3);
});

test("rules cannot be written without a model", async () => {
  const res = await call<{ error: string }>("/rules", "POST", {
    url: `${base}/`,
    fetchMode: "direct",
    notes: "",
  });
  assert.equal(res.status, 409);
});

test("rules that work are kept when the model fails later", async () => {
  await useService();
  answers = [rules("li.show"), { nonsense: true }];
  const job = await write();
  assert.ok(job.state === "done");
  assert.equal((JSON.parse(job.result.recipe) as { item: string }).item, "li.show");
  assert.match(job.result.problems.join(" "), /did not match/);
});

test("the browser's list of languages is followed in order", () => {
  assert.equal(browserLang("pt-PT,pt;q=0.9,en;q=0.8"), "pt");
  assert.equal(browserLang("fr-FR,pt;q=0.8,en;q=0.5"), "pt");
  assert.equal(browserLang("en-GB,pt;q=0.8"), "en");
  assert.equal(browserLang("fr"), "en");
  assert.equal(browserLang(undefined), "en");
});

test("backups can be downloaded and imported, by the admin only", async () => {
  config.backupDir = mkdtempSync(join(tmpdir(), "le-"));
  const { data } = await call<SettingsPage>("/backups", "POST");
  const name = data.backups[0]!.name;
  const get = (path: string, headers = {}) =>
    app.request(`/api/admin/backups/${path}`, {
      headers: { "X-Forwarded-For": "10.0.0.9", ...headers },
    });
  assert.equal((await get(name)).status, 401);
  assert.equal((await get("..%2F..%2Fetc%2Fpasswd", { Cookie: cookie })).status, 404);
  const file = await (await get(name, { Cookie: cookie })).arrayBuffer();

  // Another server, with its own secret.
  db = openDb(":memory:");
  app = createApp(db);
  const upload = (Cookie: string) =>
    app.request("/api/admin/backups/import", {
      method: "POST",
      body: file,
      headers: {
        Cookie,
        "X-Forwarded-For": "10.0.0.9",
        "Content-Type": "application/octet-stream",
      },
    });
  assert.equal((await upload("")).status, 401);
  db.exec("DELETE FROM sources");
  cookie = `admin_session=${createSession(db, "password", "admin").value}`;
  assert.equal((await upload(cookie)).status, 200);
  assert.equal(
    (await call<SourceRow[]>("/sources")).data.length,
    DEFAULT_SOURCES.length,
    "still signed in, and the sources are back",
  );
  assert.match((await log())[0]!.what, /Imported the backup/);

  // The other server used ADMIN_PASSWORD, this one a generated password, which must still work.
  config.adminPassword = "";
  const own = newPassword(db);
  cookie = `admin_session=${createSession(db, "password", "admin").value}`;
  assert.equal((await upload(cookie)).status, 200);
  assert.equal((await call("/login", "POST", { password: own }, false)).status, 200);

  // This one has no generated password, and must not get the other server's.
  const other = await (
    await get((await call<SettingsPage>("/backups", "POST")).data.backups[0]!.name, {
      Cookie: cookie,
    })
  ).arrayBuffer();
  config.adminPassword = "correct horse";
  db = openDb(":memory:");
  app = createApp(db);
  cookie = `admin_session=${createSession(db, "password", "admin").value}`;
  const res = await app.request("/api/admin/backups/import", {
    method: "POST",
    body: other,
    headers: {
      Cookie: cookie,
      "X-Forwarded-For": "10.0.0.9",
      "Content-Type": "application/octet-stream",
    },
  });
  assert.equal(res.status, 200);
  assert.equal(readSetting(db, "admin_password"), null);
});

test("OpenRouter's list has its aliases, and with a key only what that key may use", async () => {
  const fixed = PROVIDERS.openrouter.baseUrl;
  PROVIDERS.openrouter.baseUrl = `${base}/or`;
  const list = async (apiKey?: string) => {
    const draft = { provider: "openrouter", baseUrl: "", model: "", describe: false };
    if (apiKey) await call("/ai", "PUT", { ...draft, apiKey });
    return call<{ id: string }[] & { error?: string }>("/ai/models?provider=openrouter");
  };
  const ids = (r: { data: { id: string }[] }) => r.data.map((m) => m.id).sort();
  assert.deepEqual(ids(await list()), ["a/flash", "b/other", "~a/flash-latest"]);
  assert.deepEqual(ids(await list("good")), ["a/flash", "~a/flash-latest"]);
  assert.match((await list("bad")).data.error!, /does not accept this key/);
  PROVIDERS.openrouter.baseUrl = fixed;
});

test("a model can be tested before anything is saved", async () => {
  const draft = { provider: "compatible", baseUrl: `${base}/v1`, model: "small", apiKey: "sk-new" };
  answers = [
    { title: "Noite de Fado", date: "2027-01-08" },
    { title: "Fado", date: "2027-08-01" },
    { x: 1 },
  ];
  const right = await call<AiTest>("/ai/test", "POST", draft);
  assert.deepEqual([right.status, right.data.correct, right.data.model], [200, true, "small"]);
  assert.equal(asked[0]!.headers.authorization, "Bearer sk-new");
  assert.equal(aiConfig(db).provider, "openrouter", "nothing was saved");
  assert.equal((await call<AiTest>("/ai/test", "POST", draft)).data.correct, false);
  assert.equal((await call("/ai/test", "POST", draft)).status, 422);
  assert.deepEqual((await log()).map((a) => a.failed).reverse(), [false, true, true]);
  assert.equal(JSON.stringify(await log()).includes("sk-new"), false);
});

test("activity is one list by time, with types and older pages", async () => {
  for (let i = 0; i < 60; i++) {
    const at = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
    if (i % 2) {
      db.prepare(
        "INSERT INTO runs (trigger, started_at, status, started_by) VALUES ('manual', ?, 'ok', 'ana')",
      ).run(at);
    } else {
      db.prepare(
        "INSERT INTO admin_log (at, who, ip, type, what) VALUES (?, 'ana', '1', 'backup', 'x')",
      ).run(at);
    }
  }
  const first = await activity();
  assert.equal(first.items.length, 50);
  assert.deepEqual(
    first.items.slice(0, 2).map((i) => i.type),
    ["reading", "backup"],
  );
  const second = await activity(`?before=${first.next}`);
  assert.equal(second.items.length, 10);
  assert.equal(second.next, null);
  assert.equal(new Set([...first.items, ...second.items].map((i) => i.at)).size, 60);
  const readings = await activity("?type=reading");
  assert.equal(readings.items.length, 30);
  assert.ok(readings.items.every((i) => i.type === "reading" && i.run.startedBy === "ana"));
});

test("a new installation reads nothing until a venue is picked", async () => {
  const { data } = await call<SourceRow[]>("/sources");
  assert.ok(data.length > 0 && data.every((s) => !s.enabled));
  const res = await call<{ error: string }>("/runs", "POST", {});
  assert.deepEqual([res.status, res.data.error], [409, "No source is switched on"]);
});

test("the switch and the editor do not undo each other", async () => {
  const id = DEFAULT_SOURCES[0]!.id;
  const { data: old } = await call<SourceRow>(`/sources/${id}`);
  assert.equal((await call(`/sources/${id}/enabled`, "PUT", { enabled: true })).status, 200);
  // The editor was opened before the switch was used, and still says it is off.
  await call(`/sources/${id}`, "PUT", { ...old, name: "Renamed" });
  await call(`/sources/${id}/enabled`, "PUT", { enabled: true });
  const { data } = await call<SourceRow>(`/sources/${id}`);
  assert.deepEqual([data.enabled, data.name], [true, "Renamed"]);
  assert.deepEqual(
    (await log()).map((l) => l.what),
    [`Edited ${old.name}: name to Renamed`, `Turned on ${old.name}`],
  );
});

const subscribe = (n: number, from: string, categories: string[] = []) =>
  app.request("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": from },
    body: JSON.stringify({
      subscription: {
        endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
        keys: { p256dh: "x", auth: "y" },
      },
      filters: { categories, cities: [], venues: [], lang: "en" },
    }),
  });

test("subscribing cannot fill the disk", async () => {
  for (let n = 0; n < 30; n++) assert.equal((await subscribe(n, "10.0.0.1")).status, 200);
  assert.equal((await subscribe(30, "10.0.0.1")).status, 429);
  assert.equal((await subscribe(29, "10.0.0.1", ["music"])).status, 200, "filters can change");
  assert.equal((await subscribe(30, "10.0.0.2")).status, 200, "others still can");
  const long = Array.from({ length: 50 }, () => "x".repeat(120));
  assert.equal((await subscribe(31, "10.0.0.3", long)).status, 400);
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 100 UNION ALL SELECT i + 1 FROM n WHERE i < 2100)
    INSERT INTO push_subscriptions SELECT 'https://x.test/' || i, '', '', '{}', '' FROM n`);
  assert.equal((await subscribe(32, "10.0.0.4")).status, 429);
});

test("counting visits cannot fill the disk", async () => {
  const visit = (from: string, browser: string) =>
    app.request("/api/visit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": from,
        "User-Agent": browser,
      },
    });
  const counted = () => ({
    ...db.prepare("SELECT count(*) AS visitors, sum(views) AS views FROM visits").get(),
  });
  for (let n = 0; n < 250; n++) assert.equal((await visit("10.0.0.1", `B${n}`)).status, 204);
  assert.deepEqual(counted(), { visitors: 200, views: 200 });
  const list = upcomingEvents(db);
  await visit("10.0.0.1", "B1");
  await visit("10.0.0.2", "B1");
  assert.equal(upcomingEvents(db), list, "and the list of events is not made again for them");
  assert.deepEqual(
    counted(),
    { visitors: 201, views: 202 },
    "known readers and others still count",
  );
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 9799)
    INSERT INTO visits SELECT (SELECT day FROM visits LIMIT 1), 'v' || i, 1 FROM n`);
  await visit("10.0.0.3", "B1");
  assert.equal(counted().visitors, 10_000);
});

test("a refused request says so, and is not a failure of the server", async () => {
  const post = (headers: Record<string, string>, body = "") =>
    app.request("/api/visit", { method: "POST", headers, body });
  assert.equal(
    (await post({ Origin: "https://evil.test", "Content-Type": "text/plain" })).status,
    403,
  );
  assert.equal(
    (await post({ "Content-Type": "application/json", "Content-Length": "200000" }, "x")).status,
    413,
  );
});
