import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";

process.env.OPENROUTER_API_KEY = "test-key";
const { openDb, setSetting } = await import("../server/db.ts");
const { upcomingEvents } = await import("../server/events.ts");
const { startRun } = await import("../server/scrape/run.ts");
const { addDays } = await import("../server/scrape/dates.ts");
const { lisbonNow } = await import("../server/env.ts");

const TODAY = lisbonNow().slice(0, 10);
const day = (n: number) => addDays(TODAY, n);

let shows: { id: number; title: string; date: string; soldOut?: boolean }[] = [];
let status = 200;
let aiCalls = 0;
let aiAnswer: unknown;
const server = createServer((req, res) => {
  if (req.url === "/ai/chat/completions") {
    aiCalls++;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(aiAnswer) } }],
        usage: { cost: 0.002 },
      }),
    );
    return;
  }
  res.statusCode = status;
  res.end(
    `<body>${shows
      .map(
        (s) =>
          `<li><a href="/e/${s.id}">${s.title}</a><time>${s.date}</time>${s.soldOut ? "<b>Esgotado</b>" : ""}</li>`,
      )
      .join("")}</body>`,
  );
});

let db: DatabaseSync;
let base = "";
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

beforeEach(() => {
  status = 200;
  aiCalls = 0;
  shows = [
    { id: 1, title: "Alfa", date: day(5) },
    { id: 2, title: "Beta", date: day(9) },
  ];
  db = openDb(":memory:");
  db.exec("DELETE FROM sources");
  const recipe = JSON.stringify({
    item: "li",
    fields: { title: "a", url: { sel: "a", attr: "href" }, date: "time", soldOut: "b" },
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
    changes: JSON.parse(r.changes as string),
  };
};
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
  assert.deepEqual(changes, { new: ["Gama"], changed: ["Alfa: sold out"], gone: [] });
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
  assert.deepEqual((await run()).changes.new, ["Beta (listed again)"]);
  assert.equal(upcomingEvents(db).find((e) => e.title === "Beta")!.newSince, TODAY);
});

test("a moved date is reported and saved", async () => {
  await run();
  shows[1]!.date = day(20);
  assert.deepEqual((await run()).changes.changed, ["Beta: dates changed"]);
  assert.equal(upcomingEvents(db)[1]!.sessions[0]!.start, day(20));
});

test("only one run at a time", async () => {
  const first = startRun(db, "cli")!;
  assert.equal(startRun(db, "cli"), null);
  await first.done;
});

test("AI parser: cites real links, and is not called again for an unchanged page", async () => {
  setSetting(db, "ai", JSON.stringify({ baseUrl: `${base}/ai`, model: "test/model" }));
  db.exec("UPDATE sources SET parser = 'ai'");
  const event = (title: string, link: number | null, start: string | null) => ({
    title,
    subtitle: null,
    venue: null,
    city: "Aveiro",
    category: "Música",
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
