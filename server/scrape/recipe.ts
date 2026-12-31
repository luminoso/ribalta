import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import { z } from "zod";
import { Category, Session, Status } from "../../shared/schemas.ts";
import { mergeSessions, parseDates } from "./dates.ts";

const regex = z.string().refine(
  (s) => {
    try {
      new RegExp(s);
      return true;
    } catch {
      return false;
    }
  },
  { error: "is not a valid regular expression" },
);

/** A CSS selector, or an object when an attribute, a pattern or a fixed value is needed. */
const Field = z.union([
  z.string().min(1),
  z
    .strictObject({
      sel: z.string().optional(),
      attr: z.string().optional(),
      regex: regex.optional(),
      /** Keep every match of the pattern, not only the first. For data inside a script. */
      all: z.boolean().optional(),
      const: z.string().optional(),
      /** Ignore text that sits in child elements. */
      own: z.boolean().optional(),
      /** Read what follows the element, up to the next one matching this selector. */
      until: z.string().optional(),
    })
    .refine((f) => f.sel || f.attr || f.const, { error: "needs sel, attr or const" }),
]);
type Field = z.infer<typeof Field>;

const Fields = z.strictObject({
  title: Field.optional(),
  subtitle: Field.optional(),
  url: Field.optional(),
  venue: Field.optional(),
  city: Field.optional(),
  category: Field.optional(),
  date: Field.optional(),
  image: Field.optional(),
  summary: Field.optional(),
  price: Field.optional(),
  soldOut: Field.optional(),
});

export const Recipe = z.strictObject({
  /** One event card. Leave it out to read schema.org Event data from the whole page. */
  item: z.string().min(1).optional(),
  /** Read schema.org Event JSON-LD inside each card for anything `fields` does not set. */
  jsonld: z.boolean().optional(),
  /** The site puts the last performance in schema.org's endDate, not the time the show ends. */
  endDateIsShow: z.boolean().optional(),
  /**
   * For a page with one card per performance: cards with the same title are one event with several
   * dates, and the title becomes its permanent key.
   */
  merge: z.boolean().optional(),
  /** Builds the event's permanent key from its URL, so two sources with one event share it. */
  key: z.strictObject({ prefix: z.string().min(1), regex }).optional(),
  fields: Fields.default({}),
  /**
   * For an address that leads straight to the event when there is only one. Used when no card is
   * found. The page's schema.org Event fills in what is not set here.
   */
  single: Fields.optional(),
  /** The link to the next page, for a listing that has several. All of them are read. */
  next: Field.optional(),
  /** Something found only on a page that says it has no events. Such a page is not a failure. */
  empty: z.string().min(1).optional(),
  exclude: z
    .array(z.strictObject({ field: z.enum(["title", "category", "summary", "venue"]), regex }))
    .default([]),
  /** Read from the event's own page. */
  detail: z
    .strictObject({
      /** Several when a site shows its dates in more than one way. */
      date: z.union([Field, z.array(Field)]).optional(),
      description: Field.optional(),
      /** When the listing does not say where. */
      venue: Field.optional(),
      price: Field.optional(),
      /** When this page says more about it than the listing. */
      category: Field.optional(),
      /** A larger poster than the listing has. */
      image: Field.optional(),
      /**
       * Links to pages that say more, such as a tour's page for this venue. They are read too, and
       * what they say wins.
       */
      follow: Field.optional(),
    })
    .optional(),
});
export type Recipe = z.infer<typeof Recipe>;

export const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** An event as a page gives it. The AI parser's answers are kept in this form. */
export const Parsed = z.object({
  key: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  venue: z.string().nullable(),
  city: z.string().nullable(),
  category: z.string().nullable(),
  summary: z.string().nullable(),
  image: z.string().nullable(),
  url: z.string().nullable(),
  price: z.string().nullable(),
  status: Status,
  sessions: z.array(Session),
  excludedBy: z.string().nullable(),
  problem: z.string().nullable(),
});
export type Parsed = z.infer<typeof Parsed>;

type Doc = cheerio.CheerioAPI;
type Node = cheerio.Cheerio<AnyNode>;

const BLOCKS = "p, div, li, h1, h2, h3, h4, tr";

/** Text with line breaks kept where the page has them. */
function textOf($: Doc, node: Node): string {
  const copy = node.clone();
  copy.find("script, style").remove();
  copy.find("br").replaceWith("\n");
  copy.find(BLOCKS).each((_, el) => {
    $(el).append("\n");
  });
  return copy
    .text()
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function readAll($: Doc, root: Node, field: Field | undefined): string[] {
  if (!field) return [];
  const f = typeof field === "string" ? { sel: field } : field;
  if ("const" in f && f.const !== undefined) return [f.const];
  const nodes = f.sel ? root.find(f.sel) : root;
  const attr = "attr" in f ? f.attr : undefined;
  const own = "own" in f && f.own;
  const until = "until" in f ? f.until : undefined;
  const pattern = "regex" in f && f.regex ? new RegExp(f.regex, "iu") : null;
  const all = "all" in f && f.all && pattern ? new RegExp(pattern.source, "giu") : null;
  return nodes
    .toArray()
    .map((el) => {
      if (attr) return $(el).attr(attr) ?? "";
      if (until) {
        return $(el)
          .nextUntil(until)
          .toArray()
          .map((n) => textOf($, $(n)))
          .filter(Boolean)
          .join("\n\n");
      }
      if (!own) return textOf($, $(el));
      return textOf($, $(el).clone().children().remove().end());
    })
    .flatMap((value) => {
      if (all) return [...value.matchAll(all)].map((m) => m[1] ?? m[0]);
      if (!pattern) return value;
      const m = pattern.exec(value);
      return m ? (m[1] ?? m[0]) : "";
    })
    .map((v) => v.trim())
    .filter(Boolean);
}
const read = ($: Doc, root: Node, field: Field | undefined) => readAll($, root, field)[0] ?? null;

const SMALL = new Set(
  "a à ao aos as às by com da das de do dos e em na nas no nos o of os ou para pela pelo por the um uma".split(
    " ",
  ),
);

/** Ticket sites shout. Parts of a title written only in capitals become title case. */
export function calmTitle(title: string): string {
  return title
    .slice(0, 500)
    .replace(/\[(estreia[^\]]*|esgotado)\]/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" | ")
    .map(calmPart)
    .join(" | ");
}

function calmPart(t: string): string {
  if (/\p{Ll}/u.test(t) || t.replace(/\P{L}/gu, "").length < 5) return t;
  return t.replace(/[\p{L}\d]+(?:['’][\p{L}]+)?/gu, (word, at: number) => {
    const lower = word.toLowerCase();
    const starts = at === 0 || /[|:–—\-/([.!?"“]\s*$/.test(t.slice(0, at));
    if (!starts && SMALL.has(lower)) return lower;
    if (/^[IVX]{2,}$/.test(word)) return word;
    const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    return /^d['’]/.test(lower) ? `D${lower.charAt(1)}${capital(lower.slice(2))}` : capital(lower);
  });
}

const AMOUNT = "\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";
/** "7,50 €", or the first amount of "10 a 15 €". It never starts inside a number, which would be slow. */
const PRICE = new RegExp(
  `(?<!\\d\\.?)(${AMOUNT})(?:\\s*(?:a|-|–)\\s*(?:${AMOUNT}))?\\s*(?:€|euros?\\b)`,
  "gi",
);

const amount = (s: string) =>
  Number(
    /^\d{1,3}(\.\d{3})+/.test(s) ? s.replaceAll(".", "").replace(",", ".") : s.replace(",", "."),
  );

/** The lowest price in the text as "7.5", "0" when entry is free for all, null when unknown. */
export function parsePrice(text: string | null): string | null {
  if (!text) return null;
  if (/entrada (livre|gratuita)(?!\s+(para|a|até|aos)\b)/i.test(text)) return "0";
  const prices = [...text.replace(/descontos?[^.;\n]*/gi, " ").matchAll(PRICE)].map((m) =>
    amount(m[1] ?? ""),
  );
  if (prices.length) return String(Math.min(...prices));
  return /\b(gratuito|grátis)/i.test(text) ? "0" : null;
}

const CATEGORY_RULES: [RegExp, Category][] = [
  [/stand.?up|com[eé]dia|humor/i, "comedy"],
  [/workshop|forma[cç][aã]o|masterclass|oficina|curso/i, "workshops"],
  [/dan[cç]a|bailado|ballet/i, "dance"],
  [/cinema|filme/i, "cinema"],
  [/conversa|confer[eê]ncia|palestra|debate|poesia|literatura/i, "talks"],
  [/exposi[cç]|instala[cç]/i, "exhibitions"],
  [/fam[ií]lia|infantil|marionetas|crian[cç]as|circo/i, "family"],
  [/teatro\s*&\s*arte\s+(teatro|musical)/i, "theatre"],
  [/m[uú]sica|concerto|festival|jazz|fado|[oó]pera/i, "music"],
  [/teatro|musical|encenada/i, "theatre"],
];
/** The source's own category decides; the title only helps when that says nothing. */
export function categorize(raw: string | null, title: string): Category {
  // The AI parser answers with one of ours.
  const own = Category.options.find((c) => c === raw);
  if (own) return own;
  for (const text of [raw ?? "", title]) {
    for (const [pattern, category] of CATEGORY_RULES) if (pattern.test(text)) return category;
  }
  return "other";
}

/** Sites put all kinds of things in these. What is not text counts as not given. */
const said = z.string().optional().catch(undefined);
const JsonLdEvent = z.object({
  name: said,
  url: said,
  image: z.unknown().optional(),
  startDate: said,
  endDate: said,
  description: said,
  location: z
    .object({
      name: said,
      address: z.object({ addressLocality: said }).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  offers: z.unknown().optional(),
});
type JsonLdEvent = z.infer<typeof JsonLdEvent>;

const DAY_MS = 86_400_000;

function jsonLdEvents($: Doc, root: Node): JsonLdEvent[] {
  const found: JsonLdEvent[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== "object") return;
    const n: Record<string, unknown> = { ...node };
    if ([n["@type"]].flat().some((t) => typeof t === "string" && /(Event|Festival)$/.test(t))) {
      found.push(JsonLdEvent.parse(n));
    } else {
      visit(n["@graph"]);
      visit(n["itemListElement"]);
      visit(n["item"]);
    }
  };
  const selector = 'script[type="application/ld+json"]';
  root
    .find(selector)
    .addBack(selector)
    .each((_, el) => {
      try {
        visit(JSON.parse($(el).text()));
      } catch {
        // One malformed block must not lose the rest of the page.
      }
    });
  return found;
}

function jsonLdSessions(ev: JsonLdEvent, today: string, endDateIsShow = false): Session[] {
  const first = parseDates(ev.startDate ?? "", today)[0];
  const last = parseDates(ev.endDate ?? "", today)[0];
  if (!first) return [];
  if (!last || last.start <= first.start) return [first];
  const [a, b] = [first.start.slice(0, 10), last.start.slice(0, 10)];
  if (endDateIsShow) {
    // Two close dates are two sessions. Over a longer span there may be more in between, which only
    // a range can say honestly.
    if (Date.parse(b) - Date.parse(a) <= DAY_MS) return [first, last];
  } else {
    const timed = first.start.length > 10 && last.start.length > 10;
    // The time it ends, that evening or after midnight.
    if (a === b || (timed && Date.parse(last.start) - Date.parse(first.start) < DAY_MS)) {
      return [first];
    }
  }
  return [{ start: first.start, end: b }];
}

const text = (v: unknown) => (typeof v === "string" ? cheerio.load(v).text().trim() || null : null);

function jsonLdImage(image: unknown): string | null {
  const first = [image].flat()[0];
  return typeof first === "string"
    ? first
    : (z.object({ url: z.string() }).safeParse(first).data?.url ?? null);
}

const Offer = z.object({ price: z.unknown(), lowPrice: z.unknown() }).partial();
function jsonLdPrice(offers: unknown): string | null {
  const prices = [offers]
    .flat()
    .map((offer) => Offer.safeParse(offer).data)
    .map((o) => Number(o?.lowPrice ?? o?.price ?? NaN))
    .filter((n) => n > 0);
  return prices.length ? String(Math.min(...prices)) : null;
}

function absolute(url: string | null, base: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url, base);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

function keyOf(recipe: Recipe, url: string | null): string | null {
  if (!url) return null;
  const u = new URL(url);
  if (!recipe.key) return `${u.host}${u.pathname}${u.search}`;
  const m = new RegExp(recipe.key.regex, "iu").exec(url);
  return m ? `${recipe.key.prefix}:${m[1] ?? m[0]}` : null;
}

/** Several when the listing has several pages. */
export function parseListing(
  html: string | string[],
  recipe: Recipe,
  base: string,
  today: string,
): Parsed[] {
  const seen = new Set<string>();
  const items = [html].flat().flatMap((page) => parseCards(page, recipe, base, today, seen));
  return recipe.merge ? mergeByTitle(items, new URL(base).host) : items;
}

export function nextPage(html: string, recipe: Recipe, base: string): string | null {
  if (!recipe.next) return null;
  const $ = cheerio.load(html);
  return absolute(read($, $.root(), recipe.next), base);
}

function parseCards(
  html: string,
  recipe: Recipe,
  base: string,
  today: string,
  seen: Set<string>,
): Parsed[] {
  const $ = cheerio.load(html);
  const body = $.root();
  const cards: { node: Node; ld: JsonLdEvent | undefined }[] = recipe.item
    ? body
        .find(recipe.item)
        .toArray()
        .map((el) => ({
          node: $(el),
          ld: recipe.jsonld ? jsonLdEvents($, $(el))[0] : undefined,
        }))
    : jsonLdEvents($, body).map((ld) => ({ node: $([]), ld }));

  let f = recipe.fields;
  if (!cards.length && recipe.single) {
    const ld = jsonLdEvents($, body)[0];
    if (ld) {
      f = recipe.single;
      cards.push({ node: body, ld });
    }
  }

  return cards.flatMap(({ node, ld }) => {
    const get = (field: Field | undefined) => read($, node, field);
    const title = get(f.title) ?? text(ld?.name) ?? "";
    const url = absolute(get(f.url) ?? ld?.url ?? null, base);
    const summary = get(f.summary) ?? text(ld?.description);
    const category = get(f.category);
    const venue = get(f.venue) ?? text(ld?.location?.name);
    const dated = readAll($, node, f.date).flatMap((d) => parseDates(d, today));
    const sessions = mergeSessions(
      dated.length ? dated : ld ? jsonLdSessions(ld, today, recipe.endDateIsShow) : [],
    );
    const key = keyOf(recipe, url);
    if (key && seen.has(key)) return [];
    if (key) seen.add(key);

    const values = { title, category, summary, venue };
    const rule = recipe.exclude.find((r) => new RegExp(r.regex, "iu").test(values[r.field] ?? ""));
    const problem = !title
      ? "no title"
      : !url
        ? "no link"
        : !key
          ? "the key pattern does not match the link"
          : null;
    return [
      {
        key: key ?? "",
        title: calmTitle(title),
        subtitle:
          get(f.subtitle)
            ?.replace(/\s*\/?\s*\n\s*/g, " · ")
            .replace(/\s*\/$/, "") ?? null,
        venue: venue ? calmTitle(venue) : null,
        city: get(f.city) ?? text(ld?.location?.address?.addressLocality),
        category: category?.replace(/\s+/g, " ") ?? null,
        summary,
        image: absolute(get(f.image) ?? jsonLdImage(ld?.image), base),
        url,
        price: parsePrice(get(f.price)) ?? jsonLdPrice(ld?.offers),
        status: !f.soldOut ? "unknown" : get(f.soldOut) ? "sold_out" : "on_sale",
        sessions,
        excludedBy: rule ? `${rule.field} matches ${rule.regex}` : null,
        problem,
      } satisfies Parsed,
    ];
  });
}

/** The first card stands for all: its link is the next performance. */
function mergeByTitle(items: Parsed[], host: string): Parsed[] {
  const good = items.filter((i) => !i.problem && !i.excludedBy);
  const merged = [...Map.groupBy(good, (i) => slug(i.title))].flatMap(([title, all]) => {
    const [first] = all;
    if (!first) return [];
    const prices = all.map((i) => i.price).filter((p) => p !== null);
    return {
      ...first,
      key: `${host}#${title}`,
      sessions: mergeSessions(all.flatMap((i) => i.sessions)),
      price: prices.length ? String(Math.min(...prices.map(Number))) : null,
      // Tickets are left as long as one performance has some.
      status: all.find((i) => i.status !== "sold_out")?.status ?? first.status,
    };
  });
  return [...merged, ...items.filter((i) => i.problem || i.excludedBy)];
}

/** The page itself says that nothing is on. */
export const saysEmpty = (html: string, recipe: Recipe) =>
  recipe.empty !== undefined && cheerio.load(html)(recipe.empty).length > 0;

export interface Detail {
  sessions: Session[];
  description: string | null;
  price: string | null;
  image: string | null;
  category: string | null;
  venue: string | null;
  follow: string[];
}

export function parseDetail(html: string, recipe: Recipe, today: string, url: string): Detail {
  const $ = cheerio.load(html);
  const body = $.root();
  const d = recipe.detail ?? {};
  const description = readAll($, body, d.description).join("\n\n").trim();
  return {
    sessions: mergeSessions(
      [d.date ?? []]
        .flat()
        .flatMap((f) => readAll($, body, f))
        .flatMap((t) => parseDates(t, today)),
    ),
    description: description ? description.slice(0, 1500) : null,
    price: parsePrice(readAll($, body, d.price).join(" ")),
    image: absolute(read($, body, d.image), url),
    category: read($, body, d.category),
    venue: read($, body, d.venue),
    follow: [...new Set(readAll($, body, d.follow).map((link) => absolute(link, url)))]
      .filter((link) => link !== null)
      .filter((link) => link !== url),
  };
}
