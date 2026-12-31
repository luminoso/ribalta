import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { ChangeLog } from "../shared/types.ts";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { createGzip } from "node:zlib";
import type { DatabaseSync } from "node:sqlite";

process.env.OPENROUTER_API_KEY = "test-key";
process.env.SCRAPE_PAUSE_MS = "0";
process.env.DESCRIBE_EVENTS = "false";
const { openDb, setSetting } = await import("../server/db.ts");
const { PROVIDERS } = await import("../server/providers.ts");
const { upcomingEvents } = await import("../server/events.ts");
const { startRun } = await import("../server/scrape/run.ts");
const { addDays } = await import("../server/scrape/dates.ts");
const { fetchPage, isPrivate } = await import("../server/scrape/fetch.ts");
const { digest } = await import("../server/push.ts");
const { atomFeed, publicStatus } = await import("../server/public.ts");
const { lisbonNow } = await import("../server/env.ts");

const TODAY = lisbonNow().slice(0, 10);
const day = (n: number) => addDays(TODAY, n);

let shows: { id: number; title: string; date: string; soldOut?: boolean; img?: string }[] = [];
let details: Record<string, string> = {};
let posterStatus = 200;
let posterCalls = 0;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
let status = 200;
let failing = "";
const byparrPage = `<li><a href="/e/9">Router</a><time>${day(3)}</time></li>`;
let latin: { type: string; head: string } | null = null;
let aiCalls = 0;
let aiAnswer: unknown;
let aiAsked = "";
/** Reached through another loopback address, it stands for something else in the house. */
let atHome = "";
let homeCalls = 0;
const home = createServer((_, res) => {
  homeCalls++;
  res.end(PNG);
});
const server = createServer((req, res) => {
  if (req.url === failing) {
    res.statusCode = 404;
    res.end();
    return;
  }
  if (req.url === "/v1") {
    // Byparr, after a redirect to somewhere else in the house.
    res.end(JSON.stringify({ solution: { url: atHome, response: `<body>${byparrPage}</body>` } }));
    return;
  }
  if (req.url === "/away") {
    res.statusCode = 302;
    res.setHeader("Location", atHome);
    res.end();
    return;
  }
  if (req.url === "/ai/chat/completions") {
    aiCalls++;
    let question = "";
    req.on("data", (part) => (question += String(part)));
    req.on("end", () => (aiAsked = question));
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(aiAnswer) } }],
        usage: { cost: 0.002 },
      }),
    );
    return;
  }
  if (req.url!.startsWith("/img/")) {
    posterCalls++;
    res.statusCode = posterStatus;
    res.end(req.url === "/img/fake.png" ? "<svg onload=alert(1)>" : PNG);
    return;
  }
  const detail = details[req.url!];
  if (detail) {
    res.end(detail);
    return;
  }
  res.statusCode = status;
  const page = `${latin?.head ?? ""}<body>${shows
    .map(
      (s) =>
        `<li><a href="/e/${s.id}">${s.title}</a><time>${s.date}</time>${s.soldOut ? "<b>Esgotado</b>" : ""}${s.img ? `<img src="${s.img}">` : ""}</li>`,
    )
    .join("")}</body>`;
  if (latin) res.setHeader("Content-Type", latin.type);
  res.end(latin ? Buffer.from(page, "latin1") : page);
});

let db: DatabaseSync;
const useTestModel = () => {
  PROVIDERS.openrouter.baseUrl = `${base}/ai`;
  setSetting(
    db,
    "ai",
    JSON.stringify({ provider: "openrouter", providers: { openrouter: { model: "test/model" } } }),
  );
};
let base = "";
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
before(async () => {
  await new Promise<void>((r) => home.listen(0, "127.0.0.2", r));
  atHome = `http://127.0.0.2:${(home.address() as AddressInfo).port}/camera.png`;
});
after(() => {
  server.close();
  home.close();
});

beforeEach(() => {
  status = 200;
  latin = null;
  failing = "";
  aiCalls = 0;
  details = {};
  posterStatus = 200;
  posterCalls = 0;
  shows = [
    { id: 1, title: "Alfa", date: day(5) },
    { id: 2, title: "Beta", date: day(9) },
  ];
  db = openDb(":memory:");
  db.exec("DELETE FROM sources");
  const recipe = JSON.stringify({
    item: "li",
    fields: {
      title: "a",
      url: { sel: "a", attr: "href" },
      date: "time",
      soldOut: "b",
      image: { sel: "img", attr: "src" },
    },
  });
  db.prepare("INSERT INTO sources (id, name, url, recipe) VALUES ('s', 'Sala', ?, ?)").run(
    base,
    recipe,
  );
});

const run = async () => {
  await startRun(db, "cli")!.done;
  const r = db.prepare("SELECT * FROM run_sources ORDER BY run_id DESC LIMIT 1").get()!;
  return {
    ok: r.ok === 1,
    error: r.error as string | null,
    changes: JSON.parse(r.changes as string) as ChangeLog,
    warnings: JSON.parse(r.warnings as string) as string[],
  };
};
const rulesIn = (recipe: string) =>
  JSON.parse(recipe) as { fields: { date?: string }; detail?: object };
const titles = () => upcomingEvents(db).map((e) => e.title);

test("the first run is a baseline: events are listed but not announced", async () => {
  await run();
  assert.deepEqual(titles(), ["Alfa", "Beta"]);
  assert.ok(upcomingEvents(db).every((e) => e.newSince === null));
});

test("later runs announce new events and report sold-out changes", async () => {
  await run();
  shows.push({ id: 3, title: "Gama", date: day(2) });
  shows[0]!.soldOut = true;
  const { changes } = await run();
  assert.deepEqual(changes.new, ["Gama"]);
  assert.deepEqual(changes.soldOut, ["Alfa"]);
  assert.equal(upcomingEvents(db).find((e) => e.title === "Gama")!.newSince, TODAY);
});

test("an empty or failing page never retires events", async () => {
  await run();
  const kept = shows;
  shows = [];
  for (let i = 0; i < 5; i++) assert.equal((await run()).ok, false);
  status = 404;
  shows = kept;
  assert.match((await run()).error!, /HTTP 404/);
  assert.deepEqual(titles(), ["Alfa", "Beta"]);
});

test("an event missing four runs in a row is withdrawn, and announced if it returns", async () => {
  await run();
  const beta = shows.pop()!;
  for (let i = 0; i < 3; i++) await run();
  assert.deepEqual(titles(), ["Alfa", "Beta"]);
  assert.deepEqual((await run()).changes.gone, ["Beta"]);
  assert.deepEqual(titles(), ["Alfa"]);
  shows.push(beta);
  assert.deepEqual((await run()).changes.returned, ["Beta"]);
  assert.equal(upcomingEvents(db).find((e) => e.title === "Beta")!.newSince, TODAY);
});

test("a moved date is reported and saved", async () => {
  await run();
  shows[1]!.date = day(20);
  assert.deepEqual((await run()).changes.moved, ["Beta"]);
  assert.equal(upcomingEvents(db)[1]!.sessions[0]!.start, day(20));
});

const starts = () => upcomingEvents(db)[0]!.sessions.map((s) => s.start);

test("another hour on the same day is saved at the next reading", async () => {
  for (const detail of [undefined, { description: "p" }, { date: "i" }]) {
    db.exec("DELETE FROM events");
    db.prepare("UPDATE sources SET recipe = json_set(recipe, '$.detail', json(?))").run(
      JSON.stringify(detail ?? {}),
    );
    if (!detail) db.exec("UPDATE sources SET recipe = json_remove(recipe, '$.detail')");
    for (const at of [day(5), `${day(5)}T21:00`, `${day(5)}T18:00`]) {
      shows = [{ id: 1, title: "Alfa", date: at }];
      details = { "/e/1": `<p>Words.</p><i>${at}</i>` };
      assert.deepEqual((await run()).changes.moved, []);
      assert.deepEqual(starts(), [at], JSON.stringify(detail));
      assert.equal(upcomingEvents(db)[0]!.sessions[0]!.newSince, undefined);
    }
  }
});

test("an event's page is read once while its dates stay the same", async () => {
  db.exec("UPDATE sources SET recipe = json_set(recipe, '$.detail', json('{\"date\":\"i\"}'))");
  shows = [{ id: 1, title: "Alfa", date: `${day(5)}T21:00` }];
  details = { "/e/1": `<i>${day(5)}T21:00</i><i>${day(6)}T21:00</i>` };
  await run();
  details = { "/e/1": `<i>${day(7)}T21:00</i>` };
  await run();
  assert.deepEqual(starts(), [`${day(5)}T21:00`, `${day(6)}T21:00`]);
  // Another hour on the listing, while the page with the whole list cannot be read.
  shows[0]!.date = `${day(5)}T18:00`;
  failing = "/e/1";
  await run();
  assert.equal(starts().length, 2);
  failing = "";
  await run();
  assert.deepEqual(starts(), [`${day(7)}T21:00`]);
});

test("a stored date that no calendar has does not take the page away", async () => {
  await run();
  db.prepare("UPDATE events SET announced_at = ?").run(TODAY);
  db.exec(`UPDATE events SET last_date = '2099-00-00', sessions = '[{"start":"2099-00-00"}]'
             WHERE title = 'Alfa'`);
  assert.deepEqual(titles(), ["Beta"]);
  assert.match(atomFeed(db, "https://x.pt", "en"), /Beta/);
  shows[0]!.date = day(6);
  await run();
  assert.deepEqual(titles(), ["Alfa", "Beta"]);
});

test("an answer without end is given up at the limit, and is not asked for again", async (t) => {
  let sent = 0;
  let asked = 0;
  const endless = createServer((req, res) => {
    asked++;
    const zip = req.url === "/zip" ? createGzip() : null;
    if (zip) zip.pipe(res.setHeader("Content-Encoding", "gzip"));
    const more = () => {
      if (res.destroyed || sent > 300_000_000) return res.destroy();
      sent += 1_000_000;
      (zip ?? res).write(Buffer.alloc(1_000_000, "a"), () => setImmediate(more));
    };
    more();
  });
  t.after(() => {
    endless.closeAllConnections();
    endless.close();
  });
  await new Promise<void>((r) => endless.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(endless.address() as AddressInfo).port}`;
  await assert.rejects(fetchPage(`${url}/plain`, "direct"), /The page is too large/);
  // The rest was on its way already.
  assert.ok(sent < 100_000_000, `${sent} bytes were sent`);
  sent = 0;
  await assert.rejects(fetchPage(`${url}/zip`, "direct"), /The page is too large/);
  assert.equal(asked, 2);
});

test("a feed is told from a page, whatever comments it starts with", async () => {
  useTestModel();
  aiAnswer = { events: [] };
  db.exec("UPDATE sources SET parser = 'ai'");
  latin = { type: "text/html", head: "<!---->".repeat(60) };
  const started = performance.now();
  await run();
  assert.ok(performance.now() - started < 3000);
});

test("Byparr failing does not hide that the page had no events", async () => {
  const { config } = await import("../server/env.ts");
  shows = [];
  config.byparrUrl = "http://127.0.0.1:1";
  const { error } = await run();
  config.byparrUrl = "";
  assert.match(error!, /no events were found/);
  assert.match(
    db.prepare("SELECT warnings FROM run_sources").get()!.warnings as string,
    /Byparr did not help/,
  );
});

test("only one run at a time", async () => {
  const first = startRun(db, "cli")!;
  assert.equal(startRun(db, "cli"), null);
  await first.done;
});

test("AI parser: cites real links, and is not called again for an unchanged page", async () => {
  useTestModel();
  db.exec("UPDATE sources SET parser = 'ai'");
  const event = (title: string, link: number | null, start: string | null) => ({
    title,
    subtitle: null,
    venue: null,
    city: "Aveiro",
    category: "music",
    dates: start ? [{ start, end: null }] : [],
    price: "5 €",
    sold_out: null,
    summary: "Um concerto.",
    link,
    image: null,
  });
  aiAnswer = {
    events: [
      event("Alfa", 1, `${day(5)}T21:00`),
      event("Beta", 99, day(9)),
      event("Sem data", 2, null),
    ],
  };
  assert.equal((await run()).ok, true);
  const [alfa, beta, ...rest] = upcomingEvents(db);
  assert.equal(rest.length, 0, "an event with no date is skipped");
  assert.equal(alfa!.url, `${base}/e/1`);
  assert.equal(beta!.url, `${base}/`.replace(/\/$/, ""), "an invented link falls back to the page");
  assert.equal(alfa!.venue, "Sala");
  await run();
  assert.equal(aiCalls, 1);
  shows.push({ id: 3, title: "Gama", date: day(2) });
  await run();
  assert.equal(aiCalls, 2);

  aiAnswer = { nonsense: true };
  shows.pop();
  assert.match((await run()).error!, /did not match/);
  assert.deepEqual(titles(), ["Alfa", "Beta"]);
});

const useDetail = () =>
  db.exec(`UPDATE sources SET recipe = json_set(recipe, '$.detail', json('{"date":"p"}'))`);
const inPortuguese = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-PT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

test("a finished event that is still listed is never announced", async () => {
  useDetail();
  await run();
  shows.push({ id: 7, title: "Ciclo", date: `até ${inPortuguese(day(30))}` });
  details["/e/7"] = `<p>${day(-9)}T21:00</p><p>${day(-2)}T21:00</p>`;
  for (let i = 0; i < 2; i++) {
    const { changes } = await run();
    assert.deepEqual([changes.new, changes.returned], [[], []]);
  }
  // The same when it was tracked while it was still to come.
  details["/e/7"] = `<p>${day(3)}T21:00</p><p>${day(4)}T21:00</p>`;
  assert.deepEqual((await run()).changes.new, ["Ciclo"]);
  details["/e/7"] = `<p>${day(-9)}T21:00</p><p>${day(-2)}T21:00</p>`;
  db.exec("UPDATE events SET detail_at = NULL, announced_at = NULL");
  await run();
  assert.deepEqual((await run()).changes.returned, []);
  assert.equal(titles().includes("Ciclo"), false);
});

test("an open run is not a date change every day", async () => {
  shows.push({ id: 8, title: "Exposição", date: `até ${inPortuguese(day(30))}` });
  await run();
  db.prepare("UPDATE events SET sessions = ? WHERE title = 'Exposição'").run(
    JSON.stringify([{ start: day(-1), end: day(30) }]),
  );
  assert.deepEqual((await run()).changes.moved, []);
});

test("a listing with no dates still updates a known event", async () => {
  useDetail();
  shows = [{ id: 9, title: "Sem data", date: "brevemente" }];
  details["/e/9"] = `<p>${day(6)}T21:00</p>`;
  await run();
  shows[0]!.soldOut = true;
  assert.deepEqual((await run()).changes.soldOut, ["Sem data"]);
  assert.equal(upcomingEvents(db)[0]!.sessions[0]!.start, `${day(6)}T21:00`);
});

test("an event is only gone when no source lists it", async () => {
  db.exec(
    "INSERT INTO sources (id, name, url, recipe, position) SELECT 't', 'Outra', url || '/', recipe, 1 FROM sources",
  );
  await run();
  // Source t stops listing Beta: point it at a page with only Alfa.
  details["/only-alfa"] = `<li><a href="/e/1">Alfa</a><time>${day(5)}</time></li>`;
  db.exec("UPDATE sources SET url = rtrim(url, '/') || '/only-alfa' WHERE id = 't'");
  for (let i = 0; i < 5; i++) assert.deepEqual((await run()).changes.gone, []);
  assert.deepEqual(titles(), ["Alfa", "Beta"]);
});

test("AI parser: events that share a link keep their identity, and an empty answer is retried", async () => {
  useTestModel();
  db.exec("UPDATE sources SET parser = 'ai'");
  const event = (title: string) => ({
    title,
    subtitle: null,
    venue: null,
    city: null,
    category: "music",
    dates: [{ start: day(5), end: null }],
    price: null,
    sold_out: null,
    summary: null,
    link: 1,
    image: null,
  });
  aiAnswer = { events: [] };
  assert.equal((await run()).ok, false);
  aiAnswer = { events: [event("Um"), event("Dois")] };
  assert.equal((await run()).ok, true);
  assert.equal(aiCalls, 2);
  shows.pop();
  aiAnswer = { events: [event("Dois")] };
  const { changes } = await run();
  assert.deepEqual([changes.new, changes.moved], [[], []]);
  assert.deepEqual(titles().sort(), ["Dois", "Um"]);
});

test("posters are copied once, checked, and retried when the site refuses", async () => {
  shows[0]!.img = "/img/1.png";
  shows[1]!.img = "/img/fake.png";
  posterStatus = 429;
  await run();
  assert.equal(posterCalls, 1, "stops at the first refusal");
  assert.equal(upcomingEvents(db)[0]!.image, null);
  posterStatus = 200;
  await run();
  assert.match(upcomingEvents(db)[0]!.image!, /^\/posters\/\d+\.png\?v=\d+$/);
  assert.equal(upcomingEvents(db)[1]!.image, null, "a file that is not an image is refused");
  const before = posterCalls;
  await run();
  assert.equal(posterCalls, before + 1, "only the missing one is asked for again");
});

const { createApp } = await import("../server/app.ts");
const { createSession } = await import("../server/auth.ts");
const { config } = await import("../server/env.ts");

/** Saves source s the way the admin page does. */
async function save(change: { parser?: string; recipe?: string; name?: string }) {
  config.adminPassword = "secret";
  config.trustProxy = true;
  const s = db.prepare("SELECT * FROM sources WHERE id = 's'").get()!;
  const res = await createApp(db).request("/api/admin/sources/s", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": "10.0.0.9",
      Cookie: `admin_session=${createSession(db, "password", "admin").value}`,
    },
    body: JSON.stringify({
      name: s.name,
      url: s.url,
      enabled: true,
      fetchMode: s.fetch_mode,
      parser: s.parser,
      recipe: s.recipe,
      aiHint: "",
      ...change,
    }),
  });
  assert.equal(res.status, 200);
}

test("switching parser replaces the events once, without announcing them", async () => {
  useTestModel();
  const event = (title: string, link: number, start: string) => ({
    title,
    subtitle: null,
    venue: null,
    city: null,
    category: "music",
    dates: [{ start, end: null }],
    price: null,
    sold_out: null,
    summary: null,
    link,
    image: null,
  });
  const alfa = event("Alfa", 1, day(5));
  const beta = event("Beta", 2, day(9));
  aiAnswer = { events: [alfa, beta] };
  await run();
  await save({ parser: "ai" });

  // A failed first try must not lose the old events or use up the quiet reading.
  status = 404;
  assert.equal((await run()).ok, false);
  assert.deepEqual(titles(), ["Alfa", "Beta"]);
  status = 200;

  const { changes } = await run();
  assert.deepEqual(Object.values(changes).flat(), []);
  assert.deepEqual(titles(), ["Alfa", "Beta"], "each event is listed once");
  assert.ok(upcomingEvents(db).every((e) => e.newSince === null));

  shows.push({ id: 3, title: "Gama", date: day(2) });
  aiAnswer = { events: [alfa, beta, event("Gama", 3, day(2))] };
  assert.deepEqual((await run()).changes.new, ["Gama"], "later events are announced as usual");

  await save({ parser: "rules" });
  assert.deepEqual(Object.values((await run()).changes).flat(), []);
  assert.deepEqual(titles(), ["Gama", "Alfa", "Beta"]);
});

test("changing the key rule counts as a switch, other edits do not", async () => {
  await run();
  await save({ name: "Sala nova" });
  shows.push({ id: 3, title: "Gama", date: day(2) });
  assert.deepEqual((await run()).changes.new, ["Gama"]);

  const { recipe } = db.prepare("SELECT recipe FROM sources").get()! as { recipe: string };
  await save({
    recipe: JSON.stringify({ ...JSON.parse(recipe), key: { prefix: "x", regex: "/e/(\\d+)" } }),
  });
  assert.deepEqual(Object.values((await run()).changes).flat(), []);
  assert.deepEqual(titles(), ["Gama", "Alfa", "Beta"]);
});

test("a larger poster from the event's page wins, and stays between visits", async () => {
  shows[0]!.img = "/img/small.png";
  const { recipe } = db.prepare("SELECT recipe FROM sources").get()! as { recipe: string };
  const image = { sel: 'meta[property="og:image"]', attr: "content" };
  db.prepare("UPDATE sources SET recipe = ?").run(
    JSON.stringify({ ...rulesIn(recipe), detail: { ...rulesIn(recipe).detail, image } }),
  );
  details["/e/1"] = `<meta property="og:image" content="/img/large.png">`;
  const poster = () => db.prepare("SELECT source_url FROM posters").get()!.source_url;
  await run();
  assert.equal(poster(), `${base}/img/large.png`);
  await run();
  assert.equal(poster(), `${base}/img/large.png`);
});

test("a page that says nothing is on is a normal reading, and its events go after four", async () => {
  await run();
  const { recipe } = db.prepare("SELECT recipe FROM sources").get()! as { recipe: string };
  db.prepare("UPDATE sources SET recipe = ?").run(
    JSON.stringify({ ...JSON.parse(recipe), empty: "body:not(:has(li))" }),
  );
  shows = [];
  for (let i = 0; i < 4; i++) {
    const { ok, error } = await run();
    assert.deepEqual([ok, error], [true, null]);
  }
  assert.deepEqual(titles(), []);
});

test("a date that has passed is not a change, a new one is", async () => {
  shows = [
    { id: 1, title: "Circo", date: TODAY },
    { id: 2, title: "Circo", date: day(3) },
  ];
  const { recipe } = db.prepare("SELECT recipe FROM sources").get()! as { recipe: string };
  const { detail: _, ...listing } = rulesIn(recipe);
  db.prepare("UPDATE sources SET recipe = ?").run(JSON.stringify({ ...listing, merge: true }));
  await run();
  assert.deepEqual(titles(), ["Circo"]);
  // As if a day had gone by: the first performance was yesterday and is no longer listed.
  const e = db.prepare("SELECT sessions, listed_dates FROM events").get()! as Record<
    string,
    string
  >;
  db.prepare("UPDATE events SET sessions = ?, listed_dates = ?").run(
    e.sessions!.replace(TODAY, day(-1)),
    e.listed_dates!.replace(TODAY, day(-1)),
  );
  shows.shift();
  assert.deepEqual((await run()).changes.moved, []);
  shows.push({ id: 3, title: "Circo", date: day(5) });
  assert.deepEqual((await run()).changes.moved, ["Circo"]);
});

test("a poster has its file's extension in the address, and the old address still works", async () => {
  shows[0]!.img = "/img/1.png";
  await run();
  const app = createApp(db);
  const path = upcomingEvents(db)[0]!.image!;
  const id = /\d+/.exec(path)![0];
  for (const address of [path, `/posters/${id}?v=15`, `/posters/${id}`, `/posters/${id}.jpg`]) {
    const res = await app.request(address);
    assert.equal(res.status, 200, address);
    assert.equal(res.headers.get("content-type"), "image/png", "from the file, not the address");
    assert.equal(res.headers.get("cache-control"), "public, max-age=2592000, immutable");
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
  }
  const bad = [
    "999999.png",
    "999999",
    `${id}.exe`,
    `${id}.png.jpg`,
    `${id}.`,
    `${id}x`,
    "x.png",
    ".png",
    "0x1",
  ];
  for (const file of bad) {
    assert.equal((await app.request(`/posters/${file}`)).status, 404, file);
  }

  const types = {
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
  };
  for (const [type, extension] of Object.entries(types)) {
    db.prepare("UPDATE posters SET type = ?").run(type);
    assert.match(upcomingEvents(db)[0]!.image!, new RegExp(`^/posters/${id}\\.${extension}\\?v=`));
  }
});

test("pages the rules follow give the times, the price and the link", async () => {
  const { recipe } = db.prepare("SELECT recipe FROM sources WHERE id = 's'").get() as {
    recipe: string;
  };
  const rules = rulesIn(recipe);
  delete rules.fields.date;
  rules.detail = { date: "i", price: "u", description: "p", follow: { sel: "a", attr: "href" } };
  db.prepare("UPDATE sources SET recipe = ? WHERE id = 's'").run(JSON.stringify(rules));
  shows = [{ id: 1, title: "Digressão", date: day(3) }];
  details = {
    "/e/1": `<i>${day(9)}</i><p>Sobre</p><a href="/e/1b">Aqui</a><a href="/e/1b">Aqui</a>`,
    "/e/1b": `<i>${day(9)}T21:30</i><u>12,50 €</u>`,
  };
  assert.deepEqual((await run()).warnings, []);
  const check = () => {
    const [e] = upcomingEvents(db);
    assert.deepEqual(e!.sessions, [{ start: `${day(9)}T21:30` }]);
    assert.deepEqual([e!.price, e!.description, e!.url], ["12.5", "Sobre", `${base}/e/1b`]);
  };
  check();
  // The next reading does not open the pages, and must keep what they said.
  details = {};
  await run();
  check();

  shows = [{ id: 2, title: "Outra", date: day(3) }];
  details["/e/2"] = Array.from({ length: 6 }, (_, i) => `<a href="/e/2${i}">x</a>`).join("");
  assert.match((await run()).warnings.join(), /follow too many links.*no date found/);

  shows = [{ id: 3, title: "Em digressão", date: day(3) }];
  details["/e/3"] = "<p>Só noutra cidade</p>";
  assert.deepEqual((await run()).warnings, [
    `Skipped "Em digressão": its page has no date at this venue. It may be over, or a tour that is now elsewhere. ${base}/e/3`,
  ]);
});

test("a page cannot lead the server into the network it runs in", async () => {
  homeCalls = 0;
  shows[0]!.img = atHome;
  shows[1]!.img = "/away";
  const { ok, warnings } = await run();
  assert.equal(ok, true);
  assert.match(warnings.join(), /2 posters missing.*private address/);
  assert.equal(homeCalls, 0);

  db.exec(
    `UPDATE sources SET recipe = json_set(recipe, '$.fields.url', json('{"const":"${atHome}"}'), '$.detail', json('{"date":"i"}'))`,
  );
  assert.match((await run()).warnings.join(), /No details.*private address/);
  assert.equal(homeCalls, 0);
});

test("private addresses are told from public ones", () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254"]) {
    assert.equal(isPrivate(a), true, a);
    assert.equal(isPrivate(`::ffff:${a}`), true, `::ffff:${a}`);
  }
  for (const a of ["::1", "::", "fd00::1", "fe80::1%eth0", ""]) assert.equal(isPrivate(a), true, a);
  for (const a of ["1.1.1.1", "172.32.0.1", "::ffff:1.1.1.1", "2606:4700::1111"]) {
    assert.equal(isPrivate(a), false, a);
  }
});

test("a time lost while the event's page fails comes back with the next reading", async () => {
  db.exec("UPDATE sources SET recipe = json_set(recipe, '$.detail', json('{\"date\":\"i\"}'))");
  shows = [{ id: 1, title: "Alfa", date: day(5) }];
  details = { "/e/1": `<i>${day(5)}T21:30</i>` };
  await run();
  assert.deepEqual(starts(), [`${day(5)}T21:30`]);
  shows[0]!.date = day(8);
  failing = "/e/1";
  await run();
  assert.deepEqual(starts(), [day(8)]);
  failing = "";
  details = { "/e/1": `<i>${day(8)}T21:30</i>` };
  await run();
  assert.deepEqual(starts(), [`${day(8)}T21:30`]);
});

test("an event with past dates is placed and announced by its next one", async () => {
  await run();
  db.prepare("UPDATE events SET sessions = ?, last_date = ? WHERE title = 'Alfa'").run(
    JSON.stringify([{ start: `${day(-40)}T21:30` }, { start: `${day(20)}T21:30` }]),
    day(20),
  );
  assert.deepEqual(titles(), ["Beta", "Alfa"]);
  const alfa = upcomingEvents(db)[1]!;
  assert.match(digest([alfa], "en").body, new RegExp(`^${Number(day(20).slice(8))} `));
  const months = publicStatus(db, null, false).byMonth.map((m) => m.month);
  assert.ok(months.every((m) => m >= TODAY.slice(0, 7)));
});

test("a page in an older character set is read right", async () => {
  shows[0]!.title = "Canção";
  for (const [type, head] of [
    ["text/html; charset=ISO-8859-1", ""],
    ["text/html", '<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">'],
  ] as const) {
    db.exec("DELETE FROM events");
    latin = { type, head };
    await run();
    assert.ok(titles().includes("Canção"), type);
  }
});

test("a redirect inside Byparr does not get around that", async () => {
  const before = config.byparrUrl;
  config.byparrUrl = base;
  db.exec("UPDATE sources SET fetch_mode = 'byparr'");
  const { ok, error } = await run();
  config.byparrUrl = before;
  assert.equal(ok, false);
  assert.match(error!, /private address/);
  assert.deepEqual(titles(), []);
});

/** The sessions marked as added, by title. */
const added = () =>
  upcomingEvents(db).flatMap((e) =>
    e.sessions.filter((s) => s.newSince).map((s) => `${e.title} ${s.start} since ${s.newSince}`),
  );

test("a session added to a sold-out show is marked, and keeps its mark", async () => {
  db.exec("UPDATE sources SET recipe = json_set(recipe, '$.merge', json('true'))");
  shows[0]!.soldOut = true;
  await run();
  shows.push({ id: 3, title: "Alfa", date: day(6) });
  await run();
  assert.deepEqual(added(), [`Alfa ${day(6)} since ${TODAY}`]);
  assert.equal(upcomingEvents(db)[0]!.newSince, null, "the show itself is not new");
  // The dates are written again when one changes.
  shows.push({ id: 4, title: "Alfa", date: day(7) });
  db.exec(`UPDATE events SET sessions = replace(sessions, '${TODAY}', '${day(-2)}')`);
  await run();
  assert.deepEqual(added(), [`Alfa ${day(6)} since ${day(-2)}`, `Alfa ${day(7)} since ${TODAY}`]);
});

test("a second listing of a show at the same place is a new session of it", async () => {
  await run();
  db.prepare("UPDATE events SET first_seen = ?").run(day(-3));
  shows.push(
    { id: 3, title: "ALFA - Sessão Extra", date: day(6) },
    { id: 4, title: "Beta", date: day(9) },
    { id: 5, title: "Gama", date: day(9) },
    { id: 6, title: "Gama", date: day(10) },
  );
  const { changes } = await run();
  assert.equal(changes.new.length, 4, "still announced as before");
  // Not Beta, which is the same date twice, nor Gama, whose dates came together.
  assert.deepEqual(
    added().map((s) => s.split(" since")[0]!.slice(-10)),
    [day(6)],
  );
});

test("a listing that replaces another one is not a new session", async () => {
  await run();
  db.prepare("UPDATE events SET first_seen = ?").run(day(-3));
  shows[0] = { id: 3, title: "Alfa", date: day(6) };
  await run();
  assert.deepEqual(added(), []);
});

test("dates that only the event's page gives are not added ones when it is first read", async () => {
  db.exec("UPDATE sources SET recipe = json_set(recipe, '$.detail', json('{\"date\":\"i\"}'))");
  shows = [{ id: 1, title: "Alfa", date: day(5) }];
  failing = "/e/1";
  await run();
  failing = "";
  details = { "/e/1": `<i>${day(5)}T21:30</i><i>${day(6)}T21:30</i>` };
  await run();
  assert.equal(upcomingEvents(db)[0]!.sessions.length, 2);
  assert.deepEqual(added(), []);
  // The next one it gives is.
  db.prepare("UPDATE events SET detail_at = ?").run(day(-10));
  details["/e/1"] = `${details["/e/1"]!}<i>${day(7)}T21:30</i>`;
  await run();
  assert.deepEqual(added(), [`Alfa ${day(7)}T21:30 since ${TODAY}`]);
});

test("a listing on several pages is read to the end, and a page that fails removes nothing", async () => {
  db.exec(`UPDATE sources SET url = url || '/list',
             recipe = json_set(recipe, '$.next', json('{"sel":"a.next","attr":"href"}'))`);
  const item = (n: number, title: string) =>
    `<li><a href="/e/${n}">${title}</a><time>${day(n)}</time></li>`;
  details = {
    "/list": `${item(1, "Um")}<a class="next" href="/list?p=2">2</a>`,
    "/list?p=2": `${item(1, "Um")}${item(2, "Dois")}<a class="next" href="/list?p=3">3</a>`,
    "/list?p=3": `${item(3, "Três")}<a class="next" href="/list?p=2">back</a>`,
  };
  assert.equal((await run()).ok, true);
  assert.deepEqual(titles(), ["Um", "Dois", "Três"]);
  failing = "/list?p=3";
  for (let i = 0; i < 5; i++) assert.equal((await run()).ok, false);
  assert.deepEqual(titles(), ["Um", "Dois", "Três"]);
});

test("the place comes from the event's page when the listing does not say", async () => {
  db.exec(`UPDATE sources SET recipe = json_set(recipe, '$.detail', json('{"venue":"var"}'))`);
  details = { "/e/1": "<var>Igreja Matriz</var>" };
  const venues = () => upcomingEvents(db).map((e) => e.venue);
  await run();
  assert.deepEqual(venues(), ["Igreja Matriz", "Sala"]);
  await run();
  assert.deepEqual(venues(), ["Igreja Matriz", "Sala"], "it stays while the page is not read");
});

test("AI parser: each article of a feed is read once, and its events stay until they are over", async () => {
  useTestModel();
  db.exec("UPDATE sources SET parser = 'ai', url = url || '/feed'");
  const article = (n: number, title: string) => `<item><title>${title}</title>
    <link>${base}/news/${n}?utm_source=rss&#038;id=${n}</link><pubDate>Fri, 18 Dec 2026</pubDate>
    <content:encoded><![CDATA[<p>Texto ${n} <a href="/other">ligação</a><img src="/img/x.png"></p>]]></content:encoded></item>`;
  const feed = (...items: string[]) =>
    `<?xml version="1.0"?><rss xmlns:content="x"><channel><link>${base}</link>${items.join("")}</channel></rss>`;
  const event = (title: string, link: number, start: string, venue: string | null = null) => ({
    title,
    subtitle: null,
    venue,
    city: "Ílhavo",
    category: "other",
    dates: [{ start, end: null }],
    price: null,
    sold_out: null,
    summary: null,
    link,
    image: null,
  });

  details = { "/feed": feed(article(1, "Política"), article(2, "Mercado de Natal")) };
  aiAnswer = { events: [event("Mercado", 2, day(5)), event("Inventado", 9, day(5))] };
  const first = await run();
  assert.equal(first.ok, true);
  assert.match(first.warnings.join(), /"Inventado": the model did not say which article/);
  const [market] = upcomingEvents(db);
  assert.deepEqual([market!.title, market!.venue, market!.image], ["Mercado", "Ílhavo", null]);
  assert.equal(market!.url, `${base}/news/2?id=2`);
  assert.match(aiAsked, /Texto 1 ligação/);
  await run();
  assert.equal(aiCalls, 1, "nothing new to read");

  // Only the new article is sent, with what is known, and nothing in it is a normal answer.
  details["/feed"] = feed(article(3, "Desporto"));
  aiAnswer = { events: [] };
  for (let i = 0; i < 6; i++) assert.equal((await run()).ok, true);
  assert.equal(aiCalls, 2);
  assert.ok(aiAsked.includes("Texto 3") && !aiAsked.includes("Texto 2"));
  assert.match(aiAsked, new RegExp(`- Mercado \\| ${day(5)}`));
  assert.deepEqual(titles(), ["Mercado"], "its article left the feed long ago");

  // Once it is over, it is forgotten.
  db.prepare("UPDATE sources SET ai_result = replace(ai_result, ?, ?)").run(day(5), day(-1));
  await run();
  const saved = db.prepare("SELECT ai_result AS r FROM sources").get() as { r: string };
  assert.deepEqual(Object.keys((JSON.parse(saved.r) as { articles: object }).articles), [
    `${base}/news/3?id=3`,
  ]);
});
