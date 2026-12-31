import type { Category, EventItem, Session } from "./types.ts";

/** English is the default. Portuguese covers the public pages, the feed and notifications. */
export const LANGS = ["en", "pt"] as const;
export type Lang = (typeof LANGS)[number];

export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);

export const CATEGORY_LABELS: Record<Lang, Record<Category, string>> = {
  en: {
    music: "Music",
    theatre: "Theatre",
    dance: "Dance",
    comedy: "Comedy",
    cinema: "Cinema",
    family: "Family",
    exhibitions: "Exhibitions",
    workshops: "Workshops",
    talks: "Talks",
    other: "Other",
  },
  pt: {
    music: "Música",
    theatre: "Teatro",
    dance: "Dança",
    comedy: "Comédia",
    cinema: "Cinema",
    family: "Família",
    exhibitions: "Exposições",
    workshops: "Workshops",
    talks: "Conversas",
    other: "Outros",
  },
};

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function createFormat(lang: Lang) {
  const locale = lang === "pt" ? "pt-PT" : "en-GB";
  const date = (options: Intl.DateTimeFormatOptions) => {
    const f = new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
    return (day: string) => f.format(new Date(`${day.slice(0, 10)}T12:00:00Z`));
  };
  // pt-PT has no short forms in most browsers ("sexta", "26/12"), so these are cut by hand.
  const weekday = date({ weekday: "long" });
  const month = date({ month: "long" });
  const weekdayShort = (day: string) => weekday(day).slice(0, 3);
  const monthShort = (day: string) => month(day).slice(0, 3);
  const dayMonth = (day: string) => `${Number(day.slice(8, 10))} ${monthShort(day)}`;
  const fullDate = date({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const to = lang === "pt" ? "a" : "to";

  return {
    weekdayShort,
    monthShort,
    dayMonth,
    fullDate,
    monthLong: date({ month: "long", year: "numeric" }),
    shortDate: (day: string) => `${weekdayShort(day)}, ${dayMonth(day)}`,

    sessionText: (s: Session): string => {
      if (s.end) return `${dayMonth(s.start)} ${to} ${fullDate(s.end)}`;
      return s.start.length > 10 ? `${fullDate(s.start)}, ${s.start.slice(11)}` : fullDate(s.start);
    },

    price(e: EventItem): string | null {
      if (e.price === null) return null;
      const n = Number(e.price);
      if (n === 0) return lang === "pt" ? "Grátis" : "Free";
      const amount = n.toLocaleString(locale, {
        minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
      });
      return lang === "pt" ? `desde ${amount} €` : `from €${amount}`;
    },

    /** "today, 09:04", "yesterday, 09:04" or "3 days ago". */
    ago(iso: string): string {
      const [day = "", clock = ""] = lisbon(iso);
      const [now = ""] = lisbon(new Date().toISOString());
      const days = Math.round((Date.parse(now) - Date.parse(day)) / 86_400_000);
      if (days <= 0) return `${lang === "pt" ? "hoje" : "today"}, ${clock}`;
      if (days === 1) return `${lang === "pt" ? "ontem" : "yesterday"}, ${clock}`;
      return lang === "pt" ? `há ${days} dias` : `${days} days ago`;
    },

    /** "26 Dec, 09:00" */
    dateTime(iso: string): string {
      const [day = "", clock = ""] = lisbon(iso);
      return `${dayMonth(day)}, ${clock}`;
    },
  };
}

const lisbon = (iso: string) =>
  new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Lisbon" }).slice(0, 16).split(" ");

/** What the server says itself: page head, plain HTML list, feed and notifications. */
export const SERVER_TEXT = {
  en: {
    description: (area: string) =>
      `Concerts, theatre, dance, cinema and workshops${area && ` in and around ${area}`}, on one page.`,
    list: (area: string) => (area ? `Events in and around ${area}` : "Upcoming events"),
    feed: (area: string) => (area ? `New events: ${area}` : "New events"),
    soldOut: "Sold out",
    newEvents: (n: number) => `${n} new events`,
    more: (n: number) => `and ${n} more`,
    testTitle: "Test notification",
    testBody: "Notifications are working.",
  },
  pt: {
    description: (area: string) =>
      `Concertos, teatro, dança, cinema e workshops${area && ` em ${area} e arredores`}, numa só página.`,
    list: (area: string) => (area ? `Eventos em ${area} e arredores` : "Próximos eventos"),
    feed: (area: string) => (area ? `Novos eventos: ${area}` : "Novos eventos"),
    soldOut: "Esgotado",
    newEvents: (n: number) => `${n} novos eventos`,
    more: (n: number) => `e mais ${n}`,
    testTitle: "Notificação de teste",
    testBody: "As notificações estão a funcionar.",
  },
} as const;
