import type { DatabaseSync } from "node:sqlite";
import type { AdminAction } from "../shared/types.ts";

/** Guessing passwords must not fill the disk or push out the log of real changes. */
const KEEP_REFUSED = 500;
const KEEP_DAYS = 365;

/** Records what somebody did in the admin area. Never put a password or a key in `what`. */
export function logAdmin(db: DatabaseSync, entry: Omit<AdminAction, "id" | "at">): void {
  db.prepare("INSERT INTO admin_log (at, who, ip, kind, what) VALUES (?, ?, ?, ?, ?)").run(
    new Date().toISOString(),
    entry.who,
    entry.ip,
    entry.kind,
    entry.what,
  );
  db.prepare("DELETE FROM admin_log WHERE at < date('now', ?)").run(`-${KEEP_DAYS} days`);
  db.prepare(
    `DELETE FROM admin_log WHERE kind = 'refused' AND id NOT IN
       (SELECT id FROM admin_log WHERE kind = 'refused' ORDER BY id DESC LIMIT ?)`,
  ).run(KEEP_REFUSED);
}

export function adminLog(db: DatabaseSync, limit: number): AdminAction[] {
  return db
    .prepare("SELECT id, at, who, ip, kind, what FROM admin_log ORDER BY id DESC LIMIT ?")
    .all(limit) as unknown as AdminAction[];
}
