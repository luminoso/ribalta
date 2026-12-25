import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { SiteInfo } from "../shared/types.ts";
import { readSetting, setSetting } from "./db.ts";

export const SiteInput = z.strictObject({
  name: z.string().trim().min(1, "The site needs a name").max(60),
  area: z.string().trim().min(1, "Enter the area the events are in").max(60),
  owner: z.string().trim().max(60),
}) satisfies z.ZodType<SiteInfo>;

const DEFAULT: SiteInfo = { name: "Ribalta", area: "Aveiro", owner: "" };

/** What this installation calls itself. The software is always Ribalta. */
export const siteInfo = (db: DatabaseSync): SiteInfo =>
  JSON.parse(readSetting(db, "site") ?? "null") ?? DEFAULT;
export const saveSiteInfo = (db: DatabaseSync, next: SiteInfo) =>
  setSetting(db, "site", JSON.stringify(next));
