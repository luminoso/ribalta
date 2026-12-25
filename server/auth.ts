import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { config } from "./env.ts";
import { getSetting } from "./db.ts";

const SESSION_MS = 30 * 86_400_000;
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60_000;

const sha = (s: string) => createHash("sha256").update(s).digest();
const failures = new Map<string, { count: number; until: number }>();

/** The password is part of the signing key, so changing it signs everyone out. */
function sign(db: DatabaseSync, expires: string): string {
  const secret = getSetting(db, "session_secret", () => randomBytes(32).toString("hex"));
  return createHmac("sha256", secret + config.adminPassword)
    .update(expires)
    .digest("hex");
}

export function login(ip: string, password: string): "ok" | "wrong" | "locked" {
  const now = Date.now();
  for (const [key, f] of failures) if (f.until < now) failures.delete(key);
  const entry = failures.get(ip);
  if (entry && entry.count >= MAX_FAILURES) return "locked";
  if (config.adminPassword && timingSafeEqual(sha(password), sha(config.adminPassword))) {
    failures.delete(ip);
    return "ok";
  }
  failures.set(ip, { count: (entry?.count ?? 0) + 1, until: now + WINDOW_MS });
  return "wrong";
}

export function createSession(db: DatabaseSync): { value: string; maxAge: number } {
  const expires = String(Date.now() + SESSION_MS);
  return { value: `${expires}.${sign(db, expires)}`, maxAge: SESSION_MS / 1000 };
}

export function isValidSession(db: DatabaseSync, value: string | undefined): boolean {
  if (!config.adminPassword || !value) return false;
  const [expires = "", mac = ""] = value.split(".");
  return Number(expires) > Date.now() && timingSafeEqual(sha(mac), sha(sign(db, expires)));
}
