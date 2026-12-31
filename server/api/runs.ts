import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { z } from "zod";
import { ChangeLog, Json } from "../../shared/schemas.ts";
import {
  ACTION_TYPES,
  ACTIVITY_TYPES,
  type ActivityItem,
  type ActivityPage,
  type AdminStats,
  type Run,
  type RunSource,
} from "../../shared/types.ts";
import { adminLog } from "../audit.ts";
import { count } from "../db.ts";
import { config, lisbonNow } from "../env.ts";
import { upcomingEvents } from "../events.ts";
import { addDays } from "../scrape/dates.ts";
import { anyEnabled, findSource, isRunning, startRun } from "../scrape/run.ts";
import { body, type Admin, type Timers } from "./http.ts";

const Visits = z.array(z.object({ day: z.string(), views: z.number(), visitors: z.number() }));

export const RunSourceRow = z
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

/** Page views, readings and the activity log. */
export function runRoutes(db: DatabaseSync, timers: Timers) {
  const admin = new Hono<Admin>();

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
    if (data.sourceId && !findSource(db, data.sourceId))
      return c.json({ error: "No such source" }, 404);
    if (!data.sourceId && !anyEnabled(db)) {
      return c.json({ error: "No source is switched on" }, 409);
    }
    const run = startRun(db, "manual", data.sourceId, c.get("who"));
    if (!run) return c.json({ error: "A reading is already in progress" }, 409);
    return c.json({ runId: run.runId }, 202);
  });
  return admin;
}
