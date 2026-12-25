import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import type {
  AdminStats,
  EventsResponse,
  PreviewResult,
  Run,
  RunSource,
  SourceRow,
} from "../shared/types.ts";
import { createSession, methods, readSession, tryPassword } from "./auth.ts";
import { describeEvents } from "./describe.ts";
import { config, lisbonNow } from "./env.ts";
import { MAX_MISSES, upcomingEvents } from "./events.ts";
import { finishSignIn, NotAllowed, startSignIn, type Flow } from "./oidc.ts";
import { isPushService, sendTest, Subscription, vapid } from "./push.ts";
import { listModels, parseWithAi, publicAiSettings, saveAiSettings, slug } from "./scrape/ai.ts";
import { addDays } from "./scrape/dates.ts";
import { fetchPage } from "./scrape/fetch.ts";
import { parseListing, Recipe } from "./scrape/recipe.ts";
import { isRunning, startRun, type SourceRecord } from "./scrape/run.ts";
import { DEFAULT_SOURCES } from "./sources.ts";
import { isLang, type Lang } from "../shared/i18n.ts";
import { atomFeed, publicStatus, renderPage } from "./public.ts";

const SESSION_COOKIE = "admin_session";
const BOTS = /bot|crawl|spider|slurp|preview|headless|curl|wget|python|monitor/i;

const httpUrl = z.url({ protocol: /^https?$/ }).max(2000);
const recipeText = z
  .string()
  .max(20_000)
  .transform((text, ctx) => {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (e) {
      ctx.addIssue({
        code: "custom",
        message: `The rules are not valid JSON: ${(e as Error).message}`,
      });
      return z.NEVER;
    }
    const parsed = Recipe.safeParse(json);
    if (parsed.success) return text;
    const issue = parsed.error.issues[0]!;
    ctx.addIssue({
      code: "custom",
      message: `Rules: ${issue.path.join(".") || "root"} ${issue.message}`,
    });
    return z.NEVER;
  });
const SourceInput = z.object({
  name: z.string().trim().min(1, "Give the source a name").max(120),
  url: httpUrl,
  enabled: z.boolean(),
  fetchMode: z.enum(["auto", "direct", "byparr"]),
  parser: z.enum(["rules", "ai"]),
  recipe: recipeText,
  aiHint: z.string().max(2000),
});

const FlowCookie = z.object({ state: z.string(), nonce: z.string(), verifier: z.string() });
function parseFlow(cookie: string | undefined): Flow | null {
  try {
    return FlowCookie.parse(JSON.parse(cookie ?? ""));
  } catch {
    return null;
  }
}

/** The library puts the useful part in the cause. */
function describeError(e: unknown): string {
  const error = e as Error & { error_description?: string; cause?: { message?: string } };
  return [error.message, error.error_description, error.cause?.message].filter(Boolean).join(": ");
}

export function createApp(db: DatabaseSync, nextRun: () => Date | null) {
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

  const clientIp = (c: Context) =>
    (config.trustProxy && c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim()) ||
    getConnInfo(c).remote.address ||
    "unknown";

  const origin = (c: Context) => {
    if (config.publicUrl) return config.publicUrl;
    const u = new URL(c.req.url);
    if (config.trustProxy) {
      const proto = c.req.header("x-forwarded-proto");
      if (proto === "https") u.protocol = "https:";
    }
    return u.origin;
  };

  app.use(compress());
  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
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
  app.use("/api/*", csrf({ origin: sameHost }), bodyLimit({ maxSize: 100_000 }));
  app.onError((e, c) => {
    console.error(e);
    return c.json({ error: "The server failed. Its log has the details" }, 500);
  });

  const body = async <T extends z.ZodType>(c: Context, schema: T) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    return parsed.success
      ? { data: parsed.data as z.infer<T>, error: null }
      : { data: null, error: parsed.error.issues[0]?.message ?? "Invalid request" };
  };

  app.get("/healthz", (c) => {
    db.prepare("SELECT 1").get();
    return c.text("ok");
  });

  // ---- Public ----

  app.get("/api/events", (c) => {
    const last = db
      .prepare(
        "SELECT max(finished_at) AS at FROM runs WHERE status IN ('ok', 'partial') AND only_source IS NULL",
      )
      .get() as { at: string | null };
    c.header("Cache-Control", "no-cache");
    return c.json({
      events: upcomingEvents(db),
      updatedAt: last.at,
      area: config.area,
      version: config.version,
    } satisfies EventsResponse);
  });

  app.get("/api/status", (c) => {
    c.header("Cache-Control", "no-cache");
    return c.json(publicStatus(db, nextRun(), isRunning()));
  });
  app.get("/posters/:id", (c) => {
    const poster = db
      .prepare("SELECT type, data FROM posters WHERE event_id = ?")
      .get(Number(c.req.param("id")) || 0) as
      { type: string; data: Uint8Array<ArrayBuffer> } | undefined;
    if (!poster) return c.notFound();
    c.header("Content-Type", poster.type);
    // The address changes with the picture.
    c.header("Cache-Control", "public, max-age=2592000, immutable");
    return c.body(poster.data);
  });
  app.get("/feed.xml", (c) => {
    c.header("Content-Type", "application/atom+xml; charset=utf-8");
    return c.body(atomFeed(db, origin(c), c.req.query("lang") === "pt" ? "pt" : "en"));
  });

  // Visitors are counted with a hash whose salt is random and changes daily, so nobody can be
  // recognised from one day to the next.
  let salt = { day: "", value: "" };
  app.post("/api/visit", (c) => {
    const ua = c.req.header("user-agent") ?? "";
    if (!ua || BOTS.test(ua)) return c.body(null, 204);
    const day = lisbonNow().slice(0, 10);
    if (salt.day !== day) salt = { day, value: randomBytes(16).toString("hex") };
    const visitor = createHash("sha256")
      .update(`${salt.value}${clientIp(c)}${ua}`)
      .digest("hex")
      .slice(0, 16);
    db.prepare(
      "INSERT INTO visits (day, visitor) VALUES (?, ?) ON CONFLICT DO UPDATE SET views = views + 1",
    ).run(day, visitor);
    return c.body(null, 204);
  });

  app.get("/api/push/key", (c) => c.json({ key: vapid(db).publicKey }));
  app.post("/api/push/subscribe", async (c) => {
    const { data, error } = await body(c, Subscription);
    if (!data) return c.json({ error }, 400);
    const { endpoint, keys } = data.subscription;
    if (!isPushService(endpoint)) return c.json({ error: "Unknown push service" }, 400);
    db.prepare(
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, filters, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, filters = excluded.filters`,
    ).run(endpoint, keys.p256dh, keys.auth, JSON.stringify(data.filters), new Date().toISOString());
    return c.json({ ok: true });
  });
  app.post("/api/push/unsubscribe", async (c) => {
    const { data, error } = await body(c, z.object({ endpoint: z.string().max(1000) }));
    if (!data) return c.json({ error }, 400);
    db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(data.endpoint);
    return c.json({ ok: true });
  });

  // ---- Admin ----

  const isHttps = (c: Context) =>
    // Taken from the proxy even when it is not trusted: a false claim only hurts its sender.
    new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https";
  const signIn = (c: Context, method: "password" | "oidc", who: string) => {
    const { value, maxAge } = createSession(db, method, who);
    setCookie(c, SESSION_COOKIE, value, {
      httpOnly: true,
      sameSite: "Strict",
      path: "/api/admin",
      maxAge,
      secure: isHttps(c),
    });
    // Quoted, so a strange user name cannot fake a log line.
    console.log(`signed in: ${JSON.stringify(who)} by ${method} from ${clientIp(c)}`);
  };

  app.get("/api/admin/session", (c) => {
    c.header("Cache-Control", "no-store");
    const who = readSession(db, getCookie(c, SESSION_COOKIE));
    return c.json({
      signedIn: who !== null,
      who,
      password: methods().password,
      provider: config.oidc?.name ?? null,
    });
  });
  app.post("/api/admin/login", async (c) => {
    if (!methods().password) return c.json({ error: "Signing in with a password is off" }, 403);
    const { data } = await body(c, z.object({ password: z.string().max(500) }));
    const attempt = await tryPassword(clientIp(c), data?.password ?? "");
    if (attempt.ok) {
      signIn(c, "password", "admin");
      return c.json({ ok: true });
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
        return c.redirect("/admin?signin=refused");
      }
      console.error(`sign-in through ${config.oidc.name} failed: ${describeError(e)}`);
      return c.redirect("/admin?signin=failed");
    }
  });
  app.post("/api/admin/logout", (c) => {
    deleteCookie(c, SESSION_COOKIE, { path: "/api/admin" });
    return c.json({ ok: true });
  });

  const admin = new Hono();
  admin.use(async (c, next) => {
    if (readSession(db, getCookie(c, SESSION_COOKIE)) === null) {
      return c.json({ error: "Sign in to continue" }, 401);
    }
    c.header("Cache-Control", "no-store");
    await next();
  });

  admin.get("/stats", (c) => {
    const today = lisbonNow().slice(0, 10);
    const rows = db
      .prepare(
        "SELECT day, sum(views) AS views, count(*) AS visitors FROM visits WHERE day > ? GROUP BY day",
      )
      .all(addDays(today, -30)) as { day: string; views: number; visitors: number }[];
    const byDay = new Map(rows.map((r) => [r.day, r]));
    const days = Array.from({ length: 30 }, (_, i) => {
      const day = addDays(today, i - 29);
      return { day, views: byDay.get(day)?.views ?? 0, visitors: byDay.get(day)?.visitors ?? 0 };
    });
    const events = upcomingEvents(db);
    const subs = db.prepare("SELECT count(*) AS n FROM push_subscriptions").get() as { n: number };
    return c.json({
      upcoming: events.length,
      soldOut: events.filter((e) => e.status === "sold_out").length,
      subscribers: subs.n,
      viewsToday: days.at(-1)!.views,
      visitorsToday: days.at(-1)!.visitors,
      days,
      nextRun: nextRun()?.toISOString() ?? null,
      running: isRunning(),
      byparr: config.byparrUrl || null,
    } satisfies AdminStats);
  });

  const toRunSource = (r: Record<string, unknown>): RunSource => ({
    runId: r.run_id as number,
    sourceId: r.source_id as string,
    sourceName: r.source_name as string,
    startedAt: r.started_at as string,
    ok: r.ok === 1,
    via: r.via as RunSource["via"],
    ms: r.ms as number,
    listed: r.listed as number,
    excluded: r.excluded as number,
    cost: r.cost as number,
    error: r.error as string | null,
    warnings: JSON.parse(r.warnings as string),
    changes: JSON.parse(r.changes as string),
  });

  admin.get("/runs", (c) => {
    const before = Number(c.req.query("before") ?? Number.MAX_SAFE_INTEGER);
    const source = c.req.query("source");
    const runs = db
      .prepare(
        `SELECT * FROM runs WHERE id < ?
         ${source ? "AND id IN (SELECT run_id FROM run_sources WHERE source_id = ?)" : ""}
         ORDER BY id DESC LIMIT 30`,
      )
      .all(...(source ? [before, source] : [before])) as Record<string, unknown>[];
    const perRun = db.prepare("SELECT * FROM run_sources WHERE run_id = ? ORDER BY started_at");
    return c.json(
      runs.map((r): Run => {
        const sources = (perRun.all(r.id as number) as Record<string, unknown>[])
          .map(toRunSource)
          .filter((s) => !source || s.sourceId === source);
        return {
          id: r.id as number,
          trigger: r.trigger as Run["trigger"],
          startedAt: r.started_at as string,
          finishedAt: r.finished_at as string | null,
          status: r.status as Run["status"],
          notified: r.notified as number,
          aboutCost: r.about_cost as number,
          sources,
        };
      }),
    );
  });
  admin.post("/runs", async (c) => {
    const { data, error } = await body(c, z.object({ sourceId: z.string().optional() }));
    if (!data) return c.json({ error }, 400);
    if (data.sourceId && !findSource(data.sourceId))
      return c.json({ error: "No such source" }, 404);
    const run = startRun(db, "manual", data.sourceId);
    if (!run) return c.json({ error: "A reading is already in progress" }, 409);
    return c.json({ runId: run.runId }, 202);
  });

  const toSource = (s: SourceRecord): SourceRow => {
    const today = lisbonNow().slice(0, 10);
    const counts = db
      .prepare(
        `SELECT count(*) AS tracked, count(*) FILTER (WHERE e.last_date >= ? AND es.misses < ?) AS upcoming
         FROM event_sources es JOIN events e ON e.id = es.event_id WHERE es.source_id = ?`,
      )
      .get(today, MAX_MISSES, s.id) as { tracked: number; upcoming: number };
    const runs = db
      .prepare("SELECT * FROM run_sources WHERE source_id = ? ORDER BY run_id DESC LIMIT 20")
      .all(s.id) as Record<string, unknown>[];
    const change = db
      .prepare(
        "SELECT max(started_at) AS at FROM run_sources WHERE source_id = ? AND change_count > 0",
      )
      .get(s.id) as { at: string | null };
    return {
      id: s.id,
      name: s.name,
      url: s.url,
      enabled: s.enabled === 1,
      fetchMode: s.fetch_mode,
      parser: s.parser,
      recipe: s.recipe,
      aiHint: s.ai_hint,
      hasDefault: DEFAULT_SOURCES.some((d) => d.id === s.id),
      ...counts,
      lastRun: runs[0] ? toRunSource(runs[0]) : null,
      lastChange: change.at,
      history: runs
        .map((r) => ({ runId: r.run_id as number, listed: r.listed as number, ok: r.ok === 1 }))
        .reverse(),
    };
  };
  const findSource = (id: string) =>
    db.prepare("SELECT * FROM sources WHERE id = ?").get(id) as unknown as SourceRecord | undefined;

  admin.get("/sources", (c) =>
    c.json(
      (
        db.prepare("SELECT * FROM sources ORDER BY position, id").all() as unknown as SourceRecord[]
      ).map(toSource),
    ),
  );
  admin.get("/sources/:id", (c) => {
    const source = findSource(c.req.param("id"));
    return source ? c.json(toSource(source)) : c.json({ error: "No such source" }, 404);
  });
  admin.get("/sources/:id/default", (c) => {
    const source = DEFAULT_SOURCES.find((d) => d.id === c.req.param("id"));
    return source
      ? c.json({ recipe: JSON.stringify(source.recipe, null, 2) })
      : c.json({ error: "This source has no built-in rules" }, 404);
  });
  admin.post("/sources", async (c) => {
    const { data, error } = await body(c, SourceInput);
    if (!data) return c.json({ error }, 400);
    const base = slug(data.name).slice(0, 60) || "source";
    let id = base;
    for (let n = 2; findSource(id); n++) id = `${base}-${n}`;
    db.prepare(
      `INSERT INTO sources (id, name, url, enabled, fetch_mode, parser, recipe, ai_hint, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM sources))`,
    ).run(
      id,
      data.name,
      data.url,
      data.enabled ? 1 : 0,
      data.fetchMode,
      data.parser,
      data.recipe,
      data.aiHint,
    );
    return c.json(toSource(findSource(id)!), 201);
  });
  admin.put("/sources/:id", async (c) => {
    const id = c.req.param("id");
    const before = findSource(id);
    if (!before) return c.json({ error: "No such source" }, 404);
    const { data, error } = await body(c, SourceInput);
    if (!data) return c.json({ error }, 400);
    // Either change gives every event a new key, so the next reading starts from a new baseline.
    const keyRule = (recipe: string) => JSON.stringify(Recipe.parse(JSON.parse(recipe)).key);
    const newKeys =
      data.parser !== before.parser || keyRule(data.recipe) !== keyRule(before.recipe);
    db.prepare(
      `UPDATE sources SET name = ?, url = ?, enabled = ?, fetch_mode = ?, parser = ?, recipe = ?, ai_hint = ?,
         baselined = CASE WHEN ? THEN 0 ELSE baselined END
       WHERE id = ?`,
    ).run(
      data.name,
      data.url,
      data.enabled ? 1 : 0,
      data.fetchMode,
      data.parser,
      data.recipe,
      data.aiHint,
      newKeys ? 1 : 0,
      id,
    );
    return c.json(toSource(findSource(id)!));
  });
  admin.delete("/sources/:id", (c) => {
    if (isRunning()) return c.json({ error: "Wait for the current reading to finish" }, 409);
    db.prepare("DELETE FROM sources WHERE id = ?").run(c.req.param("id"));
    return c.json({ ok: true });
  });

  // Trying out rules must not hit the site on every keystroke, so pages are kept for a while.
  const pages = new Map<string, { html: string; via: string; at: string }>();
  const PreviewInput = z.object({
    sourceId: z.string().optional(),
    url: httpUrl,
    fetchMode: z.enum(["auto", "direct", "byparr"]),
    parser: z.enum(["rules", "ai"]),
    recipe: recipeText,
    aiHint: z.string().max(2000),
    refetch: z.boolean(),
  });
  admin.post("/preview", async (c) => {
    const { data, error } = await body(c, PreviewInput);
    if (!data) return c.json({ error }, 400);
    try {
      let page = data.refetch ? undefined : pages.get(data.url);
      let cached = Boolean(page);
      if (!page && !data.refetch && data.sourceId) {
        const s = db
          .prepare(
            "SELECT snapshot, snapshot_at, snapshot_via FROM sources WHERE id = ? AND url = ? AND snapshot IS NOT NULL",
          )
          .get(data.sourceId, data.url) as Record<string, string> | undefined;
        if (s) {
          page = { html: s.snapshot!, via: s.snapshot_via!, at: s.snapshot_at! };
          cached = true;
        }
      }
      if (!page) {
        const fetched = await fetchPage(data.url, data.fetchMode);
        page = { ...fetched, at: new Date().toISOString() };
      }
      pages.delete(data.url);
      pages.set(data.url, page);
      if (pages.size > 10) pages.delete(pages.keys().next().value!);

      const today = lisbonNow().slice(0, 10);
      const parsed =
        data.parser === "ai"
          ? await parseWithAi(db, page.html, data.url, data.aiHint, today)
          : {
              items: parseListing(
                page.html,
                Recipe.parse(JSON.parse(data.recipe)),
                data.url,
                today,
              ),
              cost: 0,
            };
      return c.json({
        via: page.via,
        fetchedAt: page.at,
        cached,
        matched: parsed.items.length,
        cost: parsed.cost,
        items: parsed.items.map(
          ({ title, venue, category, sessions, status, price, url, excludedBy, problem }) => ({
            title,
            venue,
            category,
            sessions,
            status,
            price,
            url,
            excludedBy,
            problem,
          }),
        ),
      } satisfies PreviewResult);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 422);
    }
  });

  admin.get("/ai", (c) => c.json(publicAiSettings(db)));
  admin.put("/ai", async (c) => {
    const { data, error } = await body(
      c,
      z.object({
        baseUrl: httpUrl,
        model: z.string().trim().max(200),
        describe: z.boolean(),
        apiKey: z.string().trim().max(500).optional(),
      }),
    );
    if (!data) return c.json({ error }, 400);
    saveAiSettings(db, data);
    // Not awaited: with a new model every event is described again, which takes minutes.
    void describeEvents(db);
    return c.json(publicAiSettings(db));
  });
  admin.get("/ai/models", async (c) => {
    try {
      return c.json(await listModels(db));
    } catch (e) {
      return c.json({ error: `Could not load the model list. ${(e as Error).message}` }, 502);
    }
  });

  admin.post("/push/test", async (c) => c.json(await sendTest(db)));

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
  /** The address wins, then the saved choice, then the browser's first language. */
  const pageLang = (c: Context): Lang => {
    const asked = c.req.query("lang");
    if (isLang(asked)) return asked;
    try {
      const saved = JSON.parse(getCookie(c, "prefs") ?? "{}").lang;
      if (isLang(saved)) return saved;
    } catch {
      // An unreadable cookie means no saved choice.
    }
    return /^\s*pt\b/i.test(c.req.header("accept-language") ?? "") ? "pt" : "en";
  };
  const index = (c: Context) => {
    if (!existsSync("./dist/index.html")) return c.text("Run npm run build first", 503);
    c.header("Vary", "Accept-Language, Cookie");
    return c.html(renderPage(readFileSync("./dist/index.html", "utf8"), db, pageLang(c)));
  };
  app.get("/", index);
  app.use("*", serveStatic({ root: "./dist" }));
  app.get("*", index);
  return app;
}
