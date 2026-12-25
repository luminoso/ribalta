import type { Session } from "../../shared/types.ts";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"];
const MONTH =
  "(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\\b\\.?";
const YEAR = "(?:\\s*(?:de\\s+)?(20\\d{2}))?";
const DAY = "(\\d{1,2})(?!\\d|h|:)";
const DAY_MS = 86_400_000;

export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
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

const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3));

function range(start: string, end: string): Session[] {
  if (end <= start) return [{ start }];
  // Two consecutive days are two performances; anything longer is a run or an exhibition.
  if (addDays(start, 1) === end) return [{ start }, { start: end }];
  return [{ start, end }];
}

/** Reads the dates in one piece of text, in ISO or Portuguese. Returns [] when there are none. */
export function parseDates(raw: string, today: string): Session[] {
  const iso = [...raw.matchAll(/(20\d{2})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/g)].flatMap(
    (m) => {
      const day = makeDay(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return day ? [{ start: m[4] ? `${day}T${m[4]}:${m[5]}` : day }] : [];
    },
  );
  if (iso.length) return iso;

  const text = strip(raw);
  const weekday = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}`).test(text));
  const sessions: Session[] = [];
  let rest = text;
  const take = (pattern: string, use: (m: RegExpMatchArray) => Session[]) => {
    rest = rest.replace(new RegExp(pattern, "g"), (...args) => {
      const groups = args.slice(
        0,
        args.findIndex((a) => typeof a === "number"),
      );
      sessions.push(...use(groups as unknown as RegExpMatchArray));
      return " ";
    });
  };

  take("\\b(\\d{1,2})/(\\d{1,2})/(20\\d{2})\\b", (m) => {
    const day = makeDay(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return day ? [{ start: day }] : [];
  });
  take(
    `\\b${DAY}(?:\\s*(?:de\\s+)?${MONTH}${YEAR})?\\s*(?:a|ate|-|–)\\s*${DAY}\\s*(?:de\\s+)?${MONTH}${YEAR}`,
    (m) => {
      const end = resolve(Number(m[4]), monthIndex(m[5]!), m[6], today, -1);
      if (!end) return [];
      const startMonth = monthIndex(m[2] ?? m[5]!);
      const endYear = Number(end.slice(0, 4));
      const sameYear = makeDay(Number(m[3] ?? endYear), startMonth, Number(m[1]));
      const start =
        sameYear && sameYear > end ? makeDay(endYear - 1, startMonth, Number(m[1])) : sameYear;
      return start ? range(start, end) : [{ start: end }];
    },
  );
  take(`\\bate\\s+(?:ao?\\s+(?:dia\\s+)?)?${DAY}\\s*(?:de\\s+)?${MONTH}${YEAR}`, (m) => {
    const end = resolve(Number(m[1]), monthIndex(m[2]!), m[3], today, -1);
    return end ? (end > today ? [{ start: today, end }] : [{ start: end }]) : [];
  });
  take(`\\b(\\d{1,2}(?:\\s*(?:,|e|\\+)\\s*\\d{1,2})+)\\s*(?:de\\s+)?${MONTH}${YEAR}`, (m) =>
    m[1]!.match(/\d+/g)!.flatMap((d) => {
      const day = resolve(Number(d), monthIndex(m[2]!), m[3], today, -1);
      return day ? [{ start: day }] : [];
    }),
  );
  take(`\\b${DAY}\\s*(?:de\\s+)?${MONTH}${YEAR}`, (m) => {
    const day = resolve(Number(m[1]), monthIndex(m[2]!), m[3], today, weekday);
    return day ? [{ start: day }] : [];
  });
  if (!sessions.length) {
    take(`\\b${MONTH}${YEAR}\\s*(?:a|ate|-|–)\\s*${MONTH}${YEAR}`, (m) => {
      const lastMonth = monthIndex(m[3]!);
      const endFirst = resolve(1, lastMonth, m[4], today, -1);
      if (!endFirst) return [];
      const year = Number(endFirst.slice(0, 4));
      const firstMonth = monthIndex(m[1]!);
      const start = makeDay(firstMonth > lastMonth ? year - 1 : year, firstMonth, 1)!;
      return [{ start, end: isoDay(Date.UTC(year, lastMonth + 1, 0)) }];
    });
  }

  // A time belongs to the date only when the text names a single day.
  const only = sessions[0];
  // "09h00 - 17h00" is one session with a closing time.
  rest = rest.replace(/(\d{1,2}[h:]\d{0,2})\s*[-–]\s*\d{1,2}[h:]\d{0,2}/g, "$1");
  if (sessions.length === 1 && only && !only.end) {
    const times = [...rest.matchAll(/\b([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))/g)];
    const room = /\d\s*(?:h\d*|:\d\d)?\s*[—–]\s*([^—–\n]+)$/.exec(raw.trim())?.[1]?.trim();
    if (times.length) {
      return times.map((t) => ({
        start: `${only.start}T${t[1]!.padStart(2, "0")}:${t[2] ?? t[3] ?? "00"}`,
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

export function lastDate(sessions: Session[]): string {
  return sessions.reduce((max, s) => {
    const day = (s.end ?? s.start).slice(0, 10);
    return day > max ? day : max;
  }, "");
}
