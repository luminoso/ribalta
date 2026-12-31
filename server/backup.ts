import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { messageOf } from "../shared/errors.ts";
import type { BackupFile } from "../shared/types.ts";
import { openDb, quickCheck, SCHEMA_VERSION, versionOf } from "./db.ts";
import { config, CONTAINER_NAMES, ENV_NAMES, SERVER_TZ } from "./env.ts";
import { pack, unpack } from "./tar.ts";

/** Only files with exactly this name are ever read by name or deleted. The others are our old names. */
const NAME = /^(?:ribalta|eventos-lumi|local-events)-(\d{4}-\d{2}-\d{2}-\d{9})\.tar\.gz$/;
const stampOf = (name: string) => NAME.exec(name)?.[1] ?? "";

const README = `A backup of Ribalta.

events.db     The whole database: events, posters, sources, rules, settings and logs.
settings.env  The settings that came from .env. Copy them to the new server's .env.
backup.json   When it was made, and by which version.

To restore: Settings, Backups, "Import a file" in the admin area.
`;

export const backupsPossible = () => existsSync(config.backupDir);

export function listBackups(): BackupFile[] {
  if (!backupsPossible()) return [];
  return readdirSync(config.backupDir)
    .filter((name) => NAME.test(name))
    .sort((a, b) => stampOf(b).localeCompare(stampOf(a)))
    .map(fileInfo);
}

function fileInfo(name: string): BackupFile {
  const { size, mtime } = statSync(join(config.backupDir, name));
  return { name, size, at: mtime.toISOString() };
}

export function readBackup(name: string): Buffer | null {
  if (!NAME.test(name) || !existsSync(join(config.backupDir, name))) return null;
  return readFileSync(join(config.backupDir, name));
}

/** Refuses a damaged file, one that is not ours, and one from a newer version. */
function check(path: string): void {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const result = quickCheck(db);
    if (result !== "ok") throw new Error(result);
    for (const table of ["sources", "events", "settings"]) {
      db.prepare(`SELECT count(*) FROM ${table}`).get();
    }
  } catch (e) {
    throw new Error(`This is not a working backup (${messageOf(e)})`, { cause: e });
  } finally {
    db.close();
  }
  const again = new DatabaseSync(path, { readOnly: true });
  const version = versionOf(again);
  again.close();
  if (version > SCHEMA_VERSION) {
    throw new Error("This backup is from a newer version of Ribalta. Update this one first");
  }
}

const envFile = () =>
  ENV_NAMES.flatMap((name) => {
    const value = process.env[name];
    return value ? [`${name}='${value.replaceAll("'", "'\\''")}'\n`] : [];
  }).join("");

/** Names of the .env settings that are different here. Their values stay out of the answer. */
function envDifferences(file: string): string[] {
  const theirs = new Map(
    file.split("\n").flatMap((line): [string, string][] => {
      const [, name, value] = /^([A-Z_]+)='(.*)'$/.exec(line) ?? [];
      return name === undefined || value === undefined
        ? []
        : [[name, value.replaceAll("'\\''", "'")]];
    }),
  );
  return ENV_NAMES.filter(
    (n) =>
      (theirs.has(n) || !CONTAINER_NAMES.includes(n)) &&
      (theirs.get(n) ?? "") !== (process.env[n] ?? ""),
  );
}

/**
 * Writes one archive with everything: a consistent copy of the database, checked before it is
 * used, and the settings from the environment. Then removes all but the newest `keep`.
 */
export function backUp(db: DatabaseSync, keep: number): BackupFile {
  if (!backupsPossible()) throw new Error(`There is no folder ${config.backupDir}`);
  const now = new Date();
  // Down to the millisecond, so that two backups never share a name.
  const [day, time] = now.toLocaleString("sv-SE", { timeZone: SERVER_TZ }).split(" ");
  const stamp = `${day}-${(time ?? "").replaceAll(":", "")}${String(now.getMilliseconds()).padStart(3, "0")}`;
  const name = `ribalta-${stamp}.tar.gz`;
  const path = join(config.backupDir, name);
  const copy = `${path}.db`;
  const part = `${path}.part`;
  try {
    db.prepare("VACUUM INTO ?").run(copy);
    chmodSync(copy, 0o600);
    // Or restoring it would sign people in again who have been signed out since.
    const copied = new DatabaseSync(copy);
    copied.exec("PRAGMA secure_delete = ON; DELETE FROM admin_sessions");
    copied.close();
    check(copy);
    const archive = pack({
      "README.txt": Buffer.from(README),
      "backup.json": Buffer.from(
        `${JSON.stringify({ madeAt: now.toISOString(), version: config.version }, null, 2)}\n`,
      ),
      "settings.env": Buffer.from(envFile()),
      "events.db": readFileSync(copy),
    });
    // Private: it holds the AI key, passwords and the settings from .env.
    writeFileSync(part, archive, { mode: 0o600 });
    renameSync(part, path);
  } finally {
    rmSync(copy, { force: true });
    rmSync(part, { force: true });
  }
  for (const old of listBackups().slice(keep)) {
    rmSync(join(config.backupDir, old.name), { force: true });
  }
  return fileInfo(name);
}

/** Unpacks and checks a backup, and hands over its database as a file for as long as `use` runs. */
function open<T>(archive: Uint8Array, use: (file: string, env: string) => T): T {
  let files: Map<string, Buffer>;
  try {
    files = unpack(archive);
  } catch (e) {
    throw new Error(`This is not a backup archive (${messageOf(e)})`, { cause: e });
  }
  const data = files.get("events.db");
  if (!data) throw new Error("This archive has no events.db in it");
  const dir = mkdtempSync(join(tmpdir(), "ribalta-"));
  try {
    const file = join(dir, "events.db");
    writeFileSync(file, data, { mode: 0o600 });
    check(file);
    return use(file, files.get("settings.env")?.toString() ?? "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Replaces everything in the open database with a backup, in one step: either all of it or
 * nothing. Only who is signed in stays. Returns the names of the .env settings that differ, which
 * only the admin can change.
 */
export function importBackup(db: DatabaseSync, archive: Uint8Array, before: () => void): string[] {
  return open(archive, (file, env) => {
    // A backup from an older version gets the tables and columns added since.
    openDb(file).close();
    before();
    const names = (sql: string) =>
      db
        .prepare(sql)
        .all()
        .map((row) => String(row.name));
    const tables = names(
      "SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'admin_sessions'",
    );
    // Neither of these is allowed inside a transaction.
    db.prepare("ATTACH ? AS backup").run(file);
    db.exec("PRAGMA foreign_keys = OFF");
    try {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const table of tables) {
          const columns = names(`PRAGMA main.table_info(${table})`)
            .map((name) => `"${name}"`)
            .join(", ");
          db.exec(`DELETE FROM main.${table};
            INSERT INTO main.${table} (${columns}) SELECT ${columns} FROM backup.${table};`);
        }
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    } finally {
      db.exec("PRAGMA foreign_keys = ON; DETACH backup");
    }
    return envDifferences(env);
  });
}

/**
 * The same from the command line, for when the site does not start. The server must be stopped.
 * Keeps the database that was there.
 */
export function restore(path: string, dataDir: string): string | null {
  return open(readFileSync(path), (file) => {
    const live = join(dataDir, "events.db");
    let kept: string | null = null;
    if (existsSync(live)) {
      const db = new DatabaseSync(live);
      try {
        // Folds the write-ahead log into the file, so that the file alone is complete. SQLite
        // refuses this while another program has the database open.
        db.exec("PRAGMA journal_mode = DELETE");
      } catch (e) {
        // A damaged database is a good reason to restore, one in use is not.
        if (/locked|busy/i.test(messageOf(e))) {
          throw new Error("The database is in use. Stop the server first", { cause: e });
        }
      } finally {
        db.close();
      }
      kept = `${live}.before-restore`;
      renameSync(live, kept);
    }
    for (const suffix of ["-wal", "-shm"]) rmSync(live + suffix, { force: true });
    writeFileSync(live, readFileSync(file));
    return kept;
  });
}
