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
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { messageOf } from "../shared/errors.ts";
import {
  ACTION_TYPES,
  ACTIVITY_TYPES,
  type ActivityItem,
  type ActivityPage,
} from "../shared/types.ts";
import type {
  AdminAction,
  AdminStats,
  EventsResponse,
  ImportResult,
  PreviewResult,
  RulesJob,
  SettingsPage,
  Run,
  RunSource,
  SourceRow,
} from "../shared/types.ts";
import { adminLog, logAdmin } from "./audit.ts";
import { count, readSetting, setSetting } from "./db.ts";
import { backUp, backupsPossible, importBackup, listBackups, readBackup } from "./backup.ts";
import {
  createSession,
  methods,
  PASSWORD_KEY,
  readSession,
  renewSession,
  tryPassword,
  network,
} from "./auth.ts";
import { describeEvents } from "./describe.ts";
import { config, lisbonNow, SERVER_TZ } from "./env.ts";
import { MAX_MISSES, sourceEvents, upcomingEvents } from "./events.ts";
import { finishSignIn, NotAllowed, startSignIn, type Flow } from "./oidc.ts";
import {
  isPushService,
  MAX_SIGN_UPS,
  MAX_SUBSCRIPTIONS,
  sendTest,
  Subscription,
  vapid,
} from "./push.ts";
import {
  aiConfig,
  listModels,
  parseWithAi,
  publicAiSettings,
  saveAiSettings,
  testModel,
} from "./scrape/ai.ts";
import { generateRules } from "./scrape/generate.ts";
import { PROVIDERS } from "./providers.ts";
import { addDays } from "./scrape/dates.ts";
import { fetchPage } from "./scrape/fetch.ts";
import { parseListing, Recipe, slug } from "./scrape/recipe.ts";
import {
  anyEnabled,
  closeInterruptedRuns,
  isRunning,
  startRun,
  SourceRecord,
} from "./scrape/run.ts";
import { DEFAULT_SOURCES } from "./sources.ts";
import { healthProblem } from "./maintenance.ts";
import { saveSiteInfo, siteInfo, SiteInput } from "./site.ts";
import { saveTimerSettings, TimerInput, timerSettings } from "./timers.ts";
import { isLang, LANGS, type Lang } from "../shared/i18n.ts";
import { must } from "../shared/must.ts";
import { AiProvider, ChangeLog, FetchMode, Json, Parser } from "../shared/schemas.ts";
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
        message: `The rules are not valid JSON: ${messageOf(e)}`,
      });
      return z.NEVER;
    }
    const parsed = Recipe.safeParse(json);
    if (parsed.success) return text;
    const [issue] = parsed.error.issues;
    ctx.addIssue({
      code: "custom",
      message: `Rules: ${issue?.path.join(".") || "root"} ${issue?.message ?? "is wrong"}`,
    });
    return z.NEVER;
  });
const SourceInput = z.object({
  name: z.string().trim().min(1, "Give the source a name").max(120),
  url: httpUrl,
  fetchMode: FetchMode,
  parser: Parser,
  recipe: recipeText,
  aiHint: z.string().max(2000),
});

const AiDraft = z.object({
  provider: AiProvider,
  baseUrl: z.union([httpUrl, z.literal("")]),
  model: z.string().trim().max(200),
  apiKey: z.string().trim().max(500).optional(),
});

/** The first language on the browser's list that the site has. Browsers send them in order. */
export function browserLang(header: string | undefined): Lang {
  const listed = (header ?? "").split(",").map((l) => l.trim().slice(0, 2).toLowerCase());
  return listed.find(isLang) ?? "en";
}

/** "Edited Ticketline: name, rules", or null when nothing changed. */
function describeEdits(before: SourceRecord, after: z.infer<typeof SourceInput>): string | null {
  const edits = [
    after.name !== before.name && `name to ${after.name}`,
    after.url !== before.url && `address to ${after.url}`,
    after.fetchMode !== before.fetch_mode && `fetch to ${after.fetchMode}`,
    after.parser !== before.parser && `reads with ${after.parser === "ai" ? "AI" : "rules"}`,
    after.recipe !== before.recipe && "rules",
    after.aiHint !== before.ai_hint && "notes for the AI",
  ].filter(Boolean);
  return edits.length ? `Edited ${before.name}: ${edits.join(", ")}` : null;
}

/** From the cookie that src/lib/prefs.ts writes. An unreadable one means no saved choice. */
const SavedLang = Json.pipe(z.object({ lang: z.enum(LANGS) }));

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

const Manifest = Json.pipe(z.looseObject({}));
const LastReading = z.object({ at: z.string().nullable() });
const Poster = z.object({
  type: z.string(),
  data: z.custom<Uint8Array<ArrayBuffer>>((bytes) => bytes instanceof Uint8Array),
});
const Visits = z.array(z.object({ day: z.string(), views: z.number(), visitors: z.number() }));
const Snapshot = z.object({
  snapshot: z.string(),
  snapshot_at: z.string(),
  snapshot_via: z.string(),
});
const Tracked = z.object({ tracked: z.number(), upcoming: z.number() });

const RunSourceRow = z
  .object({
    run_id: z.number(),
    source_id: z.string(),
    source_name: z.string(),
    started_at: z.string(),
    ok: z.number(),
    via: z.enum(["direct", "byparr"]).nullable(),
    ms: z.number(),
    listed: z.number(),
    excluded: z.number(),
    cost: z.number(),
    error: z.string().nullable(),
    warnings: Json.pipe(z.array(z.string())),
    changes: Json.pipe(ChangeLog),
  })
  .transform((r): RunSource => ({
    runId: r.run_id,
    sourceId: r.source_id,
    sourceName: r.source_name,
    startedAt: r.started_at,
    ok: r.ok === 1,
    via: r.via,
    ms: r.ms,
    listed: r.listed,
    excluded: r.excluded,
    cost: r.cost,
    error: r.error,
    warnings: r.warnings,
    changes: r.changes,
  }));
const RunRow = z
  .object({
    id: z.number(),
    trigger: z.enum(["schedule", "manual", "startup", "cli"]),
    started_by: z.string().nullable(),
    started_at: z.string(),
    finished_at: z.string().nullable(),
    status: z.enum(["running", "ok", "partial", "failed"]),
    notified: z.number(),
    about_cost: z.number(),
  })
  .transform((r): Omit<Run, "sources"> => ({
    id: r.id,
    trigger: r.trigger,
    startedBy: r.started_by,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    status: r.status,
    notified: r.notified,
    aboutCost: r.about_cost,
  }));

/** Keeps the last ten. */
function dropOldest(kept: Map<string, unknown>): void {
  for (const key of [...kept.keys()].slice(0, -10)) kept.delete(key);
}

type AdminContext = Context<{ Variables: { who: string } }>;

interface Timers {
  nextReading: () => Date | null;
  nextBackup: () => Date | null;
  replan: () => void;
}
const NO_TIMERS: Timers = { nextReading: () => null, nextBackup: () => null, replan: () => {} };

export function createApp(db: DatabaseSync, timers = NO_TIMERS) {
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
    getConnInfo(c).remote.address?.replace(/^::ffff:/, "") ||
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

  const body = async <T extends z.ZodType>(c: Context, schema: T) => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    return parsed.success
      ? { data: parsed.data, error: null }
      : { data: null, error: parsed.error.issues[0]?.message ?? "Invalid request" };
  };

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

  // ---- Public ----

  app.get("/api/events", (c) => {
    const last = LastReading.parse(
      db
        .prepare(
          "SELECT max(finished_at) AS at FROM runs WHERE status IN ('ok', 'partial') AND only_source IS NULL",
        )
        .get(),
    );
    c.header("Cache-Control", "no-cache");
    return c.json({
      events: upcomingEvents(db),
      updatedAt: last.at,
      area: siteInfo(db).area,
      version: config.version,
    } satisfies EventsResponse);
  });

  app.get("/api/status", (c) => {
    c.header("Cache-Control", "no-cache");
    return c.json(publicStatus(db, timers.nextReading(), isRunning()));
  });
  app.get("/posters/:file", (c) => {
    // Without an extension too: pages opened before 0.9.1 still ask that way.
    const id = /^(\d+)(?:\.(?:jpg|png|gif|webp|avif))?$/.exec(c.req.param("file"))?.[1];
    if (!id) return c.notFound();
    const poster = Poster.optional().parse(
      db.prepare("SELECT type, data FROM posters WHERE event_id = ?").get(Number(id)),
    );
    if (!poster) return c.notFound();
    // From the picture itself, whatever the address says.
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

  // Anyone can subscribe, so it must not be a way to fill the disk.
  let signUps = { hour: 0, by: new Map<string, number>() };
  const maySignUp = (c: Context) => {
    const hour = Math.floor(Date.now() / 3_600_000);
    if (signUps.hour !== hour) signUps = { hour, by: new Map() };
    const from = network(clientIp(c));
    const tries = (signUps.by.get(from) ?? 0) + 1;
    signUps.by.set(from, tries);
    return (
      tries <= MAX_SIGN_UPS &&
      count(db, "SELECT count(*) AS n FROM push_subscriptions") < MAX_SUBSCRIPTIONS
    );
  };
  app.get("/api/push/key", (c) => c.json({ key: vapid(db).publicKey }));
  app.post("/api/push/subscribe", async (c) => {
    const { data, error } = await body(c, Subscription);
    if (!data) return c.json({ error }, 400);
    const { endpoint, keys } = data.subscription;
    if (!isPushService(endpoint)) return c.json({ error: "Unknown push service" }, 400);
    const known = db.prepare("SELECT 1 FROM push_subscriptions WHERE endpoint = ?").get(endpoint);
    if (!known && !maySignUp(c)) {
      return c.json({ error: "Too many new subscriptions. Try again in an hour" }, 429);
    }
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
  const sendSession = (c: Context, { value, maxAge }: ReturnType<typeof createSession>) =>
    setCookie(c, SESSION_COOKIE, value, {
      httpOnly: true,
      sameSite: "Strict",
      path: "/api/admin",
      maxAge,
      secure: isHttps(c),
    });
  const signIn = (c: Context, method: "password" | "oidc", who: string) => {
    sendSession(c, createSession(db, method, who));
    // Quoted, so a strange user name cannot fake a log line.
    console.log(`signed in: ${JSON.stringify(who)} by ${method} from ${clientIp(c)}`);
    const way = method === "password" ? "the password" : (config.oidc?.name ?? "the provider");
    log(c, who, "sign-in", `Signed in with ${way}`);
  };

  type ActionType = AdminAction["type"];
  const log = (c: Context, who: string | null, type: ActionType, what: string, failed = false) =>
    logAdmin(db, { who, ip: clientIp(c), type, what, failed });
  const changed = (c: AdminContext, type: ActionType, what: string, failed = false) =>
    log(c, c.get("who"), type, what, failed);

  app.get("/api/admin/session", (c) => {
    c.header("Cache-Control", "no-store");
    const who = readSession(db, getCookie(c, SESSION_COOKIE));
    return c.json({
      signedIn: who !== null,
      who,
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
        log(c, e.message, "sign-in", `Not on the list of admins (${config.oidc.name})`, true);
        return c.redirect("/admin?signin=refused");
      }
      console.error(`sign-in through ${config.oidc.name} failed: ${describeError(e)}`);
      return c.redirect("/admin?signin=failed");
    }
  });
  app.post("/api/admin/logout", (c) => {
    const who = readSession(db, getCookie(c, SESSION_COOKIE));
    if (who !== null) log(c, who, "sign-in", "Signed out");
    deleteCookie(c, SESSION_COOKIE, { path: "/api/admin" });
    return c.json({ ok: true });
  });

  const admin = new Hono<{ Variables: { who: string } }>();
  admin.use(async (c, next) => {
    const who = readSession(db, getCookie(c, SESSION_COOKIE));
    if (who === null) return c.json({ error: "Sign in to continue" }, 401);
    c.set("who", who);
    c.header("Cache-Control", "no-store");
    await next();
  });

  admin.get("/stats", (c) => {
    const today = lisbonNow().slice(0, 10);
    const rows = Visits.parse(
      db
        .prepare(
          "SELECT day, sum(views) AS views, count(*) AS visitors FROM visits WHERE day > ? GROUP BY day",
        )
        .all(addDays(today, -30)),
    );
    const byDay = new Map(rows.map((r) => [r.day, r]));
    const days = Array.from({ length: 30 }, (_, i) => {
      const day = addDays(today, i - 29);
      return { day, views: byDay.get(day)?.views ?? 0, visitors: byDay.get(day)?.visitors ?? 0 };
    });
    const events = upcomingEvents(db);
    return c.json({
      upcoming: events.length,
      soldOut: events.filter((e) => e.status === "sold_out").length,
      subscribers: count(db, "SELECT count(*) AS n FROM push_subscriptions"),
      viewsToday: byDay.get(today)?.views ?? 0,
      visitorsToday: byDay.get(today)?.visitors ?? 0,
      days,
      nextRun: timers.nextReading()?.toISOString() ?? null,
      running: isRunning(),
      byparr: config.byparrUrl || null,
    } satisfies AdminStats);
  });

  const perRun = db.prepare("SELECT * FROM run_sources WHERE run_id = ? ORDER BY started_at");
  const toRun = (row: unknown, source?: string): Run => {
    const run = RunRow.parse(row);
    const sources = z.array(RunSourceRow).parse(perRun.all(run.id));
    return { ...run, sources: sources.filter((s) => !source || s.sourceId === source) };
  };
  admin.get("/runs", (c) => {
    const source = c.req.query("source");
    const runs = db
      .prepare(
        `SELECT * FROM runs
         ${source ? "WHERE id IN (SELECT run_id FROM run_sources WHERE source_id = ?)" : ""}
         ORDER BY id DESC LIMIT 30`,
      )
      .all(...(source ? [source] : []));
    return c.json(runs.map((r) => toRun(r, source)));
  });
  admin.get("/activity", (c) => {
    const LIMIT = 50;
    const before = c.req.query("before") ?? "9999";
    const only = ACTIVITY_TYPES.find((t) => t === c.req.query("type"));
    const runs =
      !only || only === "reading"
        ? db
            .prepare("SELECT * FROM runs WHERE started_at < ? ORDER BY started_at DESC LIMIT ?")
            .all(before, LIMIT + 1)
            .map((r) => toRun(r))
        : [];
    const types = only ? ACTION_TYPES.filter((t) => t === only) : ACTION_TYPES;
    const items: ActivityItem[] = [
      ...runs.map((run) => ({ type: "reading" as const, at: run.startedAt, run })),
      ...adminLog(db, types, before, LIMIT + 1),
    ].sort((a, b) => b.at.localeCompare(a.at));
    const page = items.slice(0, LIMIT);
    return c.json({
      items: page,
      next: items.length > LIMIT ? (page.at(-1)?.at ?? null) : null,
    } satisfies ActivityPage);
  });
  admin.post("/runs", async (c) => {
    const { data, error } = await body(c, z.object({ sourceId: z.string().optional() }));
    if (!data) return c.json({ error }, 400);
    if (data.sourceId && !findSource(data.sourceId))
      return c.json({ error: "No such source" }, 404);
    if (!data.sourceId && !anyEnabled(db)) {
      return c.json({ error: "No source is switched on" }, 409);
    }
    const run = startRun(db, "manual", data.sourceId, c.get("who"));
    if (!run) return c.json({ error: "A reading is already in progress" }, 409);
    return c.json({ runId: run.runId }, 202);
  });

  const toSource = (s: SourceRecord): SourceRow => {
    const today = lisbonNow().slice(0, 10);
    const counts = Tracked.parse(
      db
        .prepare(
          `SELECT count(*) AS tracked, count(*) FILTER (WHERE e.last_date >= ? AND es.misses < ?) AS upcoming
         FROM event_sources es JOIN events e ON e.id = es.event_id WHERE es.source_id = ?`,
        )
        .get(today, MAX_MISSES, s.id),
    );
    const runs = z
      .array(RunSourceRow)
      .parse(
        db
          .prepare("SELECT * FROM run_sources WHERE source_id = ? ORDER BY run_id DESC LIMIT 20")
          .all(s.id),
      );
    const change = LastReading.parse(
      db
        .prepare(
          "SELECT max(started_at) AS at FROM run_sources WHERE source_id = ? AND change_count > 0",
        )
        .get(s.id),
    );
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
      lastRun: runs[0] ?? null,
      lastChange: change.at,
      history: runs.map(({ runId, listed, ok }) => ({ runId, listed, ok })).reverse(),
    };
  };
  const findSource = (id: string) =>
    SourceRecord.optional().parse(db.prepare("SELECT * FROM sources WHERE id = ?").get(id));

  admin.get("/sources", (c) =>
    c.json(
      z
        .array(SourceRecord)
        .parse(db.prepare("SELECT * FROM sources ORDER BY position, id").all())
        .map(toSource),
    ),
  );
  admin.get("/sources/:id", (c) => {
    const source = findSource(c.req.param("id"));
    return source ? c.json(toSource(source)) : c.json({ error: "No such source" }, 404);
  });
  admin.get("/sources/:id/events", (c) => {
    const source = findSource(c.req.param("id"));
    return source ? c.json(sourceEvents(db, source)) : c.json({ error: "No such source" }, 404);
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
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM sources))`,
    ).run(id, data.name, data.url, data.fetchMode, data.parser, data.recipe, data.aiHint);
    changed(c, "source", `Added the source ${data.name} (${data.url})`);
    return c.json(toSource(must(findSource(id), `source ${id}`)), 201);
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
      `UPDATE sources SET name = ?, url = ?, fetch_mode = ?, parser = ?, recipe = ?, ai_hint = ?,
         baselined = CASE WHEN ? THEN 0 ELSE baselined END
       WHERE id = ?`,
    ).run(
      data.name,
      data.url,
      data.fetchMode,
      data.parser,
      data.recipe,
      data.aiHint,
      newKeys ? 1 : 0,
      id,
    );
    const edits = describeEdits(before, data);
    if (edits) changed(c, "source", edits);
    return c.json(toSource(must(findSource(id), `source ${id}`)));
  });
  // Apart from the rest, so that neither can undo the other with what a page still remembers.
  admin.put("/sources/:id/enabled", async (c) => {
    const source = findSource(c.req.param("id"));
    if (!source) return c.json({ error: "No such source" }, 404);
    const { data, error } = await body(c, z.object({ enabled: z.boolean() }));
    if (!data) return c.json({ error }, 400);
    const { changes } = db
      .prepare("UPDATE sources SET enabled = ?1 WHERE id = ?2 AND enabled <> ?1")
      .run(data.enabled ? 1 : 0, source.id);
    if (changes) changed(c, "source", `Turned ${data.enabled ? "on" : "off"} ${source.name}`);
    return c.json({ ok: true });
  });
  admin.delete("/sources/:id", (c) => {
    if (isRunning()) return c.json({ error: "Wait for the current reading to finish" }, 409);
    const source = findSource(c.req.param("id"));
    if (!source) return c.json({ error: "No such source" }, 404);
    db.prepare("DELETE FROM sources WHERE id = ?").run(source.id);
    changed(c, "source", `Deleted the source ${source.name} (${source.url})`);
    return c.json({ ok: true });
  });

  // Trying out rules must not hit the site on every keystroke, so pages are kept for a while.
  const pages = new Map<string, { html: string; via: string; at: string }>();
  const PageInput = z.object({
    sourceId: z.string().optional(),
    url: httpUrl,
    fetchMode: FetchMode,
  });
  const loadPage = async (from: z.infer<typeof PageInput>, refetch: boolean) => {
    let page = refetch ? undefined : pages.get(from.url);
    let cached = Boolean(page);
    if (!page && !refetch && from.sourceId) {
      const s = Snapshot.optional().parse(
        db
          .prepare(
            "SELECT snapshot, snapshot_at, snapshot_via FROM sources WHERE id = ? AND url = ? AND snapshot IS NOT NULL",
          )
          .get(from.sourceId, from.url),
      );
      if (s) {
        page = { html: s.snapshot, via: s.snapshot_via, at: s.snapshot_at };
        cached = true;
      }
    }
    if (!page) {
      const fetched = await fetchPage(from.url, from.fetchMode);
      page = { ...fetched, at: new Date().toISOString() };
    }
    pages.delete(from.url);
    pages.set(from.url, page);
    dropOldest(pages);
    return { ...page, cached };
  };
  const PreviewInput = PageInput.extend({
    parser: Parser,
    recipe: recipeText,
    aiHint: z.string().max(2000),
    refetch: z.boolean(),
  });
  admin.post("/preview", async (c) => {
    const { data, error } = await body(c, PreviewInput);
    if (!data) return c.json({ error }, 400);
    try {
      const page = await loadPage(data, data.refetch);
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
        cached: page.cached,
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
      return c.json({ error: messageOf(e) }, 422);
    }
  });

  // Writing rules takes a minute or more, longer than some proxies wait for an answer. So it runs
  // on its own and the page asks how it is going.
  const jobs = new Map<string, RulesJob>();
  admin.post("/rules", async (c) => {
    const { data, error } = await body(c, PageInput.extend({ notes: z.string().max(2000) }));
    if (!data) return c.json({ error }, 400);
    if (!aiConfig(db).ready) {
      return c.json({ error: "No AI model is set up. Choose one in AI settings" }, 409);
    }
    if ([...jobs.values()].some((j) => j.state === "working")) {
      return c.json({ error: "Rules are being written already. Wait for them to finish" }, 409);
    }
    const id = randomBytes(8).toString("hex");
    const report = (step: string) => jobs.set(id, { state: "working", step });
    report("Reading the page");
    dropOldest(jobs);
    void (async () => {
      try {
        const page = await loadPage(data, false);
        const today = lisbonNow().slice(0, 10);
        const result = await generateRules(db, data, page.html, today, report);
        jobs.set(id, { state: "done", result });
        const cost = result.cost > 0 ? `, $${result.cost.toFixed(3)}` : "";
        changed(c, "ai", `Had AI write rules for ${data.url} (${result.tries} questions${cost})`);
      } catch (e) {
        jobs.set(id, { state: "failed", error: messageOf(e) });
        changed(c, "ai", `Had AI write rules for ${data.url}, which failed`, true);
      }
    })();
    return c.json({ id }, 202);
  });
  admin.get("/rules/:id", (c) => {
    const job = jobs.get(c.req.param("id"));
    return job ? c.json(job) : c.json({ error: "That job is gone. Start again" }, 404);
  });

  const settingsPage = (): SettingsPage => ({
    site: siteInfo(db),
    timers: timerSettings(db),
    nextReading: timers.nextReading()?.toISOString() ?? null,
    nextBackup: timers.nextBackup()?.toISOString() ?? null,
    backupDir: config.backupDir,
    timeZone: SERVER_TZ,
    backupsPossible: backupsPossible(),
    backups: listBackups(),
  });
  admin.get("/settings", (c) => c.json(settingsPage()));
  admin.put("/settings", async (c) => {
    const { data, error } = await body(c, TimerInput);
    if (!data) return c.json({ error }, 400);
    const { readings: r, backups: b } = data;
    if (JSON.stringify(data) !== JSON.stringify(timerSettings(db))) {
      saveTimerSettings(db, data);
      timers.replan();
      const backups = b.enabled ? `${b.time} + ${b.spread} min, keep ${b.keep}` : "off";
      changed(
        c,
        "settings",
        `Changed the timers: readings ${r.time} + ${r.spread} min, pauses up to ${r.gap} s. Backups ${backups}`,
      );
    }
    return c.json(settingsPage());
  });
  admin.put("/site", async (c) => {
    const { data, error } = await body(c, SiteInput);
    if (!data) return c.json({ error }, 400);
    const before = siteInfo(db);
    saveSiteInfo(db, data);
    const edits = (["name", "area", "owner"] as const)
      .filter((k) => data[k] !== before[k])
      .map((k) => `${k} to ${data[k] || "none"}`);
    if (edits.length) changed(c, "settings", `Changed the site: ${edits.join(", ")}`);
    return c.json(settingsPage());
  });
  admin.post("/backups", (c) => {
    try {
      changed(c, "backup", `Made the backup ${backUp(db, timerSettings(db).backups.keep).name}`);
      return c.json(settingsPage(), 201);
    } catch (e) {
      return c.json({ error: `The backup failed. ${messageOf(e)}` }, 500);
    }
  });
  admin.get("/backups/:name", (c) => {
    const name = c.req.param("name");
    const file = readBackup(name);
    if (!file) return c.json({ error: "No such backup" }, 404);
    changed(c, "backup", `Downloaded the backup ${name}`);
    return c.body(new Uint8Array(file), 200, {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="${name}"`,
    });
  });
  const importFrom = (c: AdminContext, archive: Uint8Array, name: string) => {
    if (isRunning()) return c.json({ error: "Wait for the current reading to finish" }, 409);
    try {
      // The way into this server stays as it is, whatever the backup came from.
      const password = readSetting(db, PASSWORD_KEY);
      const envDiffers = importBackup(db, archive, () => {
        if (backupsPossible()) backUp(db, timerSettings(db).backups.keep);
      });
      if (password !== null) setSetting(db, PASSWORD_KEY, password);
      closeInterruptedRuns(db);
      timers.replan();
      void describeEvents(db);
      // The secret that signs sessions came with the backup, so this session needs a new signature.
      sendSession(c, renewSession(db, getCookie(c, SESSION_COOKIE) ?? ""));
      changed(c, "backup", `Imported the backup ${name}`);
      return c.json({ page: settingsPage(), envDiffers } satisfies ImportResult);
    } catch (e) {
      return c.json({ error: `Nothing was changed. ${messageOf(e)}` }, 422);
    }
  };
  admin.post("/backups/restore", async (c) => {
    const { data } = await body(c, z.object({ name: z.string() }));
    const file = data && readBackup(data.name);
    return file ? importFrom(c, file, data.name) : c.json({ error: "No such backup" }, 404);
  });
  admin.post("/backups/import", bodyLimit({ maxSize: 1_000_000_000 }), async (c) =>
    importFrom(c, new Uint8Array(await c.req.arrayBuffer()), "from an uploaded file"),
  );

  admin.get("/ai", (c) => c.json(publicAiSettings(db)));
  admin.put("/ai", async (c) => {
    const { data, error } = await body(c, AiDraft.extend({ describe: z.boolean() }));
    if (!data) return c.json({ error }, 400);
    const before = aiConfig(db);
    saveAiSettings(db, data);
    const after = aiConfig(db);
    const edits = [
      after.provider !== before.provider && `provider to ${PROVIDERS[after.provider].name}`,
      after.baseUrl !== before.baseUrl && `address to ${after.baseUrl || "none"}`,
      after.model !== before.model && `model to ${after.model || "none"}`,
      after.describe !== before.describe && `descriptions ${after.describe ? "on" : "off"}`,
      data.apiKey !== undefined && "API key",
    ].filter(Boolean);
    if (edits.length) changed(c, "ai", `Changed the AI settings: ${edits.join(", ")}`);
    // Not awaited: with a new model every event is described again, which takes minutes.
    void describeEvents(db);
    return c.json(publicAiSettings(db));
  });
  admin.post("/ai/test", async (c) => {
    const { data, error } = await body(c, AiDraft);
    if (!data) return c.json({ error }, 400);
    const name = `${data.model || "no model"} at ${PROVIDERS[data.provider].name}`;
    try {
      const result = await testModel(db, data);
      const verdict = result.correct ? "it works" : "it misread a simple date";
      changed(c, "ai", `Tested ${name}: ${verdict}`, !result.correct);
      return c.json(result);
    } catch (e) {
      changed(c, "ai", `Tested ${name}: ${messageOf(e)}`, true);
      return c.json({ error: messageOf(e) }, 422);
    }
  });
  admin.get("/ai/models", async (c) => {
    const provider = AiProvider.safeParse(c.req.query("provider"));
    if (!provider.success) return c.json({ error: "No such provider" }, 400);
    try {
      return c.json(await listModels(db, provider.data));
    } catch (e) {
      return c.json({ error: `Could not load the model list. ${messageOf(e)}` }, 502);
    }
  });

  admin.post("/push/test", async (c) => {
    changed(c, "settings", "Sent a test notification");
    return c.json(await sendTest(db));
  });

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
