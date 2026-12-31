/**
 * What is stored or sent, as schemas. Browser code imports only the types, from types.ts, so that
 * readers do not download zod.
 */
import { z } from "zod";

/** Lisbon wall time: "2027-01-16T16:00", or "2027-01-16" when the source gives no time. */
export const Session = z.object({
  start: z.string(),
  /** Last day (or last session) when the source only publishes a range. */
  end: z.string().optional(),
  room: z.string().optional(),
  /** The day it was found, when the show was already listed with other sessions. */
  newSince: z.string().optional(),
});

/** Text that holds JSON, as in a column or a cookie. Pipe it into what the JSON should be. */
export const Json = z.string().transform((text, ctx): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    ctx.addIssue("is not JSON");
    return z.NEVER;
  }
});
