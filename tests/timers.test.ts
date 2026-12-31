import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSession } from "../server/auth.ts";
import { backUp, importBackup, restore } from "../server/backup.ts";
import { openDb, SCHEMA_VERSION } from "../server/db.ts";
import { pack } from "../server/tar.ts";
import { config } from "../server/env.ts";
import { daily, latest, plan, TimerInput } from "../server/timers.ts";

const at = (s: string) => new Date(s);
const setting = { time: "09:00", spread: 60 };
const yes = () => true;
const no = () => false;

test("the next run is a random moment in the window of the next day", () => {
  const now = at("2026-12-25T15:00:00Z");
  assert.equal(plan(setting, now, yes, () => 0).toISOString(), "2026-12-26T09:00:00.000Z");
  assert.equal(plan(setting, now, yes, () => 0.5).toISOString(), "2026-12-26T09:30:00.000Z");
  const all = new Set(Array.from({ length: 20 }, () => plan(setting, now, yes).getTime()));
  assert.ok(all.size > 15, "it varies");
});

test("after a restart, a run that is still due stays in the window or starts now", () => {
  const inside = at("2026-12-25T09:20:00Z");
  assert.equal(plan(setting, inside, no, () => 0.5).toISOString(), "2026-12-25T09:40:00.000Z");
  assert.equal(plan(setting, inside, yes, () => 0).toISOString(), "2026-12-26T09:00:00.000Z");
  const late = at("2026-12-25T11:00:00Z");
  assert.equal(plan(setting, late, no).getTime(), late.getTime());
});

test("the window may cross midnight, and the clock is Lisbon's in summer too", () => {
  const night = { time: "23:30", spread: 120 };
  const now = at("2026-12-26T00:30:00Z");
  assert.equal(plan(night, now, no, () => 1).toISOString(), "2026-12-26T01:30:00.000Z");
  assert.equal(
    latest("09:00", at("2026-07-10T12:00:00Z")).toISOString(),
    "2026-07-10T08:00:00.000Z",
  );
  assert.equal(
    latest("09:00", at("2026-12-25T09:00:00Z")).toISOString(),
    "2026-12-25T09:00:00.000Z",
  );
});

test("nonsense settings are refused", () => {
  const good = {
    readings: { time: "09:00", spread: 0, gap: 0 },
    backups: { enabled: true, time: "04:00", spread: 0, keep: 1 },
  };
  assert.ok(TimerInput.safeParse(good).success);
  for (const readings of [{ time: "25:00" }, { time: "" }, { spread: -1 }, { gap: 1e6 }]) {
    assert.equal(
      TimerInput.safeParse({ ...good, readings: { ...good.readings, ...readings } }).success,
      false,
    );
  }
  assert.equal(
    TimerInput.safeParse({ ...good, backups: { ...good.backups, keep: 0 } }).success,
    false,
  );
});

const rename = (db: ReturnType<typeof openDb>, name: string) =>
  db.prepare("UPDATE sources SET name = ? WHERE id = 'bol_agueda'").run(name);
const nameIn = (db: ReturnType<typeof openDb>) =>
  (db.prepare("SELECT name FROM sources WHERE id = 'bol_agueda'").get() as { name: string }).name;
function folders() {
  const dir = mkdtempSync(join(tmpdir(), "le-"));
  config.backupDir = join(dir, "backups");
  const data = join(dir, "data");
  mkdirSync(data);
  mkdirSync(config.backupDir);
  return { dir, data, file: (name: string) => join(config.backupDir, name) };
}

test("a backup is one private archive that any tool can open, and old ones go", () => {
  const { dir, file } = folders();
  const db = openDb(":memory:");
  writeFileSync(file("holiday.tar.gz"), "mine");
  // From before the rename: older, so it is the first to go.
  writeFileSync(file("local-events-2026-01-01-000000000.tar.gz"), "old");
  process.env.PUBLIC_URL = "https://it's.test";
  const { name } = backUp(db, 2);
  assert.equal(statSync(file(name)).mode & 0o777, 0o600);
  execFileSync("tar", ["-xzf", file(name), "-C", dir]);
  assert.match(
    readFileSync(join(dir, "settings.env"), "utf8"),
    /PUBLIC_URL='https:\/\/it'\\''s\.test'/,
  );
  const about = JSON.parse(readFileSync(join(dir, "backup.json"), "utf8")) as { version: string };
  assert.equal(about.version, config.version);
  openDb(join(dir, "events.db")).close();

  const names = [
    name,
    ...[1, 2, 3].map(() => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
      return backUp(db, 2).name;
    }),
  ];
  assert.equal(new Set(names).size, 4, "backups in the same second do not replace each other");
  assert.deepEqual(
    readdirSync(config.backupDir).sort(),
    ["holiday.tar.gz", ...names.slice(2)].sort(),
  );
  config.backupDir = join(dir, "missing");
  assert.throws(() => backUp(db, 2), /There is no folder/);
});

test("importing replaces everything, or nothing", () => {
  const { file } = folders();
  process.env.PUBLIC_URL = "https://old.test";
  const db = openDb(":memory:");
  rename(db, "Before");
  const archive = readFileSync(file(backUp(db, 5).name));

  rename(db, "After");
  db.exec(
    "INSERT INTO visits SELECT * FROM visits WHERE 0; DELETE FROM sources WHERE id = 'teatroaveirense'",
  );
  process.env.PUBLIC_URL = "https://new.test";
  let safe = 0;
  assert.throws(
    () => importBackup(db, archive.subarray(0, archive.length / 2), () => safe++),
    /not a backup archive/,
  );
  assert.throws(
    () => importBackup(db, pack({ "a.txt": Buffer.from("x") }), () => safe++),
    /no events\.db/,
  );
  assert.throws(
    () => importBackup(db, pack({ "events.db": Buffer.from("x".repeat(9000)) }), () => safe++),
    /not a working backup/,
  );
  assert.equal(nameIn(db), "After");
  assert.equal(safe, 0);

  assert.deepEqual(
    importBackup(db, archive, () => safe++),
    ["PUBLIC_URL"],
  );
  assert.equal(nameIn(db), "Before");
  assert.equal(safe, 1);
  assert.ok(db.prepare("SELECT 1 FROM sources WHERE id = 'teatroaveirense'").get());
  assert.equal(db.prepare("PRAGMA foreign_keys").get()!.foreign_keys, 1);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
});

test("a backup from an older version is brought up to date, a newer one is refused", () => {
  const { dir } = folders();
  const path = join(dir, "old.db");
  const old = openDb(path);
  rename(old, "Old");
  old.exec(
    `DROP TABLE admin_log; DROP TABLE admin_sessions; PRAGMA user_version = ${SCHEMA_VERSION}`,
  );
  old.exec(
    "ALTER TABLE runs DROP COLUMN started_by; CREATE TABLE admin_log (id INTEGER PRIMARY KEY, at TEXT, who TEXT, ip TEXT, kind TEXT NOT NULL, what TEXT)",
  );
  // The five latest changes run again.
  old.exec(`PRAGMA user_version = ${SCHEMA_VERSION - 5}`);
  old.close();
  const db = openDb(":memory:");
  importBackup(db, pack({ "events.db": readFileSync(path) }), () => {});
  assert.equal(nameIn(db), "Old");
  const newer = openDb(path);
  newer.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  newer.close();
  assert.throws(
    () => importBackup(db, pack({ "events.db": readFileSync(path) }), () => {}),
    /newer version/,
  );
});

test("the command line restores too, but not under a running server", () => {
  const { dir, data, file } = folders();
  const live = join(data, "events.db");
  const db = openDb(live);
  rename(db, "Before");
  createSession(db, "password", "admin");
  const path = file(backUp(db, 5).name);
  rename(db, "After");
  assert.throws(() => restore(path, data), /in use/);
  db.close();
  const kept = restore(path, data)!;
  const restored = openDb(live);
  assert.equal(nameIn(restored), "Before");
  const signedIn = restored.prepare("SELECT * FROM admin_sessions").all();
  assert.deepEqual(signedIn, [], "nobody is signed in again by an old backup");
  assert.equal(nameIn(openDb(kept)), "After", "the replaced database is complete");
  writeFileSync(join(dir, "bad.tar.gz"), "nonsense");
  assert.throws(() => restore(join(dir, "bad.tar.gz"), data));
  assert.ok(existsSync(live), "a bad file replaces nothing");
});

test("saving other settings does not move a run that is still due today", () => {
  let settings = { time: "09:00", spread: 60 };
  const timer = daily(
    () => settings,
    () => true,
    () => {},
  );
  const due = timer.next;
  timer.replan();
  assert.equal(timer.next, due);
  settings = { time: "10:00", spread: 0 };
  timer.replan();
  assert.notEqual(timer.next, due);
  timer.stop();
});

test("a timer whose work fails goes on to the next day", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const said = t.mock.method(console, "error", () => {});
  let calls = 0;
  const timer = daily(
    () => ({ time: "00:00", spread: 0 }),
    () => calls > 0,
    () => {
      calls++;
      throw new Error("disk full");
    },
  );
  t.mock.timers.tick(5_000);
  assert.deepEqual([calls, said.mock.callCount()], [1, 1]);
  assert.ok(timer.next! > new Date());
  timer.stop();
});

test("an existing installation gets the new built-in sources, switched off, and a new one no copies", () => {
  const dir = mkdtempSync(join(tmpdir(), "le-"));
  const count = (db: DatabaseSync, where: string) =>
    (db.prepare(`SELECT count(*) AS n FROM sources WHERE ${where}`).get() as { n: number }).n;
  const db = openDb(join(dir, "events.db"));
  const all = count(db, "true");
  const venues = "url LIKE 'https://www.ticketline.pt/salas/%'";
  assert.equal(count(db, venues), 5);
  db.exec(`UPDATE sources SET enabled = 1; DELETE FROM sources WHERE ${venues}`);
  // Rules saved before endDate meant the end of a show.
  db.exec("UPDATE sources SET recipe = json_remove(recipe, '$.endDateIsShow')");
  db.exec(`DROP TABLE admin_sessions; PRAGMA user_version = ${SCHEMA_VERSION - 4}`);
  db.close();
  const upgraded = openDb(join(dir, "events.db"));
  assert.deepEqual(
    [count(upgraded, "true"), count(upgraded, `${venues} AND NOT enabled`)],
    [all, 5],
  );
  const lastShow = "json_extract(recipe, '$.endDateIsShow')";
  assert.equal(count(upgraded, lastShow), count(upgraded, "url LIKE '%bol.pt/%'"));
  assert.ok(count(upgraded, lastShow) > 0);
  upgraded.close();
});
