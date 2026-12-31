import assert from "node:assert/strict";
import { chmodSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { adminLog } from "../server/audit.ts";
import { createApp } from "../server/app.ts";
import { openDb, quietly, remembered } from "../server/db.ts";
import { upkeep } from "../server/maintenance.ts";

const count = (db: ReturnType<typeof openDb>, table: string) =>
  (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
const lines = (db: ReturnType<typeof openDb>) => adminLog(db, ["database"], "9999", 10);

test("what is older than a year goes, with everything that belongs to it", () => {
  const db = openDb(":memory:");
  const event = db.prepare(
    `INSERT INTO events (key, title, venue, category, url, status, sessions, last_date, listed_dates, first_seen)
     VALUES (?, 'x', 'v', 'music', 'https://a.pt', 'unknown', '[]', ?, '[]', '2025-01-01')`,
  );
  const poster = db.prepare("INSERT INTO posters VALUES (?, 'u', 'image/png', x'00')");
  const listed = db.prepare(
    "INSERT INTO event_sources (event_id, source_id) VALUES (?, 'bol_agueda')",
  );
  for (const [i, day] of ["2025-12-25", "2025-12-26", "2027-03-01"].entries()) {
    event.run(`k${i}`, day);
    poster.run(i + 1);
    listed.run(i + 1);
  }
  const run = db.prepare(
    "INSERT INTO runs (trigger, started_at, status) VALUES ('schedule', ?, ?)",
  );
  run.run("2025-12-01T09:00:00.000Z", "ok");
  run.run("2025-12-01T10:00:00.000Z", "running");
  run.run("2026-12-01T09:00:00.000Z", "ok");
  db.exec("INSERT INTO visits (day, visitor) VALUES ('2025-12-01', 'a'), ('2026-12-01', 'b')");
  db.exec(
    "INSERT INTO known_names VALUES ('a', 'null', '2025-01-01'), ('b', 'null', '2026-12-01')",
  );

  upkeep(db, "2026-12-26");
  const tables = ["events", "posters", "event_sources", "runs", "visits", "known_names"];
  assert.deepEqual(
    tables.map((t) => count(db, t)),
    [2, 2, 2, 2, 1, 1],
  );
  assert.equal(lines(db).length, 1);
  assert.match(lines(db)[0]!.what, /1 past events, 1 readings, 1 visit counts, 1 names/);
  upkeep(db, "2026-12-26");
  assert.equal(lines(db).length, 1, "a night with nothing to do leaves no line");
});

test("a failing round deletes nothing and is reported", () => {
  const db = openDb(":memory:");
  db.exec("INSERT INTO visits (day, visitor) VALUES ('2020-01-01', 'a'); DROP TABLE known_names");
  upkeep(db);
  assert.equal(count(db, "visits"), 1);
  assert.equal(lines(db)[0]!.failed, true);
});

test("/healthz fails when a table is gone or the folder is read-only, and recovers", async () => {
  const dir = mkdtempSync(join(tmpdir(), "le-"));
  const db = openDb(join(dir, "events.db"));
  const app = createApp(db);
  const status = async () => (await app.request("/healthz")).status;
  assert.equal(await status(), 200);
  // Root may write anywhere, so this part says nothing when the tests run as root.
  if (process.getuid?.() !== 0) {
    chmodSync(dir, 0o500);
    const res = await app.request("/healthz");
    assert.equal(res.status, 503);
    assert.equal((await res.text()).includes(dir), false, "the reason stays in the log");
    chmodSync(dir, 0o700);
    assert.equal(await status(), 200);
  }
  db.exec("ALTER TABLE events RENAME TO gone");
  assert.equal(await status(), 503);
  db.close();
  assert.equal(await status(), 503);
});

test("what is remembered is made again after any write, on another day, or in five minutes", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-10T12:00:00Z") });
  const path = join(mkdtempSync(join(tmpdir(), "le-")), "events.db");
  const db = openDb(path);
  let made = 0;
  const get = remembered(() => ++made);
  const isNew = (why: string) => {
    const before = made;
    assert.equal(get(db), before + 1, why);
    assert.equal(get(db), before + 1, `${why}, once`);
  };
  isNew("the first time");
  db.exec("UPDATE sources SET name = 'x' WHERE id = 'teatroaveirense'");
  isNew("a change");
  const other = openDb(path);
  other.exec("UPDATE sources SET name = 'y'");
  isNew("another program");
  other.close();
  db.exec("DELETE FROM sources");
  isNew("everything deleted");
  const visit = db.prepare("INSERT INTO visits (day, visitor) VALUES ('2027-01-10', 'a')").run();
  quietly(db, visit.changes);
  assert.equal(get(db), made, "a visit changes nothing");
  t.mock.timers.setTime(Date.parse("2027-01-10T23:58:00Z"));
  isNew("much later");
  t.mock.timers.setTime(Date.parse("2027-01-11T00:00:10Z"));
  isNew("another day");
  const before = made;
  assert.equal(get(openDb(":memory:")), before + 1, "each database has its own");
});
