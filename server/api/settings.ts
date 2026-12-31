import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import type { SettingsPage } from "../../shared/types.ts";
import { backupsPossible, listBackups } from "../backup.ts";
import { SERVER_TZ, config } from "../env.ts";
import { sendTest } from "../push.ts";
import { SiteInput, saveSiteInfo, siteInfo } from "../site.ts";
import { TimerInput, saveTimerSettings, timerSettings } from "../timers.ts";
import { body, recorder, type Admin, type Timers } from "./http.ts";

export const settingsPage = (db: DatabaseSync, timers: Timers): SettingsPage => ({
  site: siteInfo(db),
  timers: timerSettings(db),
  nextReading: timers.nextReading()?.toISOString() ?? null,
  nextBackup: timers.nextBackup()?.toISOString() ?? null,
  backupDir: config.backupDir,
  timeZone: SERVER_TZ,
  backupsPossible: backupsPossible(),
  backups: listBackups(),
});

export function settingRoutes(db: DatabaseSync, timers: Timers) {
  const admin = new Hono<Admin>();
  const changed = recorder(db);

  admin.get("/settings", (c) => c.json(settingsPage(db, timers)));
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
    return c.json(settingsPage(db, timers));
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
    return c.json(settingsPage(db, timers));
  });

  admin.post("/push/test", async (c) => {
    changed(c, "settings", "Sent a test notification");
    return c.json(await sendTest(db));
  });
  return admin;
}
