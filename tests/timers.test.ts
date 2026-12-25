import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { backUp, listBackups, restore } from "../server/backup.ts";
import { openDb } from "../server/db.ts";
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

test("a backup can be restored, is private, and old ones go", async () => {
  const dir = mkdtempSync(join(tmpdir(), "le-"));
  config.backupDir = join(dir, "backups");
  const data = join(dir, "data");
  mkdirSync(data);
  const db = openDb(join(data, "events.db"));
  assert.throws(() => backUp(db, 2), /There is no folder/);
  mkdirSync(config.backupDir);
  writeFileSync(join(config.backupDir, "holiday.db"), "mine");
  process.env.PUBLIC_URL = "https://it's.test";

  db.exec("UPDATE sources SET name = 'Before' WHERE id = 'bol_agueda'");
  const first = backUp(db, 2);
  const path = join(config.backupDir, first.name);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(statSync(`${path}.env`).mode & 0o777, 0o600);
  assert.match(readFileSync(`${path}.env`, "utf8"), /PUBLIC_URL='https:\/\/it'\\''s\.test'/);

  db.exec("UPDATE sources SET name = 'After' WHERE id = 'bol_agueda'");
  db.close();
  const kept = restore(path, data);
  assert.ok(existsSync(kept!));
  const name = (file: string) => {
    const d = openDb(file);
    const row = d.prepare("SELECT name FROM sources WHERE id = 'bol_agueda'").get() as {
      name: string;
    };
    d.close();
    return row.name;
  };
  assert.equal(name(join(data, "events.db")), "Before");
  assert.equal(name(kept!), "After", "the replaced database is complete");

  const again = openDb(join(data, "events.db"));
  assert.throws(() => restore(path, data), /in use/);
  const names = new Set<string>();
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 5));
    names.add(backUp(again, 2).name);
  }
  assert.equal(names.size, 3, "backups in the same second do not replace each other");
  assert.equal(listBackups().length, 2);
  assert.equal(existsSync(path) || existsSync(`${path}.env`), false);
  assert.ok(existsSync(join(config.backupDir, "holiday.db")), "other files are left alone");

  writeFileSync(join(dir, "bad.db"), "not a database");
  assert.throws(() => restore(join(dir, "bad.db"), data));
  assert.equal(name(join(data, "events.db")), "Before", "a bad file replaces nothing");
  chmodSync(config.backupDir, 0o500);
  assert.throws(() => backUp(again, 2));
  chmodSync(config.backupDir, 0o700);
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
