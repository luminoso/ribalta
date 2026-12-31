import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { EventsResponse } from "../../shared/types.ts";
import { network } from "../auth.ts";
import { count, quietly } from "../db.ts";
import { config, lisbonNow } from "../env.ts";
import { upcomingEvents } from "../events.ts";
import { atomFeed, publicStatus } from "../public.ts";
import { MAX_SIGN_UPS, MAX_SUBSCRIPTIONS, Subscription, isPushService, vapid } from "../push.ts";
import { isRunning } from "../scrape/run.ts";
import { siteInfo } from "../site.ts";
import { body, clientIp, origin, type Timers } from "./http.ts";

const BOTS = /bot|crawl|spider|slurp|preview|headless|curl|wget|python|monitor/i;

/** New visitors from one network in an hour. A school or a phone company can share one address. */
const MAX_NEW_VISITORS = 200;
/** Each is a row for a year. */
const MAX_VISITORS_A_DAY = 10_000;

/** Says yes this many times an hour to each network. */
function hourly(max: number) {
  let used = { hour: 0, by: new Map<string, number>() };
  return (c: Context) => {
    const hour = Math.floor(Date.now() / 3_600_000);
    if (used.hour !== hour) used = { hour, by: new Map() };
    const from = network(clientIp(c));
    const tries = (used.by.get(from) ?? 0) + 1;
    used.by.set(from, tries);
    return tries <= max;
  };
}

const LastReading = z.object({ at: z.string().nullable() });
const Poster = z.object({
  type: z.string(),
  data: z.custom<Uint8Array<ArrayBuffer>>((bytes) => bytes instanceof Uint8Array),
});

/** What anybody may ask: events, status, posters, the feed, views and notifications. */
export function publicRoutes(db: DatabaseSync, timers: Timers) {
  const app = new Hono();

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
      events: [...upcomingEvents(db)],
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
  const mayBeNew = hourly(MAX_NEW_VISITORS);
  app.post("/api/visit", (c) => {
    const ua = c.req.header("user-agent") ?? "";
    if (!ua || BOTS.test(ua)) return c.body(null, 204);
    const day = lisbonNow().slice(0, 10);
    if (salt.day !== day) salt = { day, value: randomBytes(16).toString("hex") };
    const visitor = createHash("sha256")
      .update(`${salt.value}${clientIp(c)}${ua}`)
      .digest("hex")
      .slice(0, 16);
    const { changes } = db
      .prepare("UPDATE visits SET views = views + 1 WHERE day = ? AND visitor = ?")
      .run(day, visitor);
    quietly(db, changes);
    // The name of the browser is part of the hash, so one address could pretend to be many readers.
    if (
      changes === 0 &&
      mayBeNew(c) &&
      count(db, "SELECT count(*) AS n FROM visits WHERE day = ?", day) < MAX_VISITORS_A_DAY
    ) {
      const added = db.prepare("INSERT INTO visits (day, visitor) VALUES (?, ?)").run(day, visitor);
      quietly(db, added.changes);
    }
    return c.body(null, 204);
  });

  // Anyone can subscribe, so it must not be a way to fill the disk.
  const fewSignUps = hourly(MAX_SIGN_UPS);
  const maySignUp = (c: Context) =>
    fewSignUps(c) && count(db, "SELECT count(*) AS n FROM push_subscriptions") < MAX_SUBSCRIPTIONS;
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
  return app;
}
