import { accessSync, constants, statfsSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { messageOf } from "../shared/errors.ts";
import { addDays } from "./scrape/dates.ts";
import { lisbonNow } from "./env.ts";
import { logAdmin } from "./audit.ts";
import { quickCheck, setSetting } from "./db.ts";

const KEEP_DAYS = 365;
const MIN_FREE_BYTES = 50_000_000;
export const LAST_UPKEEP = "last_upkeep";

const DatabaseFile = z.object({ file: z.string() });

/** Why the site cannot do its work, or null when it can. Fast enough to be asked every second. */
export function healthProblem(db: DatabaseSync): string | null {
  try {
    for (const table of ["events", "sources", "settings"]) {
      db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get();
    }
    const { file } = DatabaseFile.parse(db.prepare("PRAGMA database_list").get());
    // Only a database in memory has no file.
    if (!file) return null;
    accessSync(file, constants.W_OK);
    // SQLite makes its log files next to the database.
    accessSync(dirname(file), constants.W_OK);
    const { bavail, bsize } = statfsSync(dirname(file));
    if (bavail * bsize < MIN_FREE_BYTES) return "the disk is almost full";
    return null;
  } catch (e) {
    return messageOf(e);
  }
}

/**
 * The nightly round: checks the whole database, then deletes what is older than a year. There is
 * no VACUUM. SQLite reuses the space, and a VACUUM would stop the site while it copies everything.
 */
export function upkeep(db: DatabaseSync, today = lisbonNow().slice(0, 10)): void {
  const log = (what: string, failed: boolean) =>
    logAdmin(db, { who: "Timer", ip: "local", type: "database", failed, what });
  try {
    const result = quickCheck(db);
    // Changing a damaged file could make it worse.
    if (result !== "ok") throw new Error(`it is damaged: ${result}. Restore a backup`);
    const limit = addDays(today, -KEEP_DAYS);
    const remove = (sql: string) => Number(db.prepare(sql).run(limit).changes);
    db.exec("BEGIN");
    try {
      const removed = [
        [remove("DELETE FROM events WHERE last_date < ?"), "past events"],
        [remove("DELETE FROM runs WHERE started_at < ? AND status != 'running'"), "readings"],
        [remove("DELETE FROM visits WHERE day < ?"), "visit counts"],
        [remove("DELETE FROM known_names WHERE checked_at < ?"), "names from Wikipedia"],
      ] as const;
      const parts = removed.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`);
      if (parts.length) log(`Deleted what was older than a year: ${parts.join(", ")}`, false);
      setSetting(db, LAST_UPKEEP, new Date().toISOString());
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    // Refreshes what SQLite knows about the tables, so it keeps choosing good indexes.
    db.exec("PRAGMA optimize");
  } catch (e) {
    const what = `The database check failed: ${messageOf(e)}`;
    console.error(what);
    try {
      log(what, true);
    } catch {
      // A database that cannot be written cannot hold this line either. The server log has it.
    }
  }
}
