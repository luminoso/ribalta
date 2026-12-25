import type { DatabaseSync } from "node:sqlite";
import type { Category, Fame } from "../shared/types.ts";
import { config } from "./env.ts";

const KEEP_DAYS = 90;
const INTERNATIONAL = 10;
const WELL_KNOWN_VIEWS = 500;

/** Which Wikidata descriptions fit each kind of event. This is what tells namesakes apart. */
const PERFORMER =
  /sing|music|band\b|duo\b|group|orchestra|ensemble|compos|pianist|guitarist|saxophon|drummer|bassist|violin|rapper|\bDJ\b|fad/i;
const FITS: Partial<Record<Category, RegExp>> = {
  music: PERFORMER,
  comedy: /comedian|humou?rist|comic|actor|actress|presenter|writer|youtuber|show/i,
  cinema: /film|director|actor|actress/i,
  dance: /choreograph|danc|ballet/i,
  theatre: /\bplay\b|musical|theat|actor|actress|playwright|director|writer|dramatist|film|novel/i,
  family: /theat|puppet|music|sing|film|book|character|tale/i,
  talks:
    /writer|poet|author|journalist|historian|philosoph|actor|choreograph|danc|scientist|politician|presenter/i,
  exhibitions: /artist|painter|photograph|sculpt|architect|illustrat|designer/i,
};
/** Films share titles, so one counts only when its description also names the director. */
const isFilm = (what: string) =>
  /\bfilm\b/i.test(what) && !/director|maker|actor|actress/i.test(what);

export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .trim();

/** Wikimedia asked for a longer break than is worth waiting for. The rest is done another time. */
export class Throttled extends Error {}

let nextCall = 0;
async function get<T>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = nextCall - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    nextCall = Date.now() + config.wikiPauseMs;
    const res = await fetch(url, {
      headers: {
        "User-Agent": `event-calendar/1.0 (${config.wikiContact || "self-hosted"})`,
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 404) return null;
    if (res.ok) {
      const body = (await res.json()) as T & { error?: { code?: string } };
      // MediaWiki reports some failures with status 200. Taken as an answer, one would be
      // remembered as "nobody by that name".
      if (body.error) throw new Throttled(`Wikipedia: ${body.error.code}`);
      return body;
    }
    if (res.status !== 429 && res.status < 500) throw new Error(`Wikipedia: HTTP ${res.status}`);
    nextCall =
      Date.now() +
      Math.min(Number(res.headers.get("retry-after")) || 30, 90) *
        1000 *
        (config.wikiPauseMs ? 1 : 0);
  }
  throw new Throttled("Wikipedia asked us to slow down");
}

interface Entity {
  descriptions?: Partial<Record<"en" | "pt", { value: string }>>;
  sitelinks?: Record<string, { title: string }>;
}

const link = (lang: string, title: string) =>
  `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_"))}`;

async function monthlyViews(lang: string, title: string): Promise<number> {
  const now = new Date();
  const month = (back: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
      .toISOString()
      .slice(0, 10)
      .replaceAll("-", "");
  const page = encodeURIComponent(title.replaceAll(" ", "_"));
  const data = await get<{ items: { views: number }[] }>(
    `${config.wikiViewsUrl}/${lang}.wikipedia/all-access/user/${page}/monthly/${month(12)}/${month(0)}`,
  );
  if (!data?.items.length) return 0;
  return Math.round(data.items.reduce((n, i) => n + i.views, 0) / data.items.length);
}

async function search(name: string, category: Category, context: string): Promise<Fame | null> {
  const query = new URLSearchParams({
    action: "wbsearchentities",
    format: "json",
    language: "pt",
    uselang: "en",
    type: "item",
    limit: "7",
    search: name,
  });
  const found = await get<{
    search?: { id: string; description?: string; match?: { text?: string } }[];
  }>(`${config.wikidataUrl}?${query}`);
  const fitting = (found?.search ?? []).filter((s) => {
    const what = s.description ?? "";
    if (fold(s.match?.text ?? "") !== fold(name) || !FITS[category]?.test(what)) return false;
    if (/disambiguation|discography|album|given name|family name|researcher/i.test(what))
      return false;
    if (category !== "cinema" || !isFilm(what)) return true;
    const director = /(?: by | directed by )(.+)$/.exec(what)?.[1];
    return director !== undefined && fold(context).includes(fold(director));
  });
  // On a stage, the musical or the play comes before the film made from it.
  const hit =
    (category !== "cinema" && fitting.find((s) => !isFilm(s.description ?? ""))) || fitting[0];
  if (!hit) return null;

  const details = await get<{ entities: Record<string, Entity> }>(
    `${config.wikidataUrl}?${new URLSearchParams({
      action: "wbgetentities",
      format: "json",
      props: "descriptions|sitelinks",
      languages: "en|pt",
      ids: hit.id,
    })}`,
  );
  const entity = details?.entities[hit.id];
  const pages = Object.entries(entity?.sitelinks ?? {}).filter(
    ([site]) =>
      /^[a-z_]+wiki$/.test(site) && !/^(commons|species|meta|wikidata|sources)wiki$/.test(site),
  );
  if (!pages.length) return null;
  const title = (lang: string) => entity?.sitelinks?.[`${lang}wiki`]?.title;
  let views = 0;
  for (const lang of ["pt", "en"]) {
    const t = title(lang);
    if (t) views += await monthlyViews(lang, t);
  }
  // One word that hardly anyone looks up is more likely a coincidence, such as "Branco".
  if (!/\s/.test(name) && views < 100) return null;
  const [site, first] = pages[0]!;
  const en = title("en");
  const pt = title("pt");
  const other = link(site.slice(0, -4), first.title);
  return {
    level: (1 +
      Number(pages.length >= INTERNATIONAL) +
      Number(views >= WELL_KNOWN_VIEWS)) as Fame["level"],
    name,
    what: {
      en: entity?.descriptions?.en?.value ?? hit.description ?? null,
      pt: entity?.descriptions?.pt?.value ?? entity?.descriptions?.en?.value ?? null,
    },
    url: {
      en: en ? link("en", en) : pt ? link("pt", pt) : other,
      pt: pt ? link("pt", pt) : en ? link("en", en) : other,
    },
    languages: pages.length,
    views,
  };
}

/** How well known a name is, from Wikipedia. Answers are kept, "nobody" included. */
export async function lookUp(
  db: DatabaseSync,
  name: string,
  category: Category,
  context: string,
): Promise<Fame | null> {
  if (!FITS[category]) return null;
  const key = `${category}:${fold(name)}`;
  const known = db
    .prepare("SELECT data FROM known_names WHERE key = ? AND checked_at > date('now', ?)")
    .get(key, `-${KEEP_DAYS} days`) as { data: string } | undefined;
  if (known) return JSON.parse(known.data) as Fame | null;
  const fame = await search(name, category, context);
  db.prepare(
    "INSERT OR REPLACE INTO known_names (key, data, checked_at) VALUES (?, ?, date('now'))",
  ).run(key, JSON.stringify(fame));
  return fame;
}
