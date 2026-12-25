import {
  chmodSync,
  copyFileSync,
  existsSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BackupFile } from "../shared/types.ts";
import { config, ENV_NAMES, lisbonNow, TZ } from "./env.ts";

/** Only files with exactly this name are ever deleted. */
const NAME = /^local-events-\d{4}-\d{2}-\d{2}-\d{6}(\d{3})?\.db$/;

export const backupsPossible = () => existsSync(config.backupDir);

export function listBackups(): BackupFile[] {
  if (!backupsPossible()) return [];
  return readdirSync(config.backupDir)
    .filter((name) => NAME.test(name))
    .sort()
    .reverse()
    .map((name) => {
      const { size, mtime } = statSync(join(config.backupDir, name));
      return { name, size, at: mtime.toISOString() };
    });
}

function check(path: string): void {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const { quick_check: result } = db.prepare("PRAGMA quick_check").get() as {
      quick_check: string;
    };
    if (result !== "ok") throw new Error(`the file is damaged: ${result}`);
    db.prepare("SELECT count(*) FROM sources").get();
  } finally {
    db.close();
  }
}

/** The settings that come from the environment, in the format of an .env file. */
const envFile = () =>
  ENV_NAMES.flatMap((name) => {
    const value = process.env[name];
    return value ? [`${name}='${value.replaceAll("'", "'\\''")}'\n`] : [];
  }).join("");

/**
 * Writes one consistent copy of the database, checked before it gets its final name, and the
 * environment next to it. Then removes all but the newest `keep`.
 */
export function backUp(db: DatabaseSync, keep: number): BackupFile {
  if (!backupsPossible()) throw new Error(`There is no folder ${config.backupDir}`);
  const now = new Date();
  // Down to the millisecond, so that two backups never share a name.
  const time = now.toLocaleTimeString("sv-SE", { timeZone: TZ }).replaceAll(":", "");
  const stamp = `${lisbonNow(now).slice(0, 10)}-${time}${String(now.getMilliseconds()).padStart(3, "0")}`;
  const path = join(config.backupDir, `local-events-${stamp}.db`);
  const part = `${path}.part`;
  try {
    rmSync(part, { force: true });
    db.prepare("VACUUM INTO ?").run(part);
    // It holds the AI key and the secrets that sign sessions.
    chmodSync(part, 0o600);
    check(part);
    writeFileSync(`${path}.env`, envFile(), { mode: 0o600 });
    renameSync(part, path);
  } catch (e) {
    rmSync(part, { force: true });
    throw e;
  }
  for (const old of listBackups().slice(keep)) {
    rmSync(join(config.backupDir, old.name), { force: true });
    rmSync(join(config.backupDir, `${old.name}.env`), { force: true });
  }
  return listBackups().find((b) => b.name === basename(path))!;
}

/** Puts a backup in place of the database. The server must be stopped. Keeps the old one. */
export function restore(file: string, dataDir: string): string | null {
  check(file);
  const live = join(dataDir, "events.db");
  let kept: string | null = null;
  if (existsSync(live)) {
    const db = new DatabaseSync(live);
    try {
      // Folds the write-ahead log into the file, so that the file alone is complete. SQLite
      // refuses this while another program has the database open.
      db.exec("PRAGMA journal_mode = DELETE");
    } catch {
      throw new Error("The database is in use. Stop the server first");
    } finally {
      db.close();
    }
    kept = `${live}.before-restore`;
    renameSync(live, kept);
  }
  for (const suffix of ["-wal", "-shm"]) rmSync(live + suffix, { force: true });
  copyFileSync(file, live);
  return kept;
}
