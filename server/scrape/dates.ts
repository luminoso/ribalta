import type { Session } from "../../shared/types.ts";
import { lisbonNow } from "../env.ts";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const WEEKDAY =
  /\b(domingo|segunda|terca|quarta|quinta|sexta|sabado|dom|seg|ter|qua|qui|sex|sab)(-feira)?\b[.,]?/g;
const MONTH =
  "(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\\b\\.?";
const YEAR = "(?:\\s*(?:de\\s+)?(20\\d{2}))?";
const DAY = "(\\d{1,2})(?!\\d|h|:)";
const DAY_MS = 86_400_000;

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => isoDay(dayMs(day) + n * DAY_MS);

const strip = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

function makeDay(year: number, month: number, day: number): string | null {
  const ms = Date.UTC(year, month, day);
  const d = new Date(ms);
  return d.getUTCMonth() === month && d.getUTCDate() === day ? isoDay(ms) : null;
}

/**
 * Listings show what is coming up, so a date with no year belongs to the year that puts it between
 * two months ago and ten months ahead. A stated weekday overrides that.
 */
function resolve(
  day: number,
  month: number,
  year: string | undefined,
  today: string,
  weekday: number,
): string | null {
  if (year) return makeDay(Number(year), month, day);
  const thisYear = Number(today.slice(0, 4));
  const candidates = [thisYear - 1, thisYear, thisYear + 1]
    .map((y) => makeDay(y, month, day))
    .filter((d) => d !== null);
  const from = addDays(today, -60);
  const until = addDays(today, 365);
  const inWindow = candidates.filter((d) => d >= from && d <= until);
  if (weekday >= 0) {
    const match = inWindow.find((d) => new Date(dayMs(d)).getUTCDay() === weekday);
    if (match) return match;
  }
  return inWindow[0] ?? null;
}

/** A range with no year is the one going on today if there is one, else the nearest to come. */
function resolveRange(
  startIn: (year: number) => string | null,
  endIn: (year: number) => string | null,
  endYear: string | undefined,
  today: string,
): [string, string] | null {
  const now = Number(today.slice(0, 4));
  const ranges = (endYear ? [Number(endYear)] : [now - 1, now, now + 1]).flatMap((y) => {
    const end = endIn(y);
    const same = startIn(y);
    const start = same && end && same > end ? startIn(y - 1) : same;
    return start && end ? [[start, end] satisfies [string, string]] : [];
  });
  if (endYear) return ranges[0] ?? null;
  const from = addDays(today, -60);
  return (
    ranges.find(([start, end]) => start <= today && end >= today) ??
    ranges.find(([, end]) => end >= from) ??
    null
  );
}

const monthIndex = (name = "") => MONTHS.indexOf(name.slice(0, 3));

function range(start: string, end: string): Session[] {
  if (end <= start) return [{ start }];
  // Two consecutive days are two performances; anything longer is a run or an exhibition.
  if (addDays(start, 1) === end) return [{ start }, { start: end }];
  return [{ start, end }];
}

/** A day that exists, with a time or without. Formatting any other one throws. */
export const isReal = (s: Session) =>
  [s.start, s.end ?? s.start].every(
    (at) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(at) && !Number.isNaN(dayMs(at.slice(0, 10))),
  );

/** Longer than any list of dates. Some patterns below take the square of the length. */
const MAX_TEXT = 5000;

/** Reads the dates in one piece of text, in ISO or Portuguese, or a timestamp. Returns [] when there are none. */
export const parseDates = (input: string, today: string): Session[] =>
  findDates(input.slice(0, MAX_TEXT), today).filter(isReal);

function findDates(input: string, today: string): Session[] {
  // Seconds since 1970, which is how scripts keep them.
  if (/^[12]\d{9}$/.test(input)) return [{ start: lisbonNow(new Date(Number(input) * 1000)) }];
  const raw = input.replace(/\b(20\d{2})\/(\d{2})\/(\d{2})\b/g, "$1-$2-$3");
  const [, from, until] =
    /^\s*(20\d{2}-\d{2}-\d{2})\s*(?:a|até|-|–)\s*(20\d{2}-\d{2}-\d{2})\s*$/i.exec(raw) ?? [];
  if (from && until) {
    return isReal({ start: from, end: until }) ? range(from, until) : [];
  }
  const iso = [
    ...raw.matchAll(
      /(20\d{2})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?/g,
    ),
  ].flatMap((m) => {
    if (m[6]) return [{ start: lisbonNow(new Date(m[0])) }];
    const day = makeDay(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const timed = m[4] && Number(m[4]) < 24 && Number(m[5]) < 60;
    return day ? [{ start: timed ? `${day}T${m[4]}:${m[5]}` : day }] : [];
  });
  if (iso.length) return iso;

  const text = strip(raw);
  const weekday = WEEKDAYS.indexOf((text.match(WEEKDAY)?.[0] ?? "").slice(0, 3));
  const sessions: Session[] = [];
  let rest = text.replace(WEEKDAY, " ").replace(/\s+/g, " ");
  const take = (pattern: string, use: (m: RegExpMatchArray) => Session[]) => {
    const found = new RegExp(pattern, "g");
    for (const m of rest.matchAll(found)) sessions.push(...use(m));
    rest = rest.replace(found, " ");
  };

  take("\\b(\\d{1,2})/(\\d{1,2})/(20\\d{2})\\b", (m) => {
    const day = makeDay(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return day ? [{ start: day }] : [];
  });
  take(
    `\\b${DAY}(?:\\s*(?:de\\s+)?${MONTH}${YEAR})?\\s*(?:a|ate|-|–)\\s*${DAY}\\s*(?:de\\s+)?${MONTH}${YEAR}`,
    (m) => {
      const [d1, d2] = [Number(m[1]), Number(m[4])];
      const [m1, m2] = [monthIndex(m[2] ?? m[5]), monthIndex(m[5])];
      const found = resolveRange(
        (y) => makeDay(y, m1, d1),
        (y) => makeDay(y, m2, d2),
        m[6],
        today,
      );
      return found ? range(...found) : [];
    },
  );
  take(`\\bate\\s+(?:ao?\\s+(?:dia\\s+)?)?${DAY}\\s*(?:de\\s+)?${MONTH}${YEAR}`, (m) => {
    const end = resolve(Number(m[1]), monthIndex(m[2]), m[3], today, -1);
    return end ? (end > today ? [{ start: today, end }] : [{ start: end }]) : [];
  });
  take(`\\b(\\d{1,2}(?:\\s*(?:,|e|\\+)\\s*\\d{1,2})+)\\s*(?:de\\s+)?${MONTH}${YEAR}`, (m) =>
    (m[1]?.match(/\d+/g) ?? []).flatMap((d) => {
      const day = resolve(Number(d), monthIndex(m[2]), m[3], today, -1);
      return day ? [{ start: day }] : [];
    }),
  );
  take(`\\b${DAY}\\s*(?:de\\s+)?${MONTH}${YEAR}`, (m) => {
    const day = resolve(Number(m[1]), monthIndex(m[2]), m[3], today, weekday);
    return day ? [{ start: day }] : [];
  });
  if (!sessions.length) {
    take(`\\b${MONTH}${YEAR}\\s*(?:a|ate|-|–)\\s*${MONTH}${YEAR}`, (m) => {
      const [m1, m2] = [monthIndex(m[1]), monthIndex(m[3])];
      const found = resolveRange(
        (y) => makeDay(y, m1, 1),
        (y) => isoDay(Date.UTC(y, m2 + 1, 0)),
        m[4],
        today,
      );
      return found ? range(...found) : [];
    });
  }

  // A time belongs to the date only when the text names a single day.
  const only = sessions[0];
  // "09h00 - 17h00" is one session with a closing time.
  rest = rest.replace(/duracao\D{0,15}\d+\s*h\s*\d*/g, " ");
  rest = rest.replace(/(\d{1,2}[h:]\d{0,2})\s*[-–]\s*\d{1,2}[h:]\d{0,2}/g, "$1");
  if (sessions.length === 1 && only && !only.end) {
    const times = [...rest.matchAll(/\b([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))/g)];
    const room = /\d\s*(?:h\d*|:\d\d)?\s*[—–]\s*([^—–\n]+)$/.exec(raw.trim())?.[1]?.trim();
    if (times.length) {
      return times.map((t) => ({
        start: `${only.start}T${(t[1] ?? "").padStart(2, "0")}:${t[2] ?? t[3] ?? "00"}`,
        ...(room ? { room } : {}),
      }));
    }
  }
  return sessions;
}

/** Sorts sessions and drops repeats. */
export function mergeSessions(sessions: Session[]): Session[] {
  const seen = new Map<string, Session>();
  for (const s of sessions) if (!seen.has(s.start)) seen.set(s.start, s);
  return [...seen.values()].sort((a, b) => a.start.localeCompare(b.start));
}

/** One of them may not know the time. */
export const sameStart = (a: Session, b: Session) =>
  a.start === b.start ||
  ((a.start.length === 10 || b.start.length === 10) &&
    a.start.slice(0, 10) === b.start.slice(0, 10));

/**
 * Marks the sessions that a known show did not have before, and keeps the marks it had. When one
 * that was still to come is gone, the show has moved, and the other date is not an extra one.
 */
export function markAdded(
  before: Session[],
  after: Session[],
  today: string,
  comparable: boolean,
): Session[] {
  const lastDay = (s: Session) => (s.end ?? s.start).slice(0, 10);
  // A range that is later given date by date had all of them from the start.
  const within = (old: Session, s: Session) =>
    sameStart(old, s) ||
    (old.end !== undefined &&
      s.start.slice(0, 10) >= old.start.slice(0, 10) &&
      s.start.slice(0, 10) <= lastDay(old));
  const coming = before.filter((old) => lastDay(old) >= today);
  const kept = coming.filter((old) => after.some((s) => within(old, s)));
  const added =
    comparable &&
    (coming.length === 0 ||
      // Today's may have left the listing because it is over.
      (kept.length > 0 && coming.every((old) => kept.includes(old) || lastDay(old) === today)));
  return after.map((s) => {
    const old = before.find((o) => o.start === s.start) ?? before.find((o) => within(o, s));
    // One date that became a range has gained its last day.
    const known = old !== undefined && (old.end !== undefined || s.end === undefined);
    const newSince = known ? old.newSince : added && lastDay(s) >= today ? today : undefined;
    return newSince ? { ...s, newSince } : s;
  });
}

export function lastDate(sessions: Session[]): string {
  return sessions.reduce((max, s) => {
    const day = (s.end ?? s.start).slice(0, 10);
    return day > max ? day : max;
  }, "");
}
