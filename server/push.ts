import type { DatabaseSync } from "node:sqlite";
import * as webpush from "web-push";
import { z } from "zod";
import { config } from "./env.ts";
import { getSetting } from "./db.ts";
import type { EventItem } from "../shared/types.ts";

const list = z.array(z.string().max(120)).max(50).default([]);
export const PushFilters = z.object({ categories: list, cities: list, venues: list });
export const Subscription = z.object({
  subscription: z.object({
    // Browsers only hand out https endpoints on their own push services.
    endpoint: z.url({ protocol: /^https$/ }).max(1000),
    keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  }),
  filters: PushFilters,
});

const PUSH_HOSTS =
  /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
/** The server later posts to this address, so it must be a real push service. */
export const isPushService = (endpoint: string) => PUSH_HOSTS.test(new URL(endpoint).hostname);

export function vapid(db: DatabaseSync) {
  return JSON.parse(getSetting(db, "vapid", () => JSON.stringify(webpush.generateVAPIDKeys()))) as {
    publicKey: string;
    privateKey: string;
  };
}

interface Row {
  endpoint: string;
  p256dh: string;
  auth: string;
  filters: string;
}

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
    const status = (e as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(row.endpoint);
    } else {
      console.error(`push failed (${status ?? (e as Error).message})`);
    }
    return false;
  }
}

export function matches(event: EventItem, filters: z.infer<typeof PushFilters>): boolean {
  const ok = (chosen: string[], value: string | null) =>
    chosen.length === 0 || (value !== null && chosen.includes(value));
  return (
    ok(filters.categories, event.category) &&
    ok(filters.cities, event.city) &&
    ok(filters.venues, event.venue)
  );
}

const shortDate = (e: EventItem) =>
  new Date(`${e.sessions[0]!.start.slice(0, 10)}T12:00:00Z`).toLocaleDateString("pt-PT", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

export function digest(events: EventItem[]): Message {
  const [first] = events;
  if (events.length === 1 && first) {
    return {
      title: first.title,
      body: `${shortDate(first)}, ${first.venue}`,
      url: `/?evento=${first.id}`,
    };
  }
  const lines = events.slice(0, 4).map((e) => `${shortDate(e)}: ${e.title}`);
  if (events.length > 4) lines.push(`e mais ${events.length - 4}`);
  return { title: `${events.length} novos eventos`, body: lines.join("\n"), url: "/?novos=1" };
}

/** One digest per subscriber, whatever the number of events. Returns how many were delivered. */
export async function notifyNew(db: DatabaseSync, events: EventItem[]): Promise<number> {
  if (!events.length) return 0;
  const rows = db.prepare("SELECT * FROM push_subscriptions").all() as unknown as Row[];
  const results = await Promise.all(
    rows.map((row) => {
      const mine = events.filter((e) => matches(e, PushFilters.parse(JSON.parse(row.filters))));
      return mine.length ? send(db, row, digest(mine)) : false;
    }),
  );
  return results.filter(Boolean).length;
}

export async function sendTest(db: DatabaseSync): Promise<{ sent: number; total: number }> {
  const rows = db.prepare("SELECT * FROM push_subscriptions").all() as unknown as Row[];
  const results = await Promise.all(
    rows.map((r) =>
      send(db, r, {
        title: "Notificação de teste",
        body: "As notificações estão a funcionar.",
        url: "/",
      }),
    ),
  );
  return { sent: results.filter(Boolean).length, total: rows.length };
}
