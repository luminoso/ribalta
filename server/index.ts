import { serve } from "@hono/node-server";
import { Cron } from "croner";
import { createApp } from "./app.ts";
import { openDataDb } from "./db.ts";
import { describeEvents } from "./describe.ts";
import { config, TZ } from "./env.ts";
import { closeInterruptedRuns, startRun } from "./scrape/run.ts";

const db = openDataDb();
closeInterruptedRuns(db);

const RETRY_MS = 3_600_000;
const job = new Cron(config.schedule, { timezone: TZ }, async () => {
  const run = startRun(db, "schedule");
  if (!run) return console.warn("scheduled run skipped: another run is in progress");
  await run.done;
  const { status } = db.prepare("SELECT status FROM runs WHERE id = ?").get(run.runId) as {
    status: string;
  };
  // Every source failing at once usually means our own connection was down.
  if (status === "failed") setTimeout(() => startRun(db, "schedule"), RETRY_MS);
});

const server = serve({ fetch: createApp(db, () => job.nextRun()).fetch, port: config.port }, () => {
  console.log(`local-events ${config.version} on port ${config.port}`);
  console.log(`next run ${job.nextRun()?.toISOString()}, Byparr ${config.byparrUrl || "not set"}`);
  if (!config.adminPassword) console.warn("ADMIN_PASSWORD is not set, so the admin area is off");
});

// If the server was off at the scheduled time, catch up now.
const [previous] = job.previousRuns(1);
const caughtUp = db
  .prepare(
    `SELECT 1 FROM runs WHERE only_source IS NULL AND status IN ('ok', 'partial') AND started_at >= ?`,
  )
  .get((previous ?? new Date(0)).toISOString());
if (config.scrapeOnStart && !caughtUp) startRun(db, "startup");
else void describeEvents(db);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    job.stop();
    server.close();
    db.close();
    process.exit(0);
  });
}
