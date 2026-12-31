import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { About, Category, Json, Session, Status } from "../shared/schemas.ts";
import { nextSession, type EventItem, type SourceEvent } from "../shared/types.ts";
import { briefOf } from "./brief.ts";
import { remembered } from "./db.ts";
import { lisbonNow } from "./env.ts";
import { isReal, sameStart } from "./scrape/dates.ts";
import { fold } from "./wiki.ts";

/** Runs in a row an event may be missing from a source before it counts as withdrawn. */
export const MAX_MISSES = 4;

/**
 * The extension is for CrowdSec and the like. They tell pictures from pages by it, and ban a
 * visitor who opens a hundred "pages" at once.
 */
const posterPath = (id: number, type: string, version: number) =>
  `/posters/${id}.${type === "image/jpeg" ? "jpg" : type.replace("image/", "")}?v=${version}`;

const EventRow = z.object({
  id: z.number(),
  title: z.string(),
  subtitle: z.string().nullable(),
  venue: z.string(),
  city: z.string().nullable(),
  category: Category.catch("other"),
  summary: z.string().nullable(),
  description: z.string().nullable(),
  // One that an older version wrote differently is written again. Until then there is none.
  about: Json.pipe(About).nullable().catch(null),
  url: z.string(),
  price: z.string().nullable(),
  status: Status.catch("unknown"),
  sessions: Json.pipe(z.array(Session)),
  announced_at: z.string().nullable(),
  first_seen: z.string(),
  // Only when the question joins them.
  sources: z.string().optional(),
  poster_type: z.string().nullish(),
  poster_version: z.number().nullish(),
});

/** From a row of the events table, with its poster and sources if they were asked for. */
export function toEvent(raw: unknown): EventItem {
  const row = EventRow.parse(raw);
  const own = briefOf(row.summary, row.description);
  const { about } = row;
  return {
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    venue: row.venue,
    city: row.city,
    category: row.category,
    brief: { en: about?.en ?? own, pt: about?.pt ?? own },
    known: about?.known ?? [],
    description: row.description,
    image: row.poster_type ? posterPath(row.id, row.poster_type, row.poster_version ?? 0) : null,
    url: row.url,
    price: row.price,
    status: row.status,
    // One date that no calendar has would take the whole page away.
    sessions: row.sessions.filter(isReal),
    newSince: row.announced_at,
    firstSeen: row.first_seen,
    sources: row.sources ? row.sources.split(",") : [],
  };
}

const byNext = (today: string) => {
  const at = (e: Pick<EventItem, "sessions">) => nextSession(e.sessions, today)?.start ?? "";
  return (a: Pick<EventItem, "sessions">, b: Pick<EventItem, "sessions">) =>
    at(a).localeCompare(at(b));
};

/** Everything still to come that at least one source still lists. */
export const upcomingEvents = (db: DatabaseSync) => joinedEvents(db).shown;

const joinedEvents = remembered((db) => {
  const today = lisbonNow().slice(0, 10);
  const events = db
    .prepare(
      `SELECT e.*, group_concat(s.name) AS sources, p.type AS poster_type,
           p.version AS poster_version
         FROM events e
         JOIN event_sources es ON es.event_id = e.id AND es.misses < ?
         JOIN sources s ON s.id = es.source_id
         LEFT JOIN (SELECT event_id, type, length(data) AS version FROM posters) p ON p.event_id = e.id
         WHERE e.last_date >= ?
         GROUP BY e.id`,
    )
    .all(MAX_MISSES, today)
    .map(toEvent)
    .filter((e) => e.sessions.length > 0);
  const { kept, copies } = withoutCopies(events);
  kept.sort(byNext(today));
  const shown: readonly EventItem[] = kept;
  return { shown, copies };
});

const ListedRow = z.object({
  key: z.string(),
  detail_at: z.string().nullable(),
  misses: z.number(),
});

/** What one source gave, as stored, and what became of it on the site. */
export function sourceEvents(
  db: DatabaseSync,
  source: { id: string; name: string },
): SourceEvent[] {
  const { shown, copies } = joinedEvents(db);
  const today = lisbonNow().slice(0, 10);
  const soonest = byNext(today);
  const visible = new Map(shown.map((e) => [e.id, e]));
  const rows = db
    .prepare(
      `SELECT e.*, es.misses FROM events e JOIN event_sources es ON es.event_id = e.id
       WHERE es.source_id = ? AND e.last_date >= ?`,
    )
    .all(source.id, today);
  return rows
    .map((row) => {
      const e = toEvent(row);
      const { key, detail_at: detailAt, misses } = ListedRow.parse(row);
      const gone = misses >= MAX_MISSES;
      const other = gone ? undefined : copies.get(e.id);
      return {
        id: e.id,
        key,
        title: e.title,
        url: e.url,
        venue: e.venue,
        city: e.city,
        category: e.category,
        price: e.price,
        status: e.status,
        sessions: e.sessions,
        firstSeen: e.firstSeen,
        detailAt,
        misses,
        gone,
        shownAs: other ? { title: other.title, sources: other.sources } : null,
        alsoFrom: (visible.get(e.id)?.sources ?? []).filter((name) => name !== source.name),
      };
    })
    .sort((a, b) => Number(a.gone) - Number(b.gone) || soonest(a, b));
}

const FILLER = new Set(
  "a ao aos as com da das de do dos e em na nas no nos o os para por the".split(" "),
);
const words = (s: string) =>
  new Set(
    (fold(s).match(/[\p{L}\d]+/gu) ?? []).filter((w) => !FILLER.has(w) && !/^20\d\d$/.test(w)),
  );
function shared(a: string, b: string) {
  const [x, y] = [words(a), words(b)];
  const [short, long] = x.size <= y.size ? [x, y] : [y, x];
  return { short: [...short], long: [...long] };
}
/** "Andy Sheppard" and "Andy Sheppard Trio": every word of the shorter is in the longer. */
function sameTitle(a: EventItem, b: EventItem): boolean {
  const { short, long } = shared(a.title, b.title);
  const n = short.filter((w) => long.includes(w)).length;
  if (short.length > 0 && n === short.length) return true;
  // Most of them will do when the hour is the same too: "Daqui Fala o Morto" by a "Grupo de Teatro".
  const hour = a.sessions.some(
    (s) => s.start.length > 10 && b.sessions.some((t) => t.start === s.start),
  );
  return hour && n >= 3 && n >= short.length * 0.75;
}
/** The same, and a word may be cut short: "Fábrica Ideias Gaf.Nazaré". */
function sameVenue(a: string, b: string): boolean {
  const { short, long } = shared(a, b);
  const alike = (v: string, w: string) =>
    v === w || (Math.min(v.length, w.length) >= 3 && (v.startsWith(w) || w.startsWith(v)));
  return short.length > 0 && short.every((w) => long.some((v) => alike(v, w)));
}
const sharesSession = (a: EventItem, b: EventItem) =>
  a.sessions.some((s) => b.sessions.some((t) => sameStart(s, t)));

/**
 * One show that two sources list is shown once. All must agree: city, venue, a date with its time,
 * and the title. A show listed twice is a smaller mistake than one that is hidden. The first one
 * found stays, so its link keeps working and nobody is told about it twice.
 */
function withoutCopies(events: EventItem[]) {
  const kept: EventItem[] = [];
  /** By the hidden one's id, the one shown instead. */
  const copies = new Map<number, EventItem>();
  // Once each, and not once for every pair.
  const cities = new Map(events.map((e) => [e, fold(e.city ?? "")]));
  for (const e of events.sort((a, b) => a.id - b.id)) {
    const first = kept.find(
      (k) =>
        cities.get(k) === cities.get(e) &&
        // A source that lists two shows means two shows.
        !k.sources.some((s) => e.sources.includes(s)) &&
        sharesSession(k, e) &&
        sameVenue(k.venue, e.venue) &&
        sameTitle(k, e),
    );
    if (!first) {
      kept.push(e);
      continue;
    }
    copies.set(e.id, first);
    first.sources.push(...e.sources);
    first.price ??= e.price;
    first.image ??= e.image;
    if (!first.description) {
      first.description = e.description;
      first.brief = e.brief;
    }
    // Whoever knows if there are tickets left is the one that sells them.
    if (first.status === "unknown" && e.status !== "unknown") {
      first.status = e.status;
      first.url = e.url;
    }
  }
  return { kept, copies };
}
