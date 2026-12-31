/**
 * What is stored or sent, as schemas. Browser code imports only the types, from types.ts, so that
 * readers do not download zod.
 *
 * Stored values may have been written by any older version. Let them pass: an error here takes the
 * page away on somebody's server.
 */
import { z } from "zod";

/** Text that holds JSON, as in a column or a cookie. Pipe it into what the JSON should be. */
export const Json = z.string().transform((text, ctx): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    ctx.addIssue("is not JSON");
    return z.NEVER;
  }
});

export const Category = z.enum([
  "music",
  "theatre",
  "dance",
  "comedy",
  "cinema",
  "family",
  "exhibitions",
  "workshops",
  "talks",
  "other",
]);
export type Category = z.infer<typeof Category>;

export const Status = z.enum(["on_sale", "sold_out", "unknown"]);
export type Status = z.infer<typeof Status>;

export const FetchMode = z.enum(["auto", "direct", "byparr"]);
export type FetchMode = z.infer<typeof FetchMode>;

export const Parser = z.enum(["rules", "ai"]);
export type Parser = z.infer<typeof Parser>;

export const AiProvider = z.enum(["openrouter", "compatible"]);
export type AiProvider = z.infer<typeof AiProvider>;

/** Lisbon wall time: "2027-01-16T16:00", or "2027-01-16" when the source gives no time. */
export const Session = z.object({
  start: z.string(),
  /** Last day (or last session) when the source only publishes a range. */
  end: z.string().optional(),
  room: z.string().optional(),
  /** The day it was found, when the show was already listed with other sessions. */
  newSince: z.string().optional(),
});
export type Session = z.infer<typeof Session>;

/** 1: has a Wikipedia page. One more for many languages, and one more for many readers. */
export const Fame = z.object({
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  name: z.string(),
  what: z.object({ en: z.string().nullable(), pt: z.string().nullable() }),
  url: z.object({ en: z.string(), pt: z.string() }),
  languages: z.number(),
  /** Average per month over a year, on the Portuguese and English pages. */
  views: z.number(),
});
export type Fame = z.infer<typeof Fame>;

/** What an event is about, and who in it is known. */
export const About = z.object({
  /** Written by the AI. Null means the venue's own words are used. */
  en: z.string().nullable(),
  pt: z.string().nullable(),
  known: z.array(Fame),
});
export type About = z.infer<typeof About>;

const titles = z.array(z.string()).default([]);
/** Event titles by what happened to them. */
export const ChangeLog = z.object({
  new: titles,
  returned: titles,
  soldOut: titles,
  onSale: titles,
  moved: titles,
  gone: titles,
});
export type ChangeLog = z.infer<typeof ChangeLog>;
