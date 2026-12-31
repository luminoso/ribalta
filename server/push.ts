import type { DatabaseSync } from "node:sqlite";
import * as webpush from "web-push";
import { z } from "zod";
import { messageOf } from "../shared/errors.ts";
import { config, lisbonNow } from "./env.ts";
import { getSetting } from "./db.ts";
import { Json } from "../shared/schemas.ts";
import { createFormat, LANGS, SERVER_TEXT, type Lang } from "../shared/i18n.ts";
import { nextSession, type EventItem } from "../shared/types.ts";

const list = z.array(z.string().max(120)).max(50).default([]);
const PushFilters = z.object({
  categories: list,
  cities: list,
  venues: list,
  lang: z.enum(LANGS).default("en"),
});

/** From one network in an hour. Changing the filters of a subscription does not count. */
export const MAX_SIGN_UPS = 30;
/** With the limit on filters, about 25 MB at the very most. */
export const MAX_SUBSCRIPTIONS = 2000;
export const Subscription = z.object({
  subscription: z.object({
    // Browsers only hand out https endpoints on their own push services.
    endpoint: z.url({ protocol: /^https$/ }).max(1000),
    keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  }),
  filters: PushFilters.refine((f) => JSON.stringify(f).length <= 4000, "Too many filters"),
});

const PUSH_HOSTS =
  /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
/** The server later posts to this address, so it must be a real push service. */
export const isPushService = (endpoint: string) => PUSH_HOSTS.test(new URL(endpoint).hostname);

const Vapid = Json.pipe(z.object({ publicKey: z.string(), privateKey: z.string() }));
export function vapid(db: DatabaseSync) {
  return Vapid.parse(getSetting(db, "vapid", () => JSON.stringify(webpush.generateVAPIDKeys())));
}

const Row = z.object({
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
  filters: Json.pipe(PushFilters),
});
type Row = z.infer<typeof Row>;
const subscribers = (db: DatabaseSync) =>
  z.array(Row).parse(db.prepare("SELECT * FROM push_subscriptions").all());

export interface Message {
  title: string;
  body: string;
  url: string;
}

async function send(db: DatabaseSync, row: Row, message: Message): Promise<boolean> {
  try {
    await webpush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      JSON.stringify(message),
      {
        vapidDetails: { subject: config.vapidSubject, ...vapid(db) },
        TTL: 86_400,
        timeout: 10_000,
      },
    );
    return true;
  } catch (e) {
    const status = e instanceof webpush.WebPushError ? e.statusCode : undefined;
    if (status === 404 || status === 410) {
      db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(row.endpoint);
    } else {
      console.error(`push failed (${status ?? messageOf(e)})`);
    }
    return false;
  }
}

function matches(event: EventItem, filters: z.infer<typeof PushFilters>): boolean {
  const ok = (chosen: string[], value: string | null) =>
    chosen.length === 0 || (value !== null && chosen.includes(value));
  return (
    ok(filters.categories, event.category) &&
    ok(filters.cities, event.city) &&
    ok(filters.venues, event.venue)
  );
}

export function digest(events: EventItem[], lang: Lang): Message {
  const text = SERVER_TEXT[lang];
  const { dayMonth } = createFormat(lang);
  const today = lisbonNow().slice(0, 10);
  const shortDate = (e: EventItem) =>
    dayMonth((nextSession(e.sessions, today) ?? e.sessions[0])?.start ?? today);
  const [first] = events;
  if (events.length === 1 && first) {
    return {
      title: first.title,
      body: [`${shortDate(first)}, ${first.venue}`, first.brief[lang]].filter(Boolean).join("\n"),
      url: `/?event=${first.id}`,
    };
  }
  const lines = events.slice(0, 4).map((e) => `${shortDate(e)}: ${e.title}`);
  if (events.length > 4) lines.push(text.more(events.length - 4));
  return { title: text.newEvents(events.length), body: lines.join("\n"), url: "/?new=1" };
}

/** One digest per subscriber, whatever the number of events. Returns how many were delivered. */
export async function notifyNew(db: DatabaseSync, events: EventItem[]): Promise<number> {
  if (!events.length) return 0;
  const rows = subscribers(db);
  const results = await Promise.all(
    rows.map(async (row) => {
      const { filters } = row;
      const mine = events.filter((e) => matches(e, filters));
      return mine.length ? send(db, row, digest(mine, filters.lang)) : false;
    }),
  );
  return results.filter(Boolean).length;
}

export async function sendTest(db: DatabaseSync): Promise<{ sent: number; total: number }> {
  const rows = subscribers(db);
  const results = await Promise.all(
    rows.map((r) => {
      const text = SERVER_TEXT[r.filters.lang];
      return send(db, r, { title: text.testTitle, body: text.testBody, url: "/" });
    }),
  );
  return { sent: results.filter(Boolean).length, total: rows.length };
}
