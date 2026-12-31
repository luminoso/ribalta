import type { DatabaseSync } from "node:sqlite";
import { MAX_MISSES } from "../events.ts";
import { fetch } from "undici";
import { z } from "zod";
import { HEADERS, reasonOf, type Visit } from "./fetch.ts";

const MAX_BYTES = 5_000_000;
const KEEP_DAYS = 30;

/** The type from the file itself. What a site claims is not proof, and SVG can carry scripts. */
function imageType(bytes: Uint8Array): string | null {
  const text = Buffer.from(bytes.subarray(0, 12)).toString("latin1");
  if (text.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (text.startsWith("\x89PNG")) return "image/png";
  if (text.startsWith("GIF8")) return "image/gif";
  if (text.startsWith("RIFF") && text.endsWith("WEBP")) return "image/webp";
  if (text.slice(4, 12) === "ftypavif") return "image/avif";
  return null;
}

const Wanted = z.array(z.object({ id: z.number(), image: z.string() }));

/**
 * Copies each poster once and serves it from here. Venue sites refuse a browser that asks for
 * dozens of posters at a time, and this also keeps readers' addresses from them.
 * shortcut: stored at original size, resize if pages feel heavy on phones.
 */
export async function fetchPosters(
  db: DatabaseSync,
  sourceId: string,
  today: string,
  pauseMs: number,
  site: Visit,
): Promise<string[]> {
  const wanted = Wanted.parse(
    db
      .prepare(
        `SELECT e.id, e.image FROM events e
       JOIN event_sources es ON es.event_id = e.id AND es.source_id = ? AND es.misses < ?
       LEFT JOIN posters p ON p.event_id = e.id
       WHERE e.last_date >= ? AND e.image IS NOT NULL AND p.source_url IS NOT e.image`,
      )
      .all(sourceId, MAX_MISSES, today),
  );
  const save = db.prepare(
    "INSERT OR REPLACE INTO posters (event_id, source_url, type, data) VALUES (?, ?, ?, ?)",
  );
  let missed = 0;
  let reason = "";
  for (const [i, { id, image }] of wanted.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, pauseMs * (0.5 + Math.random())));
    try {
      const res = await fetch(image, {
        headers: { ...HEADERS, Accept: "image/*" },
        signal: AbortSignal.timeout(20_000),
        dispatcher: site.links.agent,
      });
      if (res.status === 429) {
        missed = wanted.length - i;
        reason = "the site asked us to slow down";
        break;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("too large");
      const bytes = new Uint8Array(await res.arrayBuffer());
      const type = imageType(bytes);
      if (!type) throw new Error("not an image");
      if (bytes.length > MAX_BYTES) throw new Error("too large");
      save.run(id, image, type, bytes);
    } catch (e) {
      missed++;
      reason = reasonOf(e);
    }
  }
  db.prepare(
    "DELETE FROM posters WHERE event_id IN (SELECT id FROM events WHERE last_date < date(?, ?))",
  ).run(today, `-${KEEP_DAYS} days`);
  return missed ? [`${missed} posters missing, to retry next time (${reason})`] : [];
}
