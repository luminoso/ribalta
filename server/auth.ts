import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { config } from "./env.ts";
import { getSetting, readSetting, setSetting } from "./db.ts";

const Method = z.enum(["password", "oidc"]);
type Method = z.infer<typeof Method>;

/** Sign-in through Authelia is one click, so those sessions can be short. */
const SESSION_MS: Record<Method, number> = { password: 30 * 86_400_000, oidc: 86_400_000 };

const sha = (s: string) => createHash("sha256").update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

// ---- The password ----

/** Where the generated password is kept, as a salted hash. ADMIN_PASSWORD wins over it. */
const PASSWORD_KEY = "admin_password";
const scrypt = (password: string, salt: string) => scryptSync(password, salt, 32).toString("hex");

/** No characters that look alike, because people type this from a terminal. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

/** Makes a new password, keeps only its hash, and returns it so it can be shown once. */
export function newPassword(db: DatabaseSync): string {
  const group = () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
  const password = Array.from({ length: 4 }, group).join("-");
  const salt = randomBytes(16).toString("hex");
  setSetting(db, PASSWORD_KEY, `${salt}.${scrypt(password, salt)}`);
  return password;
}

function isPassword(db: DatabaseSync, password: string): boolean {
  if (config.adminPassword) return same(password, config.adminPassword);
  const [salt, hash] = readSetting(db, PASSWORD_KEY)?.split(".") ?? [];
  return salt !== undefined && hash !== undefined && same(scrypt(password, salt), hash);
}

export const methods = (db: DatabaseSync) => ({
  password:
    config.passwordLogin && (config.adminPassword !== "" || readSetting(db, PASSWORD_KEY) !== null),
  oidc: config.oidc !== null,
});

// ---- Sessions ----

const SECRET_KEY = "session_secret";
/** The way into this server. An imported backup does not replace these. */
export const OWN_SETTINGS = [PASSWORD_KEY, SECRET_KEY];

const hashes = new Map<string, string>();
/**
 * A hash of what lets people in this way. Each session keeps the one it was opened with, so changing
 * the password, or who may sign in through the provider, signs out everyone who got in the old way.
 * It is slow to compute, because a password could be guessed from it, so it is remembered.
 */
function dependsOn(db: DatabaseSync, method: Method): string {
  const secret = getSetting(db, SECRET_KEY, () => randomBytes(32).toString("hex"));
  const depends = JSON.stringify(
    method === "password"
      ? [method, config.adminPassword || readSetting(db, PASSWORD_KEY)]
      : [
          method,
          config.oidc?.issuer,
          config.oidc?.clientId,
          config.oidc?.users,
          config.oidc?.groups,
        ],
  );
  const key = secret + depends;
  const hash = hashes.get(key) ?? scrypt(depends, secret);
  hashes.set(key, hash);
  return hash;
}

const BROWSERS: [RegExp, string][] = [
  // Most of them also say Chrome and Safari, so those come last.
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/(Firefox|FxiOS)\//, "Firefox"],
  [/(Chrome|CriOS)\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X/, "macOS"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];
/** "Firefox on Linux", from what the browser says about itself. */
export function deviceName(userAgent: string): string {
  const find = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = find(SYSTEMS);
  return (find(BROWSERS) ?? "Unknown browser") + (system ? ` on ${system}` : "");
}

export function createSession(
  db: DatabaseSync,
  method: Method,
  who: string,
  { ip = "unknown", userAgent = "" } = {},
) {
  const value = randomBytes(32).toString("base64url");
  const now = Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  db.prepare("DELETE FROM admin_sessions WHERE until <= ?").run(iso(now));
  db.prepare(
    `INSERT INTO admin_sessions (id, who, method, depends, device, ip, at, until)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    idOf(value),
    who,
    method,
    dependsOn(db, method),
    deviceName(userAgent),
    ip,
    iso(now),
    iso(now + SESSION_MS[method]),
  );
  return { value, maxAge: SESSION_MS[method] / 1000 };
}
const idOf = (value: string) => sha(value).toString("hex");

const SessionRows = z.array(
  z.object({
    id: z.string(),
    who: z.string(),
    method: Method,
    depends: z.string(),
    device: z.string(),
    ip: z.string(),
    at: z.string(),
    until: z.string(),
  }),
);
/** Every session that still works, the newest first. */
export function sessions(db: DatabaseSync) {
  const open = methods(db);
  return SessionRows.parse(
    db
      .prepare("SELECT * FROM admin_sessions WHERE until > ? ORDER BY at DESC")
      .all(new Date().toISOString()),
  ).filter((s) => open[s.method] && s.depends === dependsOn(db, s.method));
}

/** The session this cookie belongs to, or null when it is not valid (any more). */
export function readSession(db: DatabaseSync, value: string | undefined) {
  const id = idOf(value ?? "");
  return sessions(db).find((s) => s.id === id) ?? null;
}

export const endSession = (db: DatabaseSync, id: string) =>
  db.prepare("DELETE FROM admin_sessions WHERE id = ?").run(id);
export const endAllSessions = (db: DatabaseSync) => db.exec("DELETE FROM admin_sessions");

// ---- Guessing passwords ----

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const DAY_MS = 86_400_000;
const MAX_WAITING = 20;

interface History {
  failures: number;
  locks: number;
  lockedUntil: number;
  last: number;
}
const records = new Map<string, History>();

/** One home or server usually owns a whole IPv6 /64, so its addresses count as one. */
export function network(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4) return v4;
  if (!ip.includes(":")) return ip;
  const [head = "", tail] = ip.replace(/%.*$/, "").toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  return [...left, ...Array<string>(zeros).fill("0"), ...right]
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":");
}

let line: Promise<unknown> = Promise.resolve();
let waiting = 0;

/** `tried` is false when the address was locked already and the password was not looked at. */
export type Attempt = { ok: true } | { ok: false; tried: boolean; retryAfter: number | null };

/**
 * Checks a password. Five wrong ones lock the address for 15 minutes, and each further lock lasts
 * twice as long, up to a day. Attempts are taken one at a time with a pause after a wrong one, so
 * many addresses together are no faster than one.
 */
export async function tryPassword(
  db: DatabaseSync,
  ip: string,
  password: string,
): Promise<Attempt> {
  const key = network(ip);
  const locked = () => {
    const left = (records.get(key)?.lockedUntil ?? 0) - Date.now();
    return left > 0 ? Math.ceil(left / 1000) : null;
  };
  const before = locked();
  if (before) return { ok: false, tried: false, retryAfter: before };
  if (waiting >= MAX_WAITING) return { ok: false, tried: false, retryAfter: 60 };

  waiting++;
  const turn = line.then(async (): Promise<Attempt> => {
    const left = locked();
    if (left) return { ok: false, tried: false, retryAfter: left };
    if (methods(db).password && isPassword(db, password)) {
      records.delete(key);
      return { ok: true };
    }
    const now = Date.now();
    for (const [k, r] of records) {
      if (now - r.last > DAY_MS && r.lockedUntil < now) records.delete(k);
    }
    const r = records.get(key) ?? { failures: 0, locks: 0, lockedUntil: 0, last: 0 };
    r.last = now;
    if (++r.failures >= MAX_FAILURES) {
      r.lockedUntil = now + Math.min(LOCK_MS * 2 ** r.locks, DAY_MS);
      r.locks++;
      r.failures = 0;
    }
    records.set(key, r);
    // Kept in this form so fail2ban or CrowdSec can read it.
    console.warn(`failed sign-in from ${ip}${r.lockedUntil > now ? ", address locked" : ""}`);
    await new Promise((done) => setTimeout(done, config.signInPauseMs));
    return { ok: false, tried: true, retryAfter: locked() };
  });
  line = turn.catch(() => {});
  try {
    return await turn;
  } finally {
    waiting--;
  }
}
