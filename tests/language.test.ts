import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createFormat, SERVER_TEXT } from "../shared/i18n.ts";
import type { EventItem } from "../shared/types.ts";
import { openDb } from "../server/db.ts";
import { atomFeed, renderPage } from "../server/public.ts";
import { saveSiteInfo } from "../server/site.ts";
import { digest } from "../server/push.ts";
import { addDays } from "../server/scrape/dates.ts";
import { config, countUrl, lisbonNow } from "../server/env.ts";
import { createApp } from "../server/app.ts";

const event = (over: Partial<EventItem>): EventItem => ({
  id: 7,
  title: "Fado",
  subtitle: null,
  venue: "Teatro",
  city: "Aveiro",
  category: "music",
  brief: { en: null, pt: null },
  known: [],
  description: null,
  image: null,
  url: "https://a.pt",
  price: "7.5",
  status: "on_sale",
  sessions: [{ start: "2027-01-15T21:30" }],
  newSince: null,
  firstSeen: "2026-12-01",
  sources: [],
  ...over,
});

test("dates and prices in both languages", () => {
  const [en, pt] = [createFormat("en"), createFormat("pt")];
  assert.equal(en.shortDate("2027-09-15"), "Wed, 15 Sep");
  assert.equal(pt.shortDate("2027-09-15"), "qua, 15 set");
  assert.equal(en.price(event({})), "from €7.50");
  assert.equal(pt.price(event({})), "desde 7,50 €");
  assert.equal(en.price(event({ price: "0" })), "Free");
  assert.equal(pt.price(event({ price: "0" })), "Grátis");
  assert.match(en.sessionText({ start: "2027-01-15T21:30" }), /^Friday.*15 January 2027, 21:30$/);
  assert.match(pt.sessionText({ start: "2027-01-01", end: "2027-02-02" }), /^1 jan a terça-feira/);
});

test("notifications use the subscriber's language", () => {
  const two = [event({}), event({ id: 8 })];
  assert.deepEqual(digest(two, "en"), {
    title: "2 new events",
    body: "15 Jan: Fado\n15 Jan: Fado",
    url: "/?new=1",
  });
  assert.equal(digest(two, "pt").title, "2 novos eventos");
  assert.equal(digest([event({})], "pt").url, "/?event=7");
  assert.equal(
    digest([event({ brief: { en: "Uma noite de fado.", pt: null } })], "en").body,
    "15 Jan, Teatro\nUma noite de fado.",
  );
});

test("the page and the feed are rendered in the language asked for", async () => {
  const db = openDb(":memory:");
  const day = addDays(lisbonNow().slice(0, 10), 3);
  db.prepare(
    `INSERT INTO events (id, key, title, venue, category, url, status, sessions, last_date, listed_dates, first_seen, announced_at)
     VALUES (1, 'k', '<Fado>', 'Teatro', 'music', 'https://a.pt', 'sold_out', ?, ?, '', ?, ?)`,
  ).run(JSON.stringify([{ start: day }]), day, day, day);
  db.exec("INSERT INTO event_sources (event_id, source_id) VALUES (1, 'bol_agueda')");
  const html = (await import("node:fs")).readFileSync(
    new URL("../index.html", import.meta.url),
    "utf8",
  );

  const en = renderPage(html, db, "en", "https://x.pt");
  assert.match(en, /<html lang="en">/);
  assert.match(en, /Sold out/);
  assert.ok(en.includes("&#60;Fado&#62;"));
  const pt = renderPage(html, db, "pt", "https://x.pt");
  assert.match(pt, /<html lang="pt-PT">/);
  assert.match(pt, /<title>Ribalta<\/title>/);
  assert.match(pt, /content="Concertos.* e workshops, numa/);
  assert.ok(
    pt.includes(SERVER_TEXT.pt.description("")) && !pt.includes(SERVER_TEXT.en.description("")),
  );
  assert.match(pt, /Esgotado/);

  assert.match(atomFeed(db, "https://x.pt", "en"), /term="music" label="Music"/);
  assert.match(atomFeed(db, "https://x.pt", "pt"), /label="Música"/);
});

test("an existing database keeps its categories, now under English names", () => {
  const path = join(mkdtempSync(join(tmpdir(), "events-")), "old.db");
  const db = openDb(path);
  db.exec(`INSERT INTO events (key, title, venue, category, url, status, sessions, last_date, listed_dates, first_seen)
           VALUES ('k', 'x', 'v', 'Exposições', 'u', 'unknown', '[]', '2027-01-01', '', '2027-01-01')`);
  db.exec(
    `INSERT INTO push_subscriptions VALUES ('e', 'p', 'a', '{"categories":["Música","Dança"]}', '')`,
  );
  db.exec("ALTER TABLE events DROP COLUMN summary; ALTER TABLE events DROP COLUMN about");
  db.exec("ALTER TABLE events DROP COLUMN about_hash; ALTER TABLE runs DROP COLUMN about_cost");
  db.exec("ALTER TABLE runs DROP COLUMN started_by");
  db.exec("DROP TABLE known_names; DROP TABLE admin_log; DROP TABLE admin_sessions");
  db.exec("PRAGMA user_version = 2");
  db.close();
  openDb(path).close();
  const after = new DatabaseSync(path);
  assert.equal(after.prepare("SELECT category FROM events").get()!.category, "exhibitions");
  assert.equal(
    after.prepare("SELECT filters FROM push_subscriptions").get()!.filters,
    '{"categories":["music","dance"]}',
  );
});

test("an installation's own name is on the page, and cannot break out of it", () => {
  const db = openDb(":memory:");
  saveSiteInfo(db, { name: `Lumi "$&" </title><script>`, area: "Ovar", owner: "Ana" });
  const html = renderPage(
    readFileSync(new URL("../index.html", import.meta.url), "utf8"),
    db,
    "en",
    "https://x.pt",
  );
  assert.doesNotMatch(html, /<\/title><script>/);
  assert.match(html, /<title>Lumi &#34;\$&#38;&#34; /);
  assert.match(html, /in and around Ovar, on one page/);
  assert.match(html, /name="site" content="\{&#34;name&#34;/);
  assert.match(atomFeed(db, "https://a.pt", "en"), /New events: Ovar/);
});

test("a link to an event previews that event, any other link the site", () => {
  const db = openDb(":memory:");
  saveSiteInfo(db, { name: "Lumi", area: "Aveiro", owner: "" });
  db.prepare(
    `INSERT INTO events (id, key, title, venue, city, category, url, status, sessions, last_date, listed_dates, first_seen, summary)
     VALUES (7, 'k', 'O "$&" <Fado>', 'Teatro', 'Aveiro', 'music', 'https://a.pt', 'on_sale', ?, '2099-01-16', '', '2026-12-01', 'Uma noite de fado.')`,
  ).run(JSON.stringify([{ start: "2020-01-01" }, { start: "2099-01-16T21:30" }]));
  db.exec(`INSERT INTO event_sources (event_id, source_id) VALUES (7, 'bol_agueda');
           INSERT INTO posters (event_id, source_url, type, data) VALUES (7, 'u', 'image/png', x'0102')`);
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const tag = (html: string, name: string) =>
    new RegExp(`<meta property="og:${name}" content="([^"]*)" />`).exec(html)?.[1];

  const event = renderPage(page, db, "pt", "https://x.pt", 7);
  assert.equal(tag(event, "title"), "O &#34;$&#38;&#34; &#60;Fado&#62;");
  assert.equal(
    tag(event, "description"),
    "sexta-feira, 16 de janeiro de 2099, 21:30 · Teatro, Aveiro · Uma noite de fado.",
  );
  assert.equal(tag(event, "image"), "https://x.pt/posters/7.png?v=2");
  // One that is over or never was, and no event at all.
  for (const id of [8, NaN, undefined]) {
    const site = renderPage(page, db, "en", "https://x.pt", id);
    assert.equal(tag(site, "title"), "Lumi");
    assert.match(tag(site, "description")!, /in and around Aveiro, on one page/);
    assert.equal(tag(site, "image"), "https://x.pt/share.jpg");
  }
});

test("GoatCounter is off until it has a usable address, and then allowed by the page's policy", async () => {
  for (const site of [
    "https://stats.example.com",
    "https://stats.example.com/",
    "https://stats.example.com/count",
  ]) {
    assert.equal(countUrl(site), "https://stats.example.com/count");
  }
  assert.equal(countUrl("https://example.com/stats/"), "https://example.com/stats/count");
  for (const bad of ["", "stats.example.com", "stats.example.com:8080", "javascript:alert(1)"]) {
    assert.equal(countUrl(bad), "");
  }

  const db = openDb(":memory:");
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const read = async () => ({
    policy: (await createApp(db).request("/api/push/key")).headers.get("content-security-policy")!,
    meta: /name="goatcounter" content="([^"]*)"/.exec(
      renderPage(page, db, "en", "https://x.pt"),
    )?.[1],
  });
  const off = await read();
  assert.match(off.policy, /connect-src 'self';/);
  assert.equal(off.meta, "");
  config.goatcounter = countUrl("https://example.com/stats");
  const on = await read();
  config.goatcounter = "";
  assert.match(on.policy, /connect-src 'self' https:\/\/example\.com;/);
  assert.equal(on.meta, "https://example.com/stats/count");
});
