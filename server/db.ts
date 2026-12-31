import { chmodSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./env.ts";
import { MIGRATIONS } from "./migrations.ts";
import { DEFAULT_SOURCES } from "./sources.ts";

export const SCHEMA_VERSION = MIGRATIONS.length;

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
    console.error(`no copy of the database was made before this update: ${(e as Error).message}`);
    rmSync(part, { force: true });
  }
}

/** `live` is the database of this server, and not one that is only looked at or imported. */
export function openDb(path: string, live = false): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  if (live && row.user_version > 0 && row.user_version < SCHEMA_VERSION) keepCopy(db, path);
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    db.exec(`BEGIN; ${MIGRATIONS[v]} PRAGMA user_version = ${v + 1}; COMMIT;`);
  }
  const count = db.prepare("SELECT count(*) AS n FROM sources").get() as { n: number };
  if (count.n === 0) {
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

export function readSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    { value: string } | undefined;
  return row?.value ?? null;
}

export function getSetting(db: DatabaseSync, key: string, create: () => string): string {
  const saved = readSetting(db, key);
  if (saved !== null) return saved;
  const value = create();
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(key, value);
  return value;
}
