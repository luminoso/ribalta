import type { DatabaseSync } from "node:sqlite";
import { nextSession, type EventItem, type Session, type SourceEvent } from "../shared/types.ts";
import { briefOf } from "./brief.ts";
import type { About } from "./describe.ts";
import { lisbonNow } from "./env.ts";
import { sameStart } from "./scrape/dates.ts";
import { fold } from "./wiki.ts";

/** Runs in a row an event may be missing from a source before it counts as withdrawn. */
export const MAX_MISSES = 4;

/**
 * The extension is for CrowdSec and the like. They tell pictures from pages by it, and ban a
 * visitor who opens a hundred "pages" at once.
 */
const posterPath = (id: number, type: string, version: number) =>
  `/posters/${id}.${type === "image/jpeg" ? "jpg" : type.replace("image/", "")}?v=${version}`;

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
    image: row.poster_type
      ? posterPath(row.id as number, row.poster_type as string, row.poster_version as number)
      : null,
    url: row.url as string,
    price: row.price as string | null,
    status: row.status as EventItem["status"],
    sessions: JSON.parse(row.sessions as string) as Session[],
    newSince: row.announced_at as string | null,
    firstSeen: row.first_seen as string,
    sources: row.sources ? (row.sources as string).split(",") : [],
  };
}

const byNext = (today: string) => {
  const at = (e: Pick<EventItem, "sessions">) => nextSession(e.sessions, today)?.start ?? "";
  return (a: Pick<EventItem, "sessions">, b: Pick<EventItem, "sessions">) =>
    at(a).localeCompare(at(b));
};

/** Everything still to come that at least one source still lists. */
export const upcomingEvents = (db: DatabaseSync): EventItem[] => joinedEvents(db).shown;

function joinedEvents(db: DatabaseSync): { shown: EventItem[]; copies: Map<number, EventItem> } {
  const today = lisbonNow().slice(0, 10);
  const events = (
    db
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
      .all(MAX_MISSES, today) as Record<string, unknown>[]
  ).map(toEvent);
  const { kept, copies } = withoutCopies(events);
  kept.sort(byNext(today));
  return { shown: kept, copies };
}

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
    .all(source.id, today) as Record<string, unknown>[];
  return rows
    .map((row) => {
      const e = toEvent(row);
      const misses = row.misses as number;
      const gone = misses >= MAX_MISSES;
      const other = gone ? undefined : copies.get(e.id);
      return {
        id: e.id,
        key: row.key as string,
        title: e.title,
        url: e.url,
        venue: e.venue,
        city: e.city,
        category: e.category,
        price: e.price,
        status: e.status,
        sessions: e.sessions,
        firstSeen: e.firstSeen,
        detailAt: row.detail_at as string | null,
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
  for (const e of events.sort((a, b) => a.id - b.id)) {
    const first = kept.find(
      (k) =>
        fold(k.city ?? "") === fold(e.city ?? "") &&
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
