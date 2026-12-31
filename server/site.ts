import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { SiteInfo } from "../shared/types.ts";
import { Json } from "../shared/schemas.ts";
import { readSetting, setSetting } from "./db.ts";

export const SiteInput = z.strictObject({
  name: z.string().trim().min(1, "The site needs a name").max(60),
  area: z.string().trim().max(60),
  owner: z.string().trim().max(60),
}) satisfies z.ZodType<SiteInfo>;

/** Looser than what can be saved, so that no update can turn a stored value into an error. */
const Stored = Json.pipe(
  z.object({
    name: z.string().catch("Ribalta"),
    area: z.string().catch(""),
    owner: z.string().catch(""),
  }),
);

/** What this installation calls itself. The software is always Ribalta. */
export const siteInfo = (db: DatabaseSync): SiteInfo =>
  Stored.parse(readSetting(db, "site") ?? "{}");
export const saveSiteInfo = (db: DatabaseSync, next: SiteInfo) =>
  setSetting(db, "site", JSON.stringify(next));
