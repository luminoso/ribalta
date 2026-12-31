import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { getCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { LANGS, isLang, type Lang } from "../shared/i18n.ts";
import { Json } from "../shared/schemas.ts";
import { aiRoutes } from "./api/ai.ts";
import { backupRoutes } from "./api/backups.ts";
import { origin, sessionCookie, type Admin, type Timers } from "./api/http.ts";
import { publicRoutes } from "./api/public.ts";
import { ruleRoutes } from "./api/rules.ts";
import { runRoutes } from "./api/runs.ts";
import { settingRoutes } from "./api/settings.ts";
import { sessionRoutes } from "./api/sessions.ts";
import { signInRoutes } from "./api/sign-in.ts";
import { sourceRoutes } from "./api/sources.ts";
import { readSession } from "./auth.ts";
import { config } from "./env.ts";
import { healthProblem } from "./maintenance.ts";
import { renderPage } from "./public.ts";
import { siteInfo } from "./site.ts";

/** The first language on the browser's list that the site has. Browsers send them in order. */
export function browserLang(header: string | undefined): Lang {
  const listed = (header ?? "").split(",").map((l) => l.trim().slice(0, 2).toLowerCase());
  return listed.find(isLang) ?? "en";
}

/** From the cookie that src/lib/prefs.ts writes. An unreadable one means no saved choice. */
const SavedLang = Json.pipe(z.object({ lang: z.enum(LANGS) }));
const Manifest = Json.pipe(z.looseObject({}));

const NO_TIMERS: Timers = { nextReading: () => null, nextBackup: () => null, replan: () => {} };

export function createApp(db: DatabaseSync, timers: Timers = NO_TIMERS) {
  const app = new Hono();

  let warned = config.trustProxy;
  app.use(async (c, next) => {
    if (!warned && c.req.header("x-forwarded-for")) {
      warned = true;
      console.warn(
        "Requests arrive through a proxy but TRUST_PROXY is not true, so every visitor looks like one: visitor counts are wrong and failed sign-ins lock everyone out",
      );
    }
    await next();
  });

  app.use(compress());
  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'", ...(config.goatcounter ? [new URL(config.goatcounter).origin] : [])],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
      referrerPolicy: "strict-origin-when-cross-origin",
      // The app may be opened over plain HTTP on a home network; the proxy owns HSTS.
      strictTransportSecurity: false,
    }),
  );
  // Compared by host: behind a TLS proxy the server itself is reached over plain HTTP.
  const sameHost = (origin: string, c: Context) => {
    try {
      return new URL(origin).host === c.req.header("host");
    } catch {
      return false;
    }
  };
  const IMPORT = "/api/admin/backups/import";
  const small = bodyLimit({ maxSize: 100_000 });
  // A backup is large. Its own limit comes after the sign-in check, so strangers cannot use it.
  app.use("/api/*", csrf({ origin: sameHost }), (c, next) =>
    c.req.path === IMPORT ? next() : small(c, next),
  );
  app.onError((e, c) => {
    // Refused on purpose, such as a request that is too large or comes from another site.
    if (e instanceof HTTPException && e.status < 500) {
      return c.json({ error: e.message || "The request was refused" }, e.status);
    }
    console.error(e);
    return c.json({ error: "The server failed. Its log has the details" }, 500);
  });

  let problem: string | null = null;
  app.get("/healthz", (c) => {
    const now = healthProblem(db);
    // Asked every 30 seconds, so only a change is worth a line.
    if (now !== problem) console.error(now ? `unhealthy: ${now}` : "healthy again");
    problem = now;
    c.header("Cache-Control", "no-store");
    // Strangers can read this, and the reason may name a path.
    return now ? c.text("unhealthy, see the server log", 503) : c.text("ok");
  });

  app.route("/", publicRoutes(db, timers));
  // Before the admin area, whose first check turns away everybody who is not signed in.
  app.route("/", signInRoutes(db));

  const admin = new Hono<Admin>();
  admin.use(async (c, next) => {
    const session = readSession(db, sessionCookie(c));
    if (!session) return c.json({ error: "Sign in to continue" }, 401);
    c.set("who", session.who);
    c.set("session", session.id);
    c.header("Cache-Control", "no-store");
    await next();
  });
  admin.route("/", runRoutes(db, timers));
  admin.route("/", sourceRoutes(db));
  admin.route("/", ruleRoutes(db));
  admin.route("/", settingRoutes(db, timers));
  admin.route("/", backupRoutes(db, timers));
  admin.route("/", aiRoutes(db));
  admin.route("/", sessionRoutes(db));
  app.route("/api/admin", admin);
  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  // ---- The built site ----

  app.use(
    "/assets/*",
    serveStatic({
      root: "./dist",
      onFound: (_, c) => c.header("Cache-Control", "public, max-age=31536000, immutable"),
    }),
  );
  app.get("/assets/*", (c) => c.notFound());
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-cache");
    await next();
  });
  /** The address wins, then the saved choice, then the browser. */
  const pageLang = (c: Context): Lang => {
    const asked = c.req.query("lang");
    if (isLang(asked)) return asked;
    const saved = SavedLang.safeParse(getCookie(c, "prefs"));
    return saved.data?.lang ?? browserLang(c.req.header("accept-language"));
  };
  const index = (c: Context) => {
    if (!existsSync("./dist/index.html")) return c.text("Run npm run build first", 503);
    c.header("Vary", "Accept-Language, Cookie");
    const html = readFileSync("./dist/index.html", "utf8");
    return c.html(renderPage(html, db, pageLang(c), origin(c), Number(c.req.query("event"))));
  };
  app.get("/", index);
  app.get("/manifest.webmanifest", (c) => {
    const { name } = siteInfo(db);
    const file = Manifest.parse(readFileSync("./dist/manifest.webmanifest", "utf8"));
    return c.json({ ...file, name, short_name: name }, 200, {
      "Content-Type": "application/manifest+json",
    });
  });
  app.use("*", serveStatic({ root: "./dist" }));
  app.get("*", index);
  return app;
}
