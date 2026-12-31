import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { z } from "zod";
import { messageOf } from "../shared/errors.ts";
import { config, lisbonNow } from "./env.ts";
import { MIGRATIONS } from "./migrations.ts";
import { DEFAULT_SOURCES } from "./sources.ts";

export const SCHEMA_VERSION = MIGRATIONS.length;

const Version = z.object({ user_version: z.number() });
/** How many of MIGRATIONS a database has had. */
export const versionOf = (db: DatabaseSync) =>
  Version.parse(db.prepare("PRAGMA user_version").get()).user_version;

const Checked = z.object({ quick_check: z.string() });
/** "ok", or the first thing that is wrong with the file. */
export const quickCheck = (db: DatabaseSync) =>
  Checked.parse(db.prepare("PRAGMA quick_check(1)").get()).quick_check;

const Count = z.object({ n: z.number() });
/** For a question that answers with one number, called n. */
export const count = (db: DatabaseSync, sql: string, ...values: SQLInputValue[]) =>
  Count.parse(db.prepare(sql).get(...values)).n;

const DataVersion = z.object({ data_version: z.number() });
/** Writes that change nothing readers see. */
const quiet = new WeakMap<DatabaseSync, number>();
export const quietly = (db: DatabaseSync, changes: number | bigint) =>
  quiet.set(db, (quiet.get(db) ?? 0) + Number(changes));

/** SQLite only misses a change that was read before it was taken back. This corrects that one too. */
const MAX_AGE_MS = 5 * 60_000;

/**
 * Remembers what `make` gives until something is written, by this program or another one, or the
 * day changes. SQLite counts the writes itself, so nobody has to remember to clear anything. What
 * it gives is shared, so do not change it.
 */
export function remembered<T>(make: (db: DatabaseSync) => T): (db: DatabaseSync) => T {
  const kept = new WeakMap<DatabaseSync, { state: string; at: number; value: T }>();
  return (db) => {
    const { n } = Count.parse(db.prepare("SELECT total_changes() AS n").get());
    const { data_version: others } = DataVersion.parse(db.prepare("PRAGMA data_version").get());
    const state = [n - (quiet.get(db) ?? 0), others, lisbonNow().slice(0, 10)].join();
    const now = Date.now();
    const last = kept.get(db);
    if (last?.state === state && now - last.at < MAX_AGE_MS) return last.value;
    const value = make(db);
    kept.set(db, { state, at: now, value });
    return value;
  };
}

/**
 * Keeps the database as it was before an update changes it. There is one such copy at most. A second
 * try after a failed update finds it there and leaves it, because by then some of it has changed.
 */
function keepCopy(db: DatabaseSync, path: string): void {
  const copy = `${path}.before-v${SCHEMA_VERSION}`;
  if (existsSync(copy)) return;
  const part = `${copy}.part`;
  try {
    rmSync(part, { force: true });
    db.prepare("VACUUM INTO ?").run(part);
    // It holds the same keys and secrets as a backup.
    chmodSync(part, 0o600);
    renameSync(part, copy);
    for (const name of readdirSync(dirname(path))) {
      const older = name.startsWith(`${basename(path)}.before-v`) && name !== basename(copy);
      if (older) rmSync(join(dirname(path), name));
    }
    console.log(`the database before this update is kept as ${copy}`);
  } catch (e) {
    // Such as a full disk. The site should still start, and every change below is all or nothing.
    console.error(`no copy of the database was made before this update: ${messageOf(e)}`);
    rmSync(part, { force: true });
  }
}

/** `live` is the database of this server, and not one that is only looked at or imported. */
export function openDb(path: string, live = false): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const version = versionOf(db);
  if (live && version > 0 && version < SCHEMA_VERSION) keepCopy(db, path);
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec(`BEGIN; ${MIGRATIONS[v]} PRAGMA user_version = ${v + 1}; COMMIT;`);
  }
  if (count(db, "SELECT count(*) AS n FROM sources") === 0) {
    const insert = db.prepare(
      "INSERT INTO sources (id, name, url, recipe, parser, position, enabled) VALUES (?, ?, ?, ?, ?, ?, 0)",
    );
    DEFAULT_SOURCES.forEach((s, i) =>
      insert.run(s.id, s.name, s.url, JSON.stringify(s.recipe, null, 2), s.parser ?? "rules", i),
    );
  }
  return db;
}

export function openDataDb(): DatabaseSync {
  mkdirSync(config.dataDir, { recursive: true });
  mkdirSync(config.backupDir, { recursive: true });
  return openDb(join(config.dataDir, "events.db"), true);
}

export function setSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, value);
}

const Value = z.object({ value: z.string() });
export function readSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? Value.parse(row).value : null;
}

export function getSetting(db: DatabaseSync, key: string, create: () => string): string {
  const saved = readSetting(db, key);
  if (saved !== null) return saved;
  const value = create();
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(key, value);
  return value;
}
