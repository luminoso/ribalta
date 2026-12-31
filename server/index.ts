import { serve } from "@hono/node-server";
import { z } from "zod";
import { messageOf } from "../shared/errors.ts";
import { createApp } from "./app.ts";
import { logAdmin } from "./audit.ts";
import { methods, newPassword } from "./auth.ts";
import { backUp, backupsPossible, listBackups } from "./backup.ts";
import { openDataDb, readSetting } from "./db.ts";
import { describeEvents } from "./describe.ts";
import { config } from "./env.ts";
import { LAST_UPKEEP, upkeep } from "./maintenance.ts";
import { redirectUri } from "./oidc.ts";
import { anyEnabled, closeInterruptedRuns, startRun } from "./scrape/run.ts";
import { daily, timerSettings } from "./timers.ts";

// Work in the background that could not write, such as on a full disk. Without this the whole site
// would stop, start again, and try the same.
process.on("unhandledRejection", (e) => console.error("failed in the background:", e));

const db = open();
closeInterruptedRuns(db);
if (config.passwordLogin && !config.adminPassword && !methods(db).password) {
  console.log(`
  ***********************************************************
    Admin password: ${newPassword(db)}

    Sign in at /admin. This is shown only once.
    For a new one: docker exec ribalta reset-password
  ***********************************************************
`);
}

function open() {
  try {
    return openDataDb();
  } catch (e) {
    console.error(
      `The database in ${config.dataDir} could not be opened: ${messageOf(e)}. Check that the disk has space left and that this user may write there`,
    );
    process.exit(1);
  }
}

const RETRY_MS = 3_600_000;
const BUSY_MS = 5 * 60_000;
async function scheduledReading(trigger: "schedule" | "startup"): Promise<void> {
  // A new installation, before anybody picked a venue.
  if (!anyEnabled(db)) return;
  const run = startRun(db, trigger);
  if (!run) {
    // It may be of one source only, so it does not stand in for the day's reading.
    console.warn("another reading is in progress, so this one waits five minutes");
    setTimeout(() => void scheduledReading(trigger), BUSY_MS);
    return;
  }
  await run.done;
  const { status } = z
    .object({ status: z.string() })
    .parse(db.prepare("SELECT status FROM runs WHERE id = ?").get(run.runId));
  // Every source failing at once usually means our own connection was down.
  if (status === "failed" && trigger === "schedule") {
    setTimeout(() => startRun(db, "schedule"), RETRY_MS);
  }
}

const readSince = (since: Date) =>
  db
    .prepare(
      `SELECT 1 FROM runs WHERE only_source IS NULL AND status IN ('ok', 'partial') AND started_at >= ?`,
    )
    .get(since.toISOString()) !== undefined;
const isNew = db.prepare("SELECT 1 FROM runs").get() === undefined;
const readings = daily(
  () => {
    const { time, spread } = timerSettings(db).readings;
    return { time, spread };
  },
  (since) => isNew || !config.scrapeOnStart || readSince(since),
  () => void scheduledReading("schedule"),
);

// Before the backup, and also when backups are off.
const nightly = daily(
  () => ({ time: timerSettings(db).backups.time, spread: 0 }),
  (since) => (readSetting(db, LAST_UPKEEP) ?? "") >= since.toISOString(),
  () => upkeep(db),
);
const backups = daily(
  () => {
    const { backups: b } = timerSettings(db);
    return b.enabled && backupsPossible() ? { time: b.time, spread: b.spread } : null;
  },
  (since) => listBackups().some((b) => new Date(b.at) >= since),
  () => {
    try {
      const { name } = backUp(db, timerSettings(db).backups.keep);
      console.log(`backup written: ${name}`);
      const what = `Made the backup ${name}`;
      logAdmin(db, { who: "Timer", ip: "local", type: "backup", failed: false, what });
    } catch (e) {
      const why = messageOf(e);
      console.error(`backup failed: ${why}`);
      const what = `Backup failed: ${why}`;
      logAdmin(db, { who: "Timer", ip: "local", type: "backup", failed: true, what });
    }
  },
);

const app = createApp(db, {
  nextReading: () => readings.next,
  nextBackup: () => backups.next,
  replan: () => {
    readings.replan();
    nightly.replan();
    backups.replan();
  },
});
const server = serve({ fetch: app.fetch, port: config.port }, () => {
  console.log(`ribalta ${config.version} on port ${config.port}`);
  console.log(
    `next reading ${readings.next?.toISOString()}, Byparr ${config.byparrUrl || "not set"}`,
  );
  console.log(
    backups.next
      ? `next backup ${backups.next.toISOString()} to ${config.backupDir}`
      : `no backups: they are turned off, or ${config.backupDir} does not exist`,
  );
  const { password, oidc } = methods(db);
  if (config.oidcProblem) console.error(`sign-in through a provider is off. ${config.oidcProblem}`);
  if (config.oidc) {
    console.log(`sign-in through ${config.oidc.name}, redirect URI ${redirectUri()}`);
  }
  if (!password && !oidc) console.warn("no way to sign in is set up, so the admin area is off");
  if (password && config.adminPassword && config.adminPassword.length < 12) {
    console.warn("ADMIN_PASSWORD is short. Use 12 characters or more");
  }
});

// A new installation has nothing to show yet, so it does not wait for the timer.
if (isNew && config.scrapeOnStart) void scheduledReading("startup");
else void describeEvents(db);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    readings.stop();
    nightly.stop();
    backups.stop();
    server.close();
    db.close();
    process.exit(0);
  });
}
