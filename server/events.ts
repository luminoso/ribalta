import type { DatabaseSync } from "node:sqlite";
import type { EventItem } from "../shared/types.ts";
import { briefOf } from "./brief.ts";
import type { About } from "./describe.ts";
import { lisbonNow } from "./env.ts";

/** Runs in a row an event may be missing from a source before it counts as withdrawn. */
export const MAX_MISSES = 4;

export function toEvent(row: Record<string, unknown>): EventItem {
  const own = briefOf(row.summary as string | null, row.description as string | null);
  const about = row.about ? (JSON.parse(row.about as string) as About) : null;
  return {
    id: row.id as number,
    title: row.title as string,
    subtitle: row.subtitle as string | null,
    venue: row.venue as string,
    city: row.city as string | null,
    category: row.category as EventItem["category"],
    brief: { en: about?.en ?? own, pt: about?.pt ?? own },
    known: about?.known ?? [],
    description: row.description as string | null,
    image: row.poster ? `/posters/${row.id as number}?v=${row.poster as number}` : null,
    url: row.url as string,
    price: row.price as string | null,
    status: row.status as EventItem["status"],
    sessions: JSON.parse(row.sessions as string),
    newSince: row.announced_at as string | null,
    firstSeen: row.first_seen as string,
    sources: row.sources ? (row.sources as string).split(",") : [],
  };
}

/** Everything still to come that at least one source still lists. */
export function upcomingEvents(db: DatabaseSync): EventItem[] {
  const today = lisbonNow().slice(0, 10);
  return (
    db
      .prepare(
        `SELECT e.*, group_concat(s.name) AS sources, p.version AS poster
         FROM events e
         JOIN event_sources es ON es.event_id = e.id AND es.misses < ?
         JOIN sources s ON s.id = es.source_id
         LEFT JOIN (SELECT event_id, length(data) AS version FROM posters) p ON p.event_id = e.id
         WHERE e.last_date >= ?
         GROUP BY e.id`,
      )
      .all(MAX_MISSES, today) as Record<string, unknown>[]
  )
    .map(toEvent)
    .sort((a, b) => a.sessions[0]!.start.localeCompare(b.sessions[0]!.start));
}
