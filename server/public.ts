import type { DatabaseSync } from "node:sqlite";
import { CHANGE_KINDS } from "../shared/types.ts";
import type { ChangeLog, EventItem, PublicStatus } from "../shared/types.ts";
import { config, lisbonNow } from "./env.ts";
import { MAX_MISSES, upcomingEvents } from "./events.ts";

const escape = (s: string) =>
  s
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");

const longDate = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("pt-PT", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const when = (e: EventItem) =>
  e.sessions
    .map((s) => {
      const time = s.start.length > 10 ? `, ${s.start.slice(11)}` : "";
      return s.end ? `${longDate(s.start)} a ${longDate(s.end)}` : `${longDate(s.start)}${time}`;
    })
    .join("; ");

const line = (e: EventItem) =>
  [when(e), e.venue, e.city, e.status === "sold_out" ? "Esgotado" : null]
    .filter(Boolean)
    .join(" · ");

/**
 * The page is drawn by JavaScript. This gives everything else (feed readers, search engines,
 * changedetection.io) the same list in plain HTML.
 */
export function withEventList(html: string, db: DatabaseSync): string {
  const items = upcomingEvents(db)
    .map(
      (e) =>
        `<li><a href="${escape(e.url)}">${escape(e.title)}</a>${e.subtitle ? `, ${escape(e.subtitle)}` : ""}<br>${escape(line(e))}</li>`,
    )
    .join("\n");
  const list = `<noscript><h1>Eventos em ${escape(config.area)} e arredores</h1><ul>${items}</ul></noscript>`;
  return html.replace("<!--event-list-->", () => list);
}

/** The latest 100 announced events. An event's entry updates when it sells out. */
export function atomFeed(db: DatabaseSync, origin: string): string {
  const events = upcomingEvents(db)
    .filter((e) => e.newSince)
    .sort((a, b) => b.newSince!.localeCompare(a.newSince!) || b.id - a.id)
    .slice(0, 100);
  const updated = `${events[0]?.newSince ?? lisbonNow().slice(0, 10)}T00:00:00Z`;
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="pt-PT">
  <title>Novos eventos: ${escape(config.area)}</title>
  <id>${origin}/</id>
  <link rel="self" href="${origin}/feed.xml"/>
  <link href="${origin}/"/>
  <updated>${updated}</updated>
  <author><name>local-events</name></author>
${events
  .map(
    (e) => `  <entry>
    <id>${origin}/?evento=${e.id}</id>
    <title>${escape(e.title)}</title>
    <link href="${escape(e.url)}"/>
    <updated>${e.newSince}T00:00:00Z</updated>
    <category term="${escape(e.category)}"/>
    <summary>${escape([line(e), e.description?.slice(0, 400)].filter(Boolean).join("\n\n"))}</summary>
  </entry>`,
  )
  .join("\n")}
</feed>`;
}

function tally(values: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return counts;
}

export function publicStatus(
  db: DatabaseSync,
  nextRun: Date | null,
  running: boolean,
): PublicStatus {
  const today = lisbonNow().slice(0, 10);
  const events = upcomingEvents(db);
  const sources = db
    .prepare("SELECT id, name, url, enabled FROM sources ORDER BY position, id")
    .all() as { id: string; name: string; url: string; enabled: number }[];
  const history = db.prepare(
    "SELECT started_at, listed, ok FROM run_sources WHERE source_id = ? ORDER BY run_id DESC LIMIT 30",
  );
  const marks = db.prepare(
    `SELECT max(started_at) FILTER (WHERE ok = 1) AS success,
            max(started_at) FILTER (WHERE change_count > 0) AS change
     FROM run_sources WHERE source_id = ?`,
  );
  const upcoming = db.prepare(
    `SELECT count(*) AS n FROM event_sources es JOIN events e ON e.id = es.event_id
     WHERE es.source_id = ? AND es.misses < ? AND e.last_date >= ?`,
  );
  const changes = (
    db
      .prepare(
        `SELECT started_at, source_name, changes FROM run_sources
         WHERE change_count > 0 AND change_count <= 40 ORDER BY run_id DESC, started_at DESC LIMIT 60`,
      )
      .all() as { started_at: string; source_name: string; changes: string }[]
  )
    .flatMap((r) => {
      const log = JSON.parse(r.changes) as ChangeLog;
      return CHANGE_KINDS.flatMap((kind) =>
        log[kind].map((title) => ({ at: r.started_at, source: r.source_name, kind, title })),
      );
    })
    .slice(0, 40);

  return {
    area: config.area,
    version: config.version,
    nextRun: nextRun?.toISOString() ?? null,
    running,
    upcoming: events.length,
    sources: sources.map((s) => {
      const rows = history.all(s.id) as { started_at: string; listed: number; ok: number }[];
      const m = marks.get(s.id) as { success: string | null; change: string | null };
      return {
        id: s.id,
        name: s.name,
        url: s.url,
        paused: s.enabled === 0,
        lastChecked: rows[0]?.started_at ?? null,
        lastSuccess: m.success,
        lastChange: m.change,
        ok: rows[0] ? rows[0].ok === 1 : null,
        upcoming: (upcoming.get(s.id, MAX_MISSES, today) as { n: number }).n,
        history: rows
          .map((r) => ({ at: r.started_at, listed: r.listed, ok: r.ok === 1 }))
          .reverse(),
      };
    }),
    byMonth: [...tally(events.map((e) => e.sessions[0]!.start.slice(0, 7)))].map(
      ([month, count]) => ({
        month,
        count,
      }),
    ),
    byCategory: [...tally(events.map((e) => e.category))]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    changes,
  };
}
