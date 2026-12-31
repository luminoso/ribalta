import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { messageOf } from "../../shared/errors.ts";
import type { ChangeLog, EventItem, Run, RunSource } from "../../shared/types.ts";
import { must } from "../../shared/must.ts";
import { FetchMode, Json, Parser, Session } from "../../shared/schemas.ts";
import { count } from "../db.ts";
import { config, lisbonNow } from "../env.ts";
import { describeEvents } from "../describe.ts";
import { timerSettings } from "../timers.ts";
import { MAX_MISSES, toEvent, upcomingEvents } from "../events.ts";
import { notifyNew } from "../push.ts";
import { parseWithAi, type AiResult } from "./ai.ts";
import { fold } from "../wiki.ts";
import { addDays, lastDate, markAdded, mergeSessions, sameStart } from "./dates.ts";
import { fetchPage, visit, type Visit } from "./fetch.ts";
import { fetchPosters } from "./posters.ts";
import {
  categorize,
  nextPage,
  parseDetail,
  parseListing,
  saysEmpty,
  Recipe,
  type Detail,
  type Parsed,
} from "./recipe.ts";

const DETAIL_MAX_AGE_DAYS = 7;
const DESCRIBE_FIRST = 10;
/** Between requests to one site. Tests set it to 0. */
const PAUSE_MS = Number(process.env.SCRAPE_PAUSE_MS ?? 700);

export const SourceRecord = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  enabled: z.number(),
  fetch_mode: FetchMode,
  parser: Parser,
  recipe: z.string(),
  ai_hint: z.string(),
  ai_hash: z.string().nullable(),
  ai_result: z.string().nullable(),
  baselined: z.number(),
});
export type SourceRecord = z.infer<typeof SourceRecord>;
export const findSource = (db: DatabaseSync, id: string) =>
  SourceRecord.optional().parse(db.prepare("SELECT * FROM sources WHERE id = ?").get(id));

const EventRecord = z.object({
  id: z.number(),
  url: z.string(),
  status: z.string(),
  sessions: Json.pipe(z.array(Session)),
  listed_dates: z.string(),
  detail_at: z.string().nullable(),
  last_date: z.string(),
  first_seen: z.string(),
  announced_at: z.string().nullable(),
  image: z.string().nullable(),
  category: z.string(),
  venue: z.string(),
});
const Dates = Json.pipe(z.array(z.string()));
const Tracked = z.array(z.object({ id: z.number(), title: z.string(), misses: z.number() }));
const Misses = z.object({ m: z.number().nullable() });

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Between half and one and a half times as long, so requests do not tick like a clock. */
const roughly = (ms: number) => ms * (0.5 + Math.random());

/**
 * The event's own page has times and rooms, so it wins. The exception is a listing that shows a
 * range when that page names one day only: that day is the opening, not the whole run.
 */
function chooseSessions(listed: Parsed["sessions"], detail: Parsed["sessions"]) {
  if (!detail.length) return listed;
  if (detail.length === 1 && listed.some((s) => s.end)) return listed;
  return detail;
}

/** With their hour. An open run ("até 15 dezembro") starts today every day, so its end stands for it. */
const datesOf = (sessions: Parsed["sessions"]) =>
  JSON.stringify(sessions.map((s) => s.end?.slice(0, 10) ?? s.start));

/** Different dates, not counting those that have passed: they drop off listings by themselves. */
function datesDiffer(before: string, after: string, today: string, daysOnly = false): boolean {
  const coming = (dates: string) =>
    JSON.stringify(
      Dates.parse(dates || "[]")
        .filter((d) => d.slice(0, 10) >= today)
        .map((d) => (daysOnly ? d.slice(0, 10) : d)),
    );
  return coming(before) !== coming(after);
}

/** Its name and place, without what an extra session adds to the title. */
const showOf = (i: Parsed) =>
  [`${i.title} ${i.subtitle ?? ""}`, i.venue ?? "", i.city ?? ""]
    .map((s) =>
      fold(s)
        .replace(/\b(sess(ao|oes)|datas?) extras?\b|\bnovas? (sess(ao|oes)|datas?)\b/g, "")
        .replace(/[^\p{L}\d]+/gu, " ")
        .trim(),
    )
    .join("|");

/** One tour can come to a venue a few times. More links than this means the rule is wrong. */
const MAX_FOLLOWED = 5;

/** The event's own page, and the pages its rules say to follow from there. */
async function readDetail(
  url: string,
  mode: SourceRecord["fetch_mode"],
  recipe: Recipe,
  today: string,
  site: Visit,
): Promise<Detail & { url: string }> {
  const page = async (at: string) =>
    parseDetail((await fetchPage(at, mode, site.links)).html, recipe, today, at);
  const first = await page(url);
  if (first.follow.length > MAX_FOLLOWED) throw new Error("its rules follow too many links");
  const more: Detail[] = [];
  for (const link of first.follow) {
    await pause(roughly(PAUSE_MS));
    more.push(await page(link));
  }
  const sessions = mergeSessions(more.flatMap((d) => d.sessions));
  const prices = more.flatMap((d) => (d.price === null ? [] : [Number(d.price)]));
  const best = (key: "description" | "image" | "category" | "venue") =>
    more.find((d) => d[key])?.[key] ?? first[key];
  return {
    sessions: sessions.length ? sessions : first.sessions,
    description: best("description"),
    price: prices.length ? String(Math.min(...prices)) : first.price,
    image: best("image"),
    category: best("category"),
    venue: best("venue"),
    follow: first.follow,
    // With several, only the first page leads to all of them.
    url: (first.follow.length === 1 && first.follow[0]) || url,
  };
}

/** More than this means that the rule for the next page is wrong. */
const MAX_PAGES = 40;

/** One that fails is an error: its events would look withdrawn. */
async function otherPages(first: string, source: SourceRecord, recipe: Recipe, site: Visit) {
  const pages: string[] = [];
  const seen = new Set([source.url]);
  let next = nextPage(first, recipe, source.url);
  while (next && !seen.has(next)) {
    if (seen.size >= MAX_PAGES) throw new Error(`The listing has more than ${MAX_PAGES} pages`);
    seen.add(next);
    await pause(roughly(PAUSE_MS));
    const { html } = await fetchPage(next, source.fetch_mode, site.links);
    pages.push(html);
    next = nextPage(html, recipe, next);
  }
  return pages;
}

async function readListing(db: DatabaseSync, source: SourceRecord, today: string, site: Visit) {
  const recipe = Recipe.parse(JSON.parse(source.recipe));
  const parse = async (
    html: string,
  ): Promise<Pick<AiResult, "items" | "cost" | "warnings" | "mayBeEmpty">> => {
    if (source.parser === "ai") {
      const r = await parseWithAi(db, html, source.url, source.ai_hint, today, {
        hash: source.ai_hash,
        result: source.ai_result,
      });
      db.prepare("UPDATE sources SET ai_hash = ?, ai_result = ? WHERE id = ?").run(
        r.hash,
        r.saved,
        source.id,
      );
      return r;
    }
    return {
      items: parseListing(html, recipe, source.url, today),
      cost: 0,
      warnings: [],
      mayBeEmpty: saysEmpty(html, recipe),
    };
  };

  let page = await fetchPage(source.url, source.fetch_mode, site.listing);
  let parsed = await parse(page.html);
  // Some sites answer 200 with an empty shell, which only a real browser fills in.
  if (
    !parsed.items.length &&
    !parsed.mayBeEmpty &&
    source.fetch_mode === "auto" &&
    page.via === "direct" &&
    config.byparrUrl
  ) {
    try {
      const rendered = await fetchPage(source.url, "byparr", site.listing);
      const again = await parse(rendered.html);
      parsed = { ...again, cost: again.cost + parsed.cost };
      page = rendered;
    } catch (e) {
      // The page itself did load, so "no events found" stays the headline.
      parsed.warnings.push(`Byparr did not help: ${messageOf(e)}`);
    }
  }
  db.prepare("UPDATE sources SET snapshot = ?, snapshot_at = ?, snapshot_via = ? WHERE id = ?").run(
    page.html,
    new Date().toISOString(),
    page.via,
    source.id,
  );
  if (source.parser === "rules") {
    const pages = await otherPages(page.html, source, recipe, site);
    if (pages.length) {
      parsed.items = parseListing([page.html, ...pages], recipe, source.url, today);
    }
  }
  return { ...parsed, via: page.via, recipe };
}

async function runSource(
  db: DatabaseSync,
  source: SourceRecord,
  runId: number,
): Promise<{ result: RunSource; fresh: EventItem[] }> {
  const started = Date.now();
  const today = lisbonNow().slice(0, 10);
  const changes: ChangeLog = {
    new: [],
    returned: [],
    soldOut: [],
    onSale: [],
    moved: [],
    gone: [],
  };
  const fresh: EventItem[] = [];
  const site = visit();
  const result: RunSource = {
    runId,
    sourceId: source.id,
    sourceName: source.name,
    startedAt: new Date(started).toISOString(),
    ok: false,
    via: null,
    ms: 0,
    listed: 0,
    excluded: 0,
    cost: 0,
    error: null,
    warnings: [],
    changes,
  };

  try {
    const { items, via, cost, warnings, recipe, mayBeEmpty } = await readListing(
      db,
      source,
      today,
      site,
    );
    result.via = via;
    result.cost = cost;
    result.warnings.push(...warnings);
    result.listed = items.length;
    result.excluded = items.filter((i) => i.excludedBy).length;
    // Never read an empty page as "everything was cancelled", unless it says so itself.
    if (!items.length && !mayBeEmpty) {
      throw new Error(
        "The page loaded but no events were found. The layout may have changed, or nothing is listed",
      );
    }
    for (const i of items) {
      if (!i.problem) continue;
      const page = i.url ? `. ${i.url}` : "";
      result.warnings.push(`Skipped "${i.title || "untitled card"}": ${i.problem}${page}`);
    }

    const byKey = db.prepare("SELECT * FROM events WHERE key = ?");
    const find = (key: string) => EventRecord.optional().parse(byKey.get(key));
    const stored = (id: number) =>
      toEvent(must(db.prepare("SELECT * FROM events WHERE id = ?").get(id), `event ${id}`));
    const present = new Set<number>();
    // After a change of parser or key rule the same events come back under new keys. This reading
    // swaps them in quietly and drops the old copies at once.
    const replacing =
      !source.baselined &&
      db.prepare("SELECT 1 FROM event_sources WHERE source_id = ?").get(source.id) !== undefined;
    for (const item of items) {
      // One without a link has a problem already.
      if (item.excludedBy || item.problem || item.url === null) continue;
      const known = find(item.key);
      const listedDates = datesOf(item.sessions);
      const relisted = known !== undefined && datesDiffer(known.listed_dates, listedDates, today);
      const moved =
        known !== undefined && datesDiffer(known.listed_dates, listedDates, today, true);

      let detail: Awaited<ReturnType<typeof readDetail>> | null = null;
      const stale = !known?.detail_at || known.detail_at < addDays(today, -DETAIL_MAX_AGE_DAYS);
      const over = item.sessions.length > 0 && lastDate(item.sessions) < today;
      if (over && !known) continue;
      if (recipe.detail && source.parser === "rules" && !over && (stale || relisted)) {
        await pause(roughly(PAUSE_MS));
        try {
          detail = await readDetail(item.url, source.fetch_mode, recipe, today, site);
        } catch (e) {
          result.warnings.push(`No details for "${item.title}": ${messageOf(e)}. ${item.url}`);
        }
      }

      // The event's own page often has a larger poster. It stays until that page is read again.
      const image =
        (recipe.detail?.image && source.parser === "rules" && (detail?.image ?? known?.image)) ||
        item.image;
      const category =
        (recipe.detail?.category &&
          source.parser === "rules" &&
          (detail?.category ?? known?.category)) ||
        item.category;
      const url =
        (recipe.detail?.follow && source.parser === "rules" && (detail?.url ?? known?.url)) ||
        item.url;
      const venue =
        (recipe.detail?.venue && source.parser === "rules" && (detail?.venue ?? known?.venue)) ||
        item.venue ||
        source.name;
      const sessions = chooseSessions(item.sessions, detail?.sessions ?? []);
      if (!known && !sessions.length) {
        // Ticketline lists a tour at a venue for as long as it has dates anywhere.
        const why = detail
          ? "its page has no date at this venue. It may be over, or a tour that is now elsewhere"
          : "no date found";
        result.warnings.push(`Skipped "${item.title}": ${why}. ${item.url}`);
        continue;
      }
      // Without a fresh detail page, unchanged listing dates must not wipe the known times.
      // Neither must another hour, when the event's page has the full list and could not be read.
      const paged = recipe.detail?.date !== undefined && source.parser === "rules";
      const rewrite =
        sessions.length > 0 && (!known || detail !== null || moved || (relisted && !paged));
      const last = known && !rewrite ? known.last_date : lastDate(sessions);
      const past = last < today;
      if (!known && past) continue;

      db.exec("BEGIN");
      try {
        let id: number;
        if (!known) {
          // Some sites give an extra session a listing of its own, next to the first one.
          const extra =
            source.baselined === 1 &&
            items.some((other) => {
              if (other.key === item.key || showOf(other) !== showOf(item)) return false;
              const first = find(other.key);
              return (
                first !== undefined &&
                first.first_seen < today &&
                first.last_date >= today &&
                !first.sessions.some((a) => sessions.some((b) => sameStart(a, b)))
              );
            });
          const inserted = db
            .prepare(
              `INSERT INTO events (key, title, subtitle, venue, city, category, description, image,
                 url, price, status, sessions, last_date, listed_dates, first_seen, announced_at, detail_at, summary)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              item.key,
              item.title,
              item.subtitle,
              venue,
              item.city,
              categorize(category, item.title),
              detail?.description ?? item.summary,
              image,
              url,
              detail?.price ?? item.price,
              item.status,
              JSON.stringify(extra ? sessions.map((s) => ({ ...s, newSince: today })) : sessions),
              last,
              listedDates,
              today,
              source.baselined ? today : null,
              detail ? today : null,
              item.summary,
            );
          id = Number(inserted.lastInsertRowid);
        } else {
          id = known.id;
          const { m } = Misses.parse(
            db.prepare("SELECT min(misses) AS m FROM event_sources WHERE event_id = ?").get(id),
          );
          const returned = !past && ((m !== null && m >= MAX_MISSES) || known.last_date < today);
          db.prepare(
            `UPDATE events SET title = ?, subtitle = ?, venue = ?, city = ?, category = ?,
               description = coalesce(?, description), image = ?, url = ?,
               price = coalesce(?, price), status = ?, listed_dates = ?,
               detail_at = ?, announced_at = ?, summary = ? WHERE id = ?`,
          ).run(
            item.title,
            item.subtitle,
            venue,
            item.city,
            categorize(category, item.title),
            detail?.description ?? (recipe.detail ? null : item.summary),
            image,
            url,
            detail?.price ?? item.price,
            item.status,
            listedDates,
            // Dates that changed without their times are asked for again next time.
            detail ? today : relisted ? null : known.detail_at,
            returned && source.baselined ? today : known.announced_at,
            item.summary,
            id,
          );
          if (rewrite) {
            // Times from the event's page say nothing new when only the listing was known.
            const comparable = source.baselined === 1 && (moved || known.detail_at !== null);
            db.prepare("UPDATE events SET sessions = ?, last_date = ? WHERE id = ?").run(
              JSON.stringify(markAdded(known.sessions, sessions, today, comparable)),
              last,
              id,
            );
          }
          if (returned) {
            if (!replacing) changes.returned.push(item.title);
          } else if (known.status !== item.status && known.status !== "unknown") {
            changes[item.status === "sold_out" ? "soldOut" : "onSale"].push(item.title);
          } else if (
            rewrite &&
            datesDiffer(datesOf(known.sessions), datesOf(sessions), today, true)
          ) {
            changes.moved.push(item.title);
          }
          if (returned && source.baselined) {
            fresh.push(stored(id));
          }
        }
        if (!known) {
          if (!replacing) changes.new.push(item.title);
          if (source.baselined) {
            fresh.push(stored(id));
          }
        }
        db.prepare(
          `INSERT INTO event_sources (event_id, source_id) VALUES (?, ?)
           ON CONFLICT DO UPDATE SET misses = 0`,
        ).run(id, source.id);
        present.add(id);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }

    const tracked = Tracked.parse(
      db
        .prepare(
          `SELECT e.id, e.title, es.misses FROM event_sources es JOIN events e ON e.id = es.event_id
         WHERE es.source_id = ? AND e.last_date >= ? AND es.misses < ?`,
        )
        .all(source.id, today, MAX_MISSES),
    );
    for (const t of tracked) {
      if (present.has(t.id)) continue;
      db.prepare("UPDATE event_sources SET misses = ? WHERE event_id = ? AND source_id = ?").run(
        replacing ? MAX_MISSES : t.misses + 1,
        t.id,
        source.id,
      );
      if (replacing) continue;
      const listing = "SELECT count(*) AS n FROM event_sources WHERE event_id = ? AND misses < ?";
      if (count(db, listing, t.id, MAX_MISSES) === 0) changes.gone.push(t.title);
    }
    // Not if the parser or rules were changed while this reading was under way.
    db.prepare("UPDATE sources SET baselined = 1 WHERE id = ? AND parser = ? AND recipe = ?").run(
      source.id,
      source.parser,
      source.recipe,
    );
    result.ok = true;
    result.warnings.push(...(await fetchPosters(db, source.id, today, PAUSE_MS * 2, site)));
  } catch (e) {
    result.error = messageOf(e);
  }
  result.ms = Date.now() - started;
  return { result, fresh };
}

let running = false;
export const isRunning = () => running;

export const anyEnabled = (db: DatabaseSync) =>
  db.prepare("SELECT 1 FROM sources WHERE enabled = 1").get() !== undefined;

/** Runs every enabled source, or just one. Returns null when a run is already in progress. */
export function startRun(
  db: DatabaseSync,
  trigger: Run["trigger"],
  sourceId?: string,
  startedBy: string | null = null,
): { runId: number; done: Promise<void>; described: Promise<void> } | null {
  if (running) return null;
  const sources = z
    .array(SourceRecord)
    .parse(
      db
        .prepare(
          sourceId
            ? "SELECT * FROM sources WHERE id = ?"
            : "SELECT * FROM sources WHERE enabled = 1 ORDER BY position, id",
        )
        .all(...(sourceId ? [sourceId] : [])),
    );
  running = true;
  const runId = Number(
    db
      .prepare(
        "INSERT INTO runs (trigger, started_at, status, only_source, started_by) VALUES (?, ?, 'running', ?, ?)",
      )
      .run(trigger, new Date().toISOString(), sourceId ?? null, startedBy).lastInsertRowid,
  );

  let background: Promise<unknown> = Promise.resolve();
  const work = async () => {
    const fresh = new Map<number, EventItem>();
    let failed = 0;
    // Someone who pressed a button is waiting. The timer is not.
    const gap = trigger === "schedule" ? timerSettings(db).readings.gap * 1000 : 0;
    for (const [i, source] of sources.entries()) {
      if (i > 0 && gap) await pause(gap * (0.25 + 0.75 * Math.random()));
      const { result: r, fresh: found } = await runSource(db, source, runId);
      if (!r.ok) failed++;
      for (const e of found) fresh.set(e.id, e);
      db.prepare(
        `INSERT INTO run_sources (run_id, source_id, source_name, started_at, ok, via, ms, listed,
           excluded, error, warnings, changes, change_count, cost)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        runId,
        r.sourceId,
        r.sourceName,
        r.startedAt,
        r.ok ? 1 : 0,
        r.via,
        r.ms,
        r.listed,
        r.excluded,
        r.error,
        JSON.stringify(r.warnings),
        JSON.stringify(r.changes),
        Object.values(r.changes).flat().length,
        r.cost,
      );
      console.log(
        `${r.sourceId}: ${r.ok ? "ok" : `FAILED ${r.error}`}, ${r.listed} listed, ${r.changes.new.length} new, ${r.ms} ms`,
      );
    }
    // A handful of new events is described first, so a notification can say what they are about.
    const ids = [...fresh.keys()];
    let aboutCost = 0;
    if (ids.length > 0 && ids.length <= DESCRIBE_FIRST) aboutCost = await describeEvents(db, ids);
    const notified = await notifyNew(
      db,
      upcomingEvents(db).filter((e) => fresh.has(e.id)),
    );
    const status = failed === 0 ? "ok" : failed === sources.length ? "failed" : "partial";
    db.prepare("UPDATE runs SET finished_at = ?, status = ?, notified = ? WHERE id = ?").run(
      new Date().toISOString(),
      status,
      notified,
      runId,
    );
    // The others follow in the background: Wikipedia sets the pace, and the site can wait for it.
    background = describeEvents(db).then((cost) =>
      db.prepare("UPDATE runs SET about_cost = ? WHERE id = ?").run(aboutCost + cost, runId),
    );
  };
  const done = work()
    .catch((e: unknown) => {
      console.error("run crashed", e);
      db.prepare("UPDATE runs SET finished_at = ?, status = 'failed' WHERE id = ?").run(
        new Date().toISOString(),
        runId,
      );
    })
    .finally(() => {
      running = false;
    });
  return { runId, done, described: done.then(() => background).then(() => {}) };
}

/** A run that a restart cut short would otherwise look like it never ends. */
export function closeInterruptedRuns(db: DatabaseSync): void {
  db.prepare(
    "UPDATE runs SET status = 'failed', finished_at = started_at WHERE status = 'running'",
  ).run();
}
