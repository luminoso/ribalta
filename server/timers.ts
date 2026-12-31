import { Cron } from "croner";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { TimerSettings } from "../shared/types.ts";
import { must } from "../shared/must.ts";
import { Json } from "../shared/schemas.ts";
import { getSetting, setSetting } from "./db.ts";
import { SERVER_TZ } from "./env.ts";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Times look like 09:00");
const minutes = z.number().int().min(0).max(720);
export const TimerInput = z.strictObject({
  readings: z.strictObject({ time, spread: minutes, gap: z.number().int().min(0).max(900) }),
  backups: z.strictObject({
    enabled: z.boolean(),
    time,
    spread: minutes,
    keep: z.number().int().min(1).max(365),
  }),
}) satisfies z.ZodType<TimerSettings>;

const DEFAULTS: TimerSettings = {
  readings: { time: "09:00", spread: 45, gap: 120 },
  backups: { enabled: true, time: "04:00", spread: 30, keep: 5 },
};

/** Looser than TimerInput. What is missing or unreadable gets its default, and the server starts. */
const Stored = Json.pipe(
  z.object({
    readings: z
      .object({
        time: time.catch(DEFAULTS.readings.time),
        spread: z.number().catch(DEFAULTS.readings.spread),
        gap: z.number().catch(DEFAULTS.readings.gap),
      })
      .catch(DEFAULTS.readings),
    backups: z
      .object({
        enabled: z.boolean().catch(DEFAULTS.backups.enabled),
        time: time.catch(DEFAULTS.backups.time),
        spread: z.number().catch(DEFAULTS.backups.spread),
        keep: z.number().catch(DEFAULTS.backups.keep),
      })
      .catch(DEFAULTS.backups),
  }),
);

export const timerSettings = (db: DatabaseSync): TimerSettings =>
  Stored.parse(getSetting(db, "timers", () => JSON.stringify(DEFAULTS)));
export const saveTimerSettings = (db: DatabaseSync, next: TimerSettings) =>
  setSetting(db, "timers", JSON.stringify(next));

/** The latest moment at or before `now` when a clock here showed this time. */
export function latest(time: string, now: Date): Date {
  const [h, m] = time.split(":");
  const cron = new Cron(`0 ${Number(m)} ${Number(h)} * * *`, { timezone: SERVER_TZ, paused: true });
  // One second later, so that the exact moment counts as reached.
  return must(cron.previousRuns(1, new Date(now.getTime() + 1000))[0], `a day with ${time} in it`);
}
function following(time: string, now: Date): Date {
  const [h, m] = time.split(":");
  const cron = new Cron(`0 ${Number(m)} ${Number(h)} * * *`, { timezone: SERVER_TZ, paused: true });
  return must(cron.nextRun(now), `a day with ${time} in it`);
}

/**
 * When to run next: a random moment in the `spread` minutes after `time`. `done` says whether it
 * already ran since the given moment. If not, today's run is still due: later in the window, or
 * right away when the window is over.
 */
export function plan(
  { time, spread }: { time: string; spread: number },
  now: Date,
  done: (since: Date) => boolean,
  random: () => number = Math.random,
): Date {
  const between = (from: number, to: number) => new Date(from + random() * (to - from));
  const start = latest(time, now);
  if (!done(start)) {
    const end = start.getTime() + spread * 60_000;
    return end > now.getTime() ? between(now.getTime(), end) : now;
  }
  const next = following(time, now).getTime();
  return between(next, next + spread * 60_000);
}

export interface Timer {
  next: Date | null;
  /** Reads the settings again. */
  replan: () => void;
  stop: () => void;
}

interface Window {
  time: string;
  spread: number;
}

/** Looks at the clock instead of sleeping until then, so a computer that was suspended catches up. */
export function daily(
  when: () => Window | null,
  doneSince: (since: Date) => boolean,
  run: () => void,
): Timer {
  let used = JSON.stringify(when());
  const planned = (done: (since: Date) => boolean) => {
    const settings = when();
    return settings && plan(settings, new Date(), done);
  };
  const timer: Timer = {
    next: planned(doneSince),
    // A new time counts from the next day it comes round. Saving a setting should start nothing,
    // and one that leaves this timer's time alone must not move today's run.
    replan: () => {
      const settings = JSON.stringify(when());
      if (settings === used) return;
      used = settings;
      timer.next = planned(() => true);
    },
    stop: () => clearInterval(tick),
  };
  const tick = setInterval(() => {
    if (!timer.next || timer.next > new Date()) return;
    try {
      timer.next = planned(() => true);
      run();
    } catch (e) {
      // Such as a full disk. The site can still be read, so it goes on.
      console.error(e);
    }
  }, 5_000);
  return timer;
}
