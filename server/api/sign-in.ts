import type { DatabaseSync } from "node:sqlite";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { messageOf } from "../../shared/errors.ts";
import { createSession, endSession, methods, readSession, tryPassword } from "../auth.ts";
import { SERVER_TZ, config } from "../env.ts";
import { NotAllowed, finishSignIn, startSignIn, type Flow } from "../oidc.ts";
import {
  body,
  clientIp,
  isHttps,
  log,
  sendSession,
  SESSION_COOKIE,
  sessionCookie,
} from "./http.ts";

const FlowCookie = z.object({ state: z.string(), nonce: z.string(), verifier: z.string() });
function parseFlow(cookie: string | undefined): Flow | null {
  try {
    return FlowCookie.parse(JSON.parse(cookie ?? ""));
  } catch {
    return null;
  }
}

const SignInError = z.object({
  error_description: z.string().optional().catch(undefined),
  cause: z.object({ message: z.string() }).optional().catch(undefined),
});
/** The library puts the useful part in the cause. */
function describeError(e: unknown): string {
  const more = SignInError.safeParse(e).data;
  return [messageOf(e), more?.error_description, more?.cause?.message].filter(Boolean).join(": ");
}

export function signInRoutes(db: DatabaseSync) {
  const app = new Hono();

  const signIn = (c: Context, method: "password" | "oidc", who: string) => {
    const from = { ip: clientIp(c), userAgent: c.req.header("user-agent") };
    sendSession(c, createSession(db, method, who, from));
    // Quoted, so a strange user name cannot fake a log line.
    console.log(`signed in: ${JSON.stringify(who)} by ${method} from ${clientIp(c)}`);
    const way = method === "password" ? "the password" : (config.oidc?.name ?? "the provider");
    log(db, c, who, "sign-in", `Signed in with ${way}`);
  };

  app.get("/api/admin/session", (c) => {
    c.header("Cache-Control", "no-store");
    const session = readSession(db, sessionCookie(c));
    return c.json({
      signedIn: session !== null,
      who: session?.who ?? null,
      password: methods(db).password,
      provider: config.oidc?.name ?? null,
      timeZone: SERVER_TZ,
      version: config.version,
    });
  });
  app.post("/api/admin/login", async (c) => {
    if (!methods(db).password) return c.json({ error: "Signing in with a password is off" }, 403);
    const { data } = await body(c, z.object({ password: z.string().max(500) }));
    const attempt = await tryPassword(db, clientIp(c), data?.password ?? "");
    if (attempt.ok) {
      signIn(c, "password", "admin");
      return c.json({ ok: true });
    }
    if (attempt.tried) {
      log(
        db,
        c,
        null,
        "sign-in",
        `Wrong password${attempt.retryAfter ? ", address locked" : ""}`,
        true,
      );
    }
    if (attempt.retryAfter === null) return c.json({ error: "Wrong password" }, 401);
    c.header("Retry-After", String(attempt.retryAfter));
    const minutes = Math.ceil(attempt.retryAfter / 60);
    return c.json({ error: `Too many attempts. Try again in ${minutes} min` }, 429);
  });

  const FLOW_COOKIE = "admin_oidc";
  const FLOW_PATH = "/api/admin/oidc";
  app.get("/api/admin/oidc/start", async (c) => {
    if (!config.oidc) return c.redirect("/admin");
    try {
      const { url, flow } = await startSignIn();
      setCookie(c, FLOW_COOKIE, JSON.stringify(flow), {
        httpOnly: true,
        // Lax, because the provider sends the browser back from another site.
        sameSite: "Lax",
        path: FLOW_PATH,
        maxAge: 600,
        secure: isHttps(c),
      });
      return c.redirect(url.href);
    } catch (e) {
      console.error(`${config.oidc.name} could not be reached: ${describeError(e)}`);
      return c.redirect("/admin?signin=unreachable");
    }
  });
  app.get("/api/admin/oidc/callback", async (c) => {
    if (!config.oidc) return c.redirect("/admin");
    const saved = getCookie(c, FLOW_COOKIE);
    deleteCookie(c, FLOW_COOKIE, { path: FLOW_PATH });
    const flow = parseFlow(saved);
    // Without our own cookie this browser never asked to sign in here.
    if (!flow || c.req.query("state") !== flow.state) return c.redirect("/admin?signin=expired");
    try {
      signIn(c, "oidc", await finishSignIn(new URL(c.req.url).search, flow));
      return c.redirect("/admin");
    } catch (e) {
      if (e instanceof NotAllowed) {
        console.warn(`refused sign-in: ${JSON.stringify(e.message)} from ${clientIp(c)}`);
        log(db, c, e.message, "sign-in", `Not on the list of admins (${config.oidc.name})`, true);
        return c.redirect("/admin?signin=refused");
      }
      console.error(`sign-in through ${config.oidc.name} failed: ${describeError(e)}`);
      return c.redirect("/admin?signin=failed");
    }
  });
  app.post("/api/admin/logout", (c) => {
    const session = readSession(db, sessionCookie(c));
    if (session) {
      endSession(db, session.id);
      log(db, c, session.who, "sign-in", "Signed out");
    }
    deleteCookie(c, SESSION_COOKIE, { path: "/api/admin" });
    return c.json({ ok: true });
  });
  return app;
}
