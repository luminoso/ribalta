import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openDb, SCHEMA_VERSION, setSetting } from "../server/db.ts";
import { MIGRATIONS } from "../server/migrations.ts";

const RELEASED = [
  "b1de6d26aee3",
  "0f23265128c4",
  "e1eff13f8800",
  "9353895ea7b2",
  "25afebd82ba3",
  "55d8af4c9a1a",
  "c64e95df120a",
  "1dd2fc14bc85",
  "26c32f2cbfc6",
  "2c571421c3ae",
  "322b0904213a",
  "e8af69d2c435",
  "d779fe57bcab",
  "b693aeeed2c2",
];

test("a released migration never changes", () => {
  const found = MIGRATIONS.map((sql) =>
    createHash("sha256").update(sql).digest("hex").slice(0, 12),
  );
  // Add the last value printed here when you append one.
  assert.deepEqual(found, RELEASED);
});

test("an update keeps the database as it was, once, and drops the copy of the one before", () => {
  const dir = mkdtempSync(join(tmpdir(), "le-"));
  const path = join(dir, "events.db");
  const undoLast = `DROP TABLE admin_sessions; PRAGMA user_version = ${SCHEMA_VERSION - 1}`;
  const copies = () => readdirSync(dir).filter((name) => name.includes("before"));
  openDb(path, true).close();
  assert.deepEqual(copies(), [], "a new database has nothing to keep");

  const old = openDb(path);
  setSetting(old, "mark", "before the update");
  old.exec(undoLast);
  old.close();
  writeFileSync(`${path}.before-v3`, "");
  openDb(path).close();
  assert.deepEqual(copies(), ["events.db.before-v3"], "an import or a check keeps nothing");

  const again = new DatabaseSync(path);
  again.exec(undoLast);
  again.close();
  const db = openDb(path, true);
  const name = `events.db.before-v${SCHEMA_VERSION}`;
  assert.deepEqual(copies(), [name]);
  assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600);
  const kept = new DatabaseSync(join(dir, name), { readOnly: true });
  assert.deepEqual(
    { ...kept.prepare("PRAGMA user_version").get() },
    { user_version: SCHEMA_VERSION - 1 },
  );
  assert.deepEqual(
    { ...kept.prepare("SELECT value FROM settings WHERE key = 'mark'").get() },
    {
      value: "before the update",
    },
  );
  kept.close();

  // Trying again after a failure must not replace it with a half-updated one.
  setSetting(db, "mark", "changed since");
  db.exec(undoLast);
  db.close();
  const { mtimeMs } = statSync(join(dir, name));
  openDb(path, true).close();
  assert.equal(statSync(join(dir, name)).mtimeMs, mtimeMs);
});
