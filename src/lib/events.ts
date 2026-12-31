import { CATEGORY_LABELS } from "../../shared/i18n.ts";
import type { EventItem, Session } from "@shared/types";

export type When = "all" | "week" | "weekend" | "month";

export interface Filters {
  q: string;
  categories: string[];
  cities: string[];
  venues: string[];
  when: When;
  hideSoldOut: boolean;
  onlyNew: boolean;
  onlyKnown: boolean;
}

export const NO_FILTERS: Filters = {
  q: "",
  categories: [],
  cities: [],
  venues: [],
  when: "all",
  hideSoldOut: false,
  onlyNew: false,
  onlyKnown: false,
};

/** One event on one day of the calendar. */
export interface Entry {
  day: string;
  event: EventItem;
  session: Session;
}

const NEW_FOR_DAYS = 7;

export const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
export const isWeekend = (day: string) => weekday(day) === 0 || weekday(day) === 6;

export interface Newness {
  what: "event" | "session";
  since: string;
}

/** What is new about these sessions of an event: one that was added to a known show, or all of it. */
export function newness(e: EventItem, sessions: Session[], now: string): Newness | null {
  const recent = (day: string | null | undefined): day is string =>
    !!day && day > addDays(now, -NEW_FOR_DAYS);
  const added = sessions.find((s) => (s.end ?? s.start).slice(0, 10) >= now && recent(s.newSince));
  if (added?.newSince) return { what: "session", since: added.newSince };
  return recent(e.newSince) ? { what: "event", since: e.newSince } : null;
}

/** The best known name in it. 2 and up is "well known". */
const fameOf = (e: EventItem) => e.known[0]?.level ?? 0;

export function period(when: When, now: string): [string, string] | null {
  if (when === "week") return [now, addDays(now, 6)];
  if (when === "month") return [now, addDays(now, 29)];
  if (when === "weekend") {
    const w = weekday(now);
    // On a Sunday the weekend is what is left of it.
    if (w === 0) return [now, now];
    return [addDays(now, 6 - w), addDays(now, 7 - w)];
  }
  return null;
}

export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Places every coming session on its day. A run that has already started sits on today. */
export function entriesOf(events: EventItem[], now: string): Entry[] {
  return events
    .flatMap((event) =>
      event.sessions
        .filter((s) => (s.end ?? s.start).slice(0, 10) >= now)
        .map((session) => {
          const start = session.start.slice(0, 10);
          return { day: start < now ? now : start, event, session };
        }),
    )
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        a.session.start.slice(11).localeCompare(b.session.start.slice(11)) ||
        a.event.title.localeCompare(b.event.title, "pt"),
    );
}

export function filterEntries(entries: Entry[], f: Filters, now: string): Entry[] {
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  const range = period(f.when, now);
  const picked = (chosen: string[], value: string | null) =>
    chosen.length === 0 || (value !== null && chosen.includes(value));
  return entries.filter(({ event: e, session, day }) => {
    if (!picked(f.categories, e.category)) return false;
    if (!picked(f.cities, e.city)) return false;
    if (!picked(f.venues, e.venue)) return false;
    if (f.hideSoldOut && e.status === "sold_out") return false;
    if (f.onlyNew && !newness(e, [session], now)) return false;
    if (f.onlyKnown && fameOf(e) < 2) return false;
    if (range && (day > range[1] || (session.end ?? day) < range[0])) return false;
    if (words.length) {
      const text = fold(
        [
          e.title,
          e.subtitle,
          e.brief.en,
          e.brief.pt,
          ...e.known.map((k) => k.name),
          e.venue,
          e.city,
          CATEGORY_LABELS.en[e.category],
          CATEGORY_LABELS.pt[e.category],
        ].join(" "),
      );
      return words.every((w) => text.includes(w));
    }
    return true;
  });
}

/** Map.groupBy, which Safari before 17.4 does not have. */
export function groupBy<T>(items: T[], keyOf: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups];
}

export function groupByDay(entries: Entry[]): { day: string; entries: Entry[] }[] {
  const days: { day: string; entries: Entry[] }[] = [];
  for (const entry of entries) {
    const last = days.at(-1);
    if (last?.day === entry.day) last.entries.push(entry);
    else days.push({ day: entry.day, entries: [entry] });
  }
  return days;
}

export const countEvents = (entries: Entry[]) => new Set(entries.map((e) => e.event.id)).size;

export const activeCount = (f: Filters) =>
  [
    f.categories.length,
    f.cities.length,
    f.venues.length,
    f.when !== "all",
    f.hideSoldOut,
    f.onlyNew,
    f.onlyKnown,
  ].filter(Boolean).length;

/** Filters as short URL parameters, leaving out whatever is at its default. */
export interface Search {
  q?: string;
  category?: string;
  city?: string;
  venue?: string;
  when?: When;
  available?: 1;
  new?: 1;
  known?: 1;
  view?: "table";
  event?: number;
}

const list = (s: string | undefined) => (s ? s.split("~") : []);
const WHENS: When[] = ["week", "weekend", "month"];

export function parseSearch(raw: Record<string, unknown>): Search {
  // The router reads "?q=2027" as a number and "?q=[1]" as a list.
  const str = (v: unknown) =>
    v === undefined || v === ""
      ? undefined
      : (typeof v === "string" ? v : JSON.stringify(v)).slice(0, 500);
  const s: Search = {};
  const set = <K extends keyof Search>(key: K, value: Search[K] | undefined) => {
    if (value !== undefined) s[key] = value;
  };
  set("q", str(raw.q));
  set("category", str(raw.category));
  set("city", str(raw.city));
  set("venue", str(raw.venue));
  set(
    "when",
    WHENS.find((w) => w === raw.when),
  );
  set("available", raw.available ? 1 : undefined);
  set("new", raw.new ? 1 : undefined);
  set("known", raw.known ? 1 : undefined);
  set("view", raw.view === "table" ? "table" : undefined);
  set("event", Number(raw.event) || undefined);
  return s;
}

export function toFilters(s: Search): Filters {
  return {
    q: s.q ?? "",
    categories: list(s.category),
    cities: list(s.city),
    venues: list(s.venue),
    when: s.when ?? "all",
    hideSoldOut: s.available === 1,
    onlyNew: s.new === 1,
    onlyKnown: s.known === 1,
  };
}

export function fromFilters(f: Filters): Search {
  return parseSearch({
    q: f.q,
    category: f.categories.join("~"),
    city: f.cities.join("~"),
    venue: f.venues.join("~"),
    when: f.when,
    available: f.hideSoldOut,
    new: f.onlyNew,
    known: f.onlyKnown,
  });
}
