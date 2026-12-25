import type { DatabaseSync } from "node:sqlite";
import { slug } from "./scrape/recipe.ts";

/**
 * Carries first-seen dates over from the old agent's EventWatchState note. Its keys are
 * venue::title slugs, so events are matched on those after a first run. Dates from the note's
 * bootstrap day mean "already there", so those events are not marked as new.
 */
export function importState(db: DatabaseSync, note: string): { matched: number; total: number } {
  const seen = new Map<string, string>();
  for (const line of note.split("\n")) {
    const key = /^([a-z0-9-]+::[a-z0-9-]+) \| /.exec(line)?.[1];
    const date = / \| (20\d\d-\d\d-\d\d)(?: \||$)/.exec(line)?.[1];
    if (key && date && !seen.has(key)) seen.set(key, date);
  }
  const bootstrap = [...seen.values()].sort()[0];
  const events = db.prepare("SELECT id, title, subtitle, venue FROM events").all() as {
    id: number;
    title: string;
    subtitle: string | null;
    venue: string;
  }[];
  const update = db.prepare("UPDATE events SET first_seen = ?, announced_at = ? WHERE id = ?");
  let matched = 0;
  for (const e of events) {
    const titles = [e.title, `${e.title} ${e.subtitle ?? ""}`].map(slug);
    const hit = [...seen].find(([key]) => {
      const [venue = "", title = ""] = key.split("::");
      return venue.startsWith(slug(e.venue)) && titles.includes(title);
    });
    if (!hit) continue;
    update.run(hit[1], hit[1] === bootstrap ? null : hit[1], e.id);
    matched++;
  }
  return { matched, total: seen.size };
}
