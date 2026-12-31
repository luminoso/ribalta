import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { CATEGORY_LABELS, createFormat, SERVER_TEXT, type Lang } from "../shared/i18n.ts";
import { CHANGE_KINDS, nextSession } from "../shared/types.ts";
import { ChangeLog, Json } from "../shared/schemas.ts";
import type { EventItem, PublicStatus } from "../shared/types.ts";
import { count, remembered } from "./db.ts";
import { config, lisbonNow } from "./env.ts";
import { MAX_MISSES, upcomingEvents } from "./events.ts";
import { siteInfo } from "./site.ts";

/** Slow to make, and every page needs one for each event. */
const FORMATS = { en: createFormat("en"), pt: createFormat("pt") };

const escape = (s: string) =>
  s
    .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");

const line = (e: EventItem, lang: Lang) =>
  [
    e.sessions.map(FORMATS[lang].sessionText).join("; "),
    e.venue,
    e.city,
    e.status === "sold_out" ? SERVER_TEXT[lang].soldOut : null,
  ]
    .filter(Boolean)
    .join(" · ");

/** What chat apps and social sites show for a link: the event it opens, or the site. */
function linkPreview(db: DatabaseSync, event: EventItem | undefined, lang: Lang, origin: string) {
  const site = siteInfo(db);
  const next = event && nextSession(event.sessions, lisbonNow().slice(0, 10));
  const place =
    event?.city && !event.venue.includes(event.city)
      ? `${event.venue}, ${event.city}`
      : event?.venue;
  const tags = {
    "og:type": "website",
    "og:site_name": site.name,
    "og:locale": lang === "pt" ? "pt_PT" : "en_GB",
    "og:title": event?.title ?? site.name,
    "og:description": event
      ? [next && FORMATS[lang].sessionText(next), place, event.brief[lang]]
          .filter(Boolean)
          .join(" · ")
      : SERVER_TEXT[lang].description(site.area),
    // Previews need the whole address.
    "og:image": `${origin}${event?.image ?? "/share.jpg"}`,
  };
  return (
    Object.entries(tags)
      .map(([name, value]) => `<meta property="${name}" content="${escape(value)}" />`)
      // Posters are tall, and the large kind would cut them.
      .concat(
        `<meta name="twitter:card" content="${event?.image ? "summary" : "summary_large_image"}" />`,
      )
      .join("\n    ")
  );
}

const itemsIn = (lang: Lang) =>
  remembered((db) =>
    upcomingEvents(db)
      .map(
        (e) =>
          `<li><a href="${escape(e.url)}">${escape(e.title)}</a>${e.subtitle ? `, ${escape(e.subtitle)}` : ""}<br>${escape(line(e, lang))}${e.brief[lang] ? `<br>${escape(e.brief[lang])}` : ""}</li>`,
      )
      .join("\n"),
  );
const ITEMS = { en: itemsIn("en"), pt: itemsIn("pt") };

/**
 * The page is drawn by JavaScript. This gives everything else (feed readers, search engines,
 * changedetection.io) the same list in plain HTML, and sets the head in the reader's language.
 */
export function renderPage(
  html: string,
  db: DatabaseSync,
  lang: Lang,
  origin: string,
  eventId?: number,
): string {
  const text = SERVER_TEXT[lang];
  const events = upcomingEvents(db);
  const site = siteInfo(db);
  const list = `<noscript><h1>${escape(text.list(site.area))}</h1><ul>${ITEMS[lang](db)}</ul></noscript>`;
  // Functions, because "$&" in a replacement text would mean something.
  return html
    .replace('<html lang="en">', lang === "pt" ? '<html lang="pt-PT">' : '<html lang="en">')
    .replace("<title>Ribalta</title>", () => `<title>${escape(site.name)}</title>`)
    .replace(
      '<meta name="description" content=""',
      () => `<meta name="description" content="${escape(text.description(site.area))}"`,
    )
    .replace(
      '<meta name="site" content=""',
      () => `<meta name="site" content="${escape(JSON.stringify(site))}"`,
    )
    .replace(
      '<meta name="goatcounter" content=""',
      () => `<meta name="goatcounter" content="${escape(config.goatcounter)}"`,
    )
    .replace("<!--link-preview-->", () =>
      linkPreview(
        db,
        events.find((e) => e.id === eventId),
        lang,
        origin,
      ),
    )
    .replace("<!--event-list-->", () => list);
}

/** The latest 100 announced events. An event's entry updates when it sells out. */
export function atomFeed(db: DatabaseSync, origin: string, lang: Lang): string {
  const self = `${origin}/feed.xml${lang === "en" ? "" : `?lang=${lang}`}`;
  const events = upcomingEvents(db)
    .flatMap((e) => (e.newSince ? [{ ...e, newSince: e.newSince }] : []))
    .sort((a, b) => b.newSince.localeCompare(a.newSince) || b.id - a.id)
    .slice(0, 100);
  const updated = `${events[0]?.newSince ?? lisbonNow().slice(0, 10)}T00:00:00Z`;
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${lang}">
  <title>${escape(SERVER_TEXT[lang].feed(siteInfo(db).area))}</title>
  <id>${origin}/</id>
  <link rel="self" href="${self}"/>
  <link href="${origin}/"/>
  <updated>${updated}</updated>
  <author><name>${escape(siteInfo(db).name)}</name></author>
${events
  .map(
    (e) => `  <entry>
    <id>${origin}/?event=${e.id}</id>
    <title>${escape(e.title)}</title>
    <link href="${escape(e.url)}"/>
    <updated>${e.newSince}T00:00:00Z</updated>
    <category term="${e.category}" label="${escape(CATEGORY_LABELS[lang][e.category])}"/>
    <summary>${escape([line(e, lang), e.description?.slice(0, 400)].filter(Boolean).join("\n\n"))}</summary>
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

const SourceNames = z.array(
  z.object({ id: z.string(), name: z.string(), url: z.string(), enabled: z.number() }),
);
const History = z.array(z.object({ started_at: z.string(), listed: z.number(), ok: z.number() }));
const Marks = z.object({ success: z.string().nullable(), change: z.string().nullable() });
const Changes = z.array(
  z.object({ started_at: z.string(), source_name: z.string(), changes: Json.pipe(ChangeLog) }),
);

export function publicStatus(
  db: DatabaseSync,
  nextRun: Date | null,
  running: boolean,
): PublicStatus {
  const today = lisbonNow().slice(0, 10);
  // A run that began in an earlier month is on now.
  const monthOf = ({ sessions }: EventItem) => {
    const start = (nextSession(sessions, today) ?? sessions[0])?.start ?? today;
    return (start < today ? today : start).slice(0, 7);
  };
  const events = upcomingEvents(db);
  const sources = SourceNames.parse(
    db.prepare("SELECT id, name, url, enabled FROM sources ORDER BY position, id").all(),
  );
  const history = db.prepare(
    "SELECT started_at, listed, ok FROM run_sources WHERE source_id = ? ORDER BY run_id DESC LIMIT 30",
  );
  const marks = db.prepare(
    `SELECT max(started_at) FILTER (WHERE ok = 1) AS success,
            max(started_at) FILTER (WHERE change_count > 0) AS change
     FROM run_sources WHERE source_id = ?`,
  );
  const upcoming = `SELECT count(*) AS n FROM event_sources es JOIN events e ON e.id = es.event_id
     WHERE es.source_id = ? AND es.misses < ? AND e.last_date >= ?`;
  const changes = Changes.parse(
    db
      .prepare(
        `SELECT started_at, source_name, changes FROM run_sources
         WHERE change_count > 0 AND change_count <= 40 ORDER BY run_id DESC, started_at DESC LIMIT 60`,
      )
      .all(),
  )
    .flatMap((r) =>
      CHANGE_KINDS.flatMap((kind) =>
        r.changes[kind].map((title) => ({ at: r.started_at, source: r.source_name, kind, title })),
      ),
    )
    .slice(0, 40);

  return {
    area: siteInfo(db).area,
    version: config.version,
    nextRun: nextRun?.toISOString() ?? null,
    running,
    upcoming: events.length,
    sources: sources.map((s) => {
      const rows = History.parse(history.all(s.id));
      const m = Marks.parse(marks.get(s.id));
      return {
        id: s.id,
        name: s.name,
        url: s.url,
        paused: s.enabled === 0,
        lastChecked: rows[0]?.started_at ?? null,
        lastSuccess: m.success,
        lastChange: m.change,
        ok: rows[0] ? rows[0].ok === 1 : null,
        upcoming: count(db, upcoming, s.id, MAX_MISSES, today),
        history: rows
          .map((r) => ({ at: r.started_at, listed: r.listed, ok: r.ok === 1 }))
          .reverse(),
      };
    }),
    byMonth: [...tally(events.map(monthOf))].map(([month, count]) => ({
      month,
      count,
    })),
    byCategory: [...tally(events.map((e) => e.category))]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    changes,
  };
}
