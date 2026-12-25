import type { DatabaseSync } from "node:sqlite";
import type { EventItem } from "../shared/types.ts";
import { lisbonNow } from "./env.ts";

/** Runs in a row an event may be missing from a source before it counts as withdrawn. */
export const MAX_MISSES = 4;

export function toEvent(row: Record<string, unknown>): EventItem {
  return {
    id: row.id as number,
    title: row.title as string,
    subtitle: row.subtitle as string | null,
    venue: row.venue as string,
    city: row.city as string | null,
    category: row.category as EventItem["category"],
    description: row.description as string | null,
    image: row.image as string | null,
    url: row.url as string,
    price: row.price as string | null,
    status: row.status as EventItem["status"],
    sessions: JSON.parse(row.sessions as string),
    newSince: row.announced_at as string | null,
    sources: row.sources ? (row.sources as string).split(",") : [],
  };
}

/** Everything still to come that at least one source still lists. */
export function upcomingEvents(db: DatabaseSync): EventItem[] {
  const today = lisbonNow().slice(0, 10);
  return (
    db
      .prepare(
        `SELECT e.*, group_concat(s.name) AS sources
         FROM events e
         JOIN event_sources es ON es.event_id = e.id AND es.misses < ?
         JOIN sources s ON s.id = es.source_id
         WHERE e.last_date >= ?
         GROUP BY e.id`,
      )
      .all(MAX_MISSES, today) as Record<string, unknown>[]
  )
    .map(toEvent)
    .sort((a, b) => a.sessions[0]!.start.localeCompare(b.sessions[0]!.start));
}
