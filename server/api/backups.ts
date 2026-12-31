import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { messageOf } from "../../shared/errors.ts";
import type { ImportResult } from "../../shared/types.ts";
import { PASSWORD_KEY, renewSession } from "../auth.ts";
import { backUp, backupsPossible, importBackup, readBackup } from "../backup.ts";
import { readSetting, setSetting } from "../db.ts";
import { describeEvents } from "../describe.ts";
import { closeInterruptedRuns, isRunning } from "../scrape/run.ts";
import { timerSettings } from "../timers.ts";
import {
  body,
  recorder,
  sendSession,
  sessionCookie,
  type Admin,
  type AdminContext,
  type Timers,
} from "./http.ts";
import { settingsPage } from "./settings.ts";

export function backupRoutes(db: DatabaseSync, timers: Timers) {
  const admin = new Hono<Admin>();
  const changed = recorder(db);

  admin.post("/backups", (c) => {
    try {
      changed(c, "backup", `Made the backup ${backUp(db, timerSettings(db).backups.keep).name}`);
      return c.json(settingsPage(db, timers), 201);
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
      sendSession(c, renewSession(db, sessionCookie(c) ?? ""));
      changed(c, "backup", `Imported the backup ${name}`);
      return c.json({ page: settingsPage(db, timers), envDiffers } satisfies ImportResult);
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
  return admin;
}
