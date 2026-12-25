import type { DatabaseSync } from "node:sqlite";
import type { AdminAction } from "../shared/types.ts";

/** Guessing passwords must not fill the disk or push out the log of real changes. */
const KEEP_REFUSED = 500;
const KEEP_DAYS = 365;

/** Records what somebody did in the admin area. Never put a password or a key in `what`. */
export function logAdmin(db: DatabaseSync, entry: Omit<AdminAction, "id" | "at">): void {
  db.prepare(
    "INSERT INTO admin_log (at, who, ip, type, failed, what) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(
    new Date().toISOString(),
    entry.who,
    entry.ip,
    entry.type,
    entry.failed ? 1 : 0,
    entry.what,
  );
  db.prepare("DELETE FROM admin_log WHERE at < date('now', ?)").run(`-${KEEP_DAYS} days`);
  db.prepare(
    `DELETE FROM admin_log WHERE type = 'sign-in' AND failed AND id NOT IN
       (SELECT id FROM admin_log WHERE type = 'sign-in' AND failed ORDER BY id DESC LIMIT ?)`,
  ).run(KEEP_REFUSED);
}

/** The newest first, older than `before`. */
export function adminLog(
  db: DatabaseSync,
  types: readonly AdminAction["type"][],
  before: string,
  limit: number,
): AdminAction[] {
  const rows = db
    .prepare(
      `SELECT id, at, who, ip, type, failed, what FROM admin_log
       WHERE at < ? AND type IN (SELECT value FROM json_each(?)) ORDER BY at DESC, id DESC LIMIT ?`,
    )
    .all(before, JSON.stringify(types), limit) as unknown as (Omit<AdminAction, "failed"> & {
    failed: number;
  })[];
  return rows.map((r) => ({ ...r, failed: r.failed === 1 }));
}
