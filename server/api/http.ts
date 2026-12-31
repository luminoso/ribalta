import type { DatabaseSync } from "node:sqlite";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { AdminAction } from "../../shared/types.ts";
import { logAdmin } from "../audit.ts";
import { createSession } from "../auth.ts";
import { config } from "../env.ts";

// What the route files share.

export const SESSION_COOKIE = "admin_session";
export const sessionCookie = (c: Context) => getCookie(c, SESSION_COOKIE);

/** Who is signed in, and the id of their session. createApp sets both before any admin route runs. */
export interface Admin {
  Variables: { who: string; session: string };
}
export type AdminContext = Context<Admin>;

export interface Timers {
  nextReading: () => Date | null;
  nextBackup: () => Date | null;
  replan: () => void;
}

export const clientIp = (c: Context) =>
  (config.trustProxy && c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim()) ||
  getConnInfo(c).remote.address?.replace(/^::ffff:/, "") ||
  "unknown";

export const origin = (c: Context) => {
  if (config.publicUrl) return config.publicUrl;
  const u = new URL(c.req.url);
  if (config.trustProxy) {
    const proto = c.req.header("x-forwarded-proto");
    if (proto === "https") u.protocol = "https:";
  }
  return u.origin;
};

export const isHttps = (c: Context) =>
  // Taken from the proxy even when it is not trusted: a false claim only hurts its sender.
  new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";

export const sendSession = (c: Context, { value, maxAge }: ReturnType<typeof createSession>) =>
  setCookie(c, SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: "Strict",
    path: "/api/admin",
    maxAge,
    secure: isHttps(c),
  });

/** The body of a request in the form it should have, or a sentence that says what is wrong. */
export const body = async <T extends z.ZodType>(c: Context, schema: T) => {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  return parsed.success
    ? { data: parsed.data, error: null }
    : { data: null, error: parsed.error.issues[0]?.message ?? "Invalid request" };
};

export const httpUrl = z.url({ protocol: /^https?$/ }).max(2000);

type ActionType = AdminAction["type"];
/** Writes a line in the activity log. */
export const log = (
  db: DatabaseSync,
  c: Context,
  who: string | null,
  type: ActionType,
  what: string,
  failed = false,
) => logAdmin(db, { who, ip: clientIp(c), type, what, failed });
/** The same, by whoever is signed in. */
export const recorder =
  (db: DatabaseSync) =>
  (c: AdminContext, type: ActionType, what: string, failed = false) =>
    log(db, c, c.get("who"), type, what, failed);
