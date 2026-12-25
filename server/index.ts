import { serve } from "@hono/node-server";
import { Cron } from "croner";
import { createApp } from "./app.ts";
import { openDataDb } from "./db.ts";
import { config, TZ } from "./env.ts";
import { closeInterruptedRuns, startRun } from "./scrape/run.ts";

const db = openDataDb();
closeInterruptedRuns(db);

const job = new Cron(config.schedule, { timezone: TZ }, () => {
  if (!startRun(db, "schedule")) console.warn("scheduled run skipped: another run is in progress");
});

const server = serve({ fetch: createApp(db, () => job.nextRun()).fetch, port: config.port }, () => {
  console.log(`local-events ${config.version} on port ${config.port}`);
  console.log(`next run ${job.nextRun()?.toISOString()}, Byparr ${config.byparrUrl || "not set"}`);
  if (!config.adminPassword) console.warn("ADMIN_PASSWORD is not set, so the admin area is off");
});

// A missed day (the server was off at the scheduled time) is caught up on start.
const last = db
  .prepare("SELECT max(started_at) AS at FROM runs WHERE status IN ('ok', 'partial')")
  .get() as { at: string | null };
if (config.scrapeOnStart && (!last.at || Date.now() - Date.parse(last.at) > 24 * 3_600_000)) {
  startRun(db, "startup");
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    job.stop();
    server.close();
    db.close();
    process.exit(0);
  });
}
