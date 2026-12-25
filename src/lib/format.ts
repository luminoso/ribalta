import type { EventItem, Session } from "@shared/types";

const utcNoon = (day: string) => new Date(`${day}T12:00:00Z`);
const fmt = (options: Intl.DateTimeFormatOptions, locale = "pt-PT") => {
  const f = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
  return (day: string) => f.format(utcNoon(day.slice(0, 10))).replace(/\.$/, "");
};

// pt-PT has no short forms in most browsers ("sexta", "26/12"), so these are cut by hand.
const weekdayFull = fmt({ weekday: "long" });
const monthFull = fmt({ month: "long" });
export const weekdayShort = (day: string) => weekdayFull(day).slice(0, 3);
export const monthShort = (day: string) => monthFull(day).slice(0, 3);
export const monthLong = fmt({ month: "long", year: "numeric" });
export const dayMonth = (day: string) => `${Number(day.slice(8, 10))} ${monthShort(day)}`;
export const fullDate = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const shortDate = (day: string) => `${weekdayShort(day)}, ${dayMonth(day)}`;

export const time = (s: Session) => (s.start.length > 10 ? s.start.slice(11) : null);

export function sessionText(s: Session): string {
  if (s.end) return `${dayMonth(s.start)} a ${fullDate(s.end)}`;
  const t = time(s);
  return t ? `${fullDate(s.start)}, ${t}` : fullDate(s.start);
}

export function price(e: EventItem): string | null {
  if (e.price === null) return null;
  const n = Number(e.price);
  if (n === 0) return "Grátis";
  return `desde ${n.toLocaleString("pt-PT", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })} €`;
}

/** "hoje, 09:04", "ontem, 09:04" or "há 3 dias". */
export function ago(iso: string): string {
  const at = new Date(iso);
  const day = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Lisbon" });
  const days = Math.round((Date.parse(day(new Date())) - Date.parse(day(at))) / 86_400_000);
  const clock = at.toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Lisbon",
  });
  if (days <= 0) return `hoje, ${clock}`;
  if (days === 1) return `ontem, ${clock}`;
  return `há ${days} dias`;
}

/** "26 dez, 09:00" */
export function dateTime(iso: string): string {
  const [day = "", clock = ""] = new Date(iso)
    .toLocaleString("sv-SE", { timeZone: "Europe/Lisbon" })
    .split(" ");
  return `${dayMonth(day)}, ${clock.slice(0, 5)}`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
