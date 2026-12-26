import assert from "node:assert/strict";
import { test } from "node:test";
import type { EventItem } from "../shared/types.ts";
import {
  entriesOf,
  filterEntries,
  fromFilters,
  groupByDay,
  newness,
  NO_FILTERS,
  parseSearch,
  period,
  toFilters,
} from "../src/lib/events.ts";

const NOW = "2026-12-25"; // a Friday
const event = (over: Partial<EventItem>): EventItem => ({
  id: 1,
  title: "Concerto",
  subtitle: null,
  venue: "Teatro Aveirense",
  city: "Aveiro",
  category: "music",
  brief: { en: null, pt: null },
  known: [],
  description: null,
  image: null,
  url: "https://a.pt",
  price: null,
  status: "on_sale",
  sessions: [{ start: "2027-01-15T21:30" }],
  newSince: null,
  firstSeen: "2026-12-01",
  sources: [],
  ...over,
});

test("an event with several sessions appears on each day, past ones left out", () => {
  const entries = entriesOf(
    [
      event({
        sessions: [{ start: "2026-12-20" }, { start: "2027-01-15" }, { start: "2027-01-16" }],
      }),
    ],
    NOW,
  );
  assert.deepEqual(
    groupByDay(entries).map((d) => d.day),
    ["2027-01-15", "2027-01-16"],
  );
});

test("a run in progress sits on today", () => {
  const entries = entriesOf(
    [event({ sessions: [{ start: "2026-12-01", end: "2027-01-31" }] })],
    NOW,
  );
  assert.equal(entries[0]!.day, NOW);
});

test("periods", () => {
  assert.deepEqual(period("weekend", NOW), ["2026-12-26", "2026-12-27"]);
  assert.deepEqual(period("weekend", "2026-12-26"), ["2026-12-26", "2026-12-27"]);
  assert.deepEqual(period("weekend", "2026-12-27"), ["2026-12-27", "2026-12-27"]);
  assert.deepEqual(period("week", NOW), ["2026-12-25", "2026-12-31"]);
});

test("a run that overlaps the weekend matches the weekend filter", () => {
  const entries = entriesOf(
    [event({ sessions: [{ start: "2026-12-01", end: "2027-01-31" }] })],
    NOW,
  );
  assert.equal(filterEntries(entries, { ...NO_FILTERS, when: "weekend" }, NOW).length, 1);
});

test("search ignores accents and matches every word", () => {
  const entries = entriesOf([event({ title: "António Zambujo" }), event({ id: 2 })], NOW);
  assert.equal(filterEntries(entries, { ...NO_FILTERS, q: "antonio aveirense" }, NOW).length, 1);
  assert.equal(filterEntries(entries, { ...NO_FILTERS, q: "antonio porto" }, NOW).length, 0);
  assert.equal(filterEntries(entries, { ...NO_FILTERS, q: "antonio music" }, NOW).length, 1);
  assert.equal(filterEntries(entries, { ...NO_FILTERS, q: "antonio musica" }, NOW).length, 1);
});

test("filters combine", () => {
  const entries = entriesOf(
    [event({ status: "sold_out" }), event({ id: 2, city: "Ílhavo", newSince: "2026-12-24" })],
    NOW,
  );
  const ids = (f: object) =>
    filterEntries(entries, { ...NO_FILTERS, ...f }, NOW).map((e) => e.event.id);
  assert.deepEqual(ids({ hideSoldOut: true }), [2]);
  assert.deepEqual(ids({ cities: ["Aveiro"] }), [1]);
  assert.deepEqual(ids({ onlyNew: true }), [2]);
});

test("filters survive the trip through the URL, and bad values are dropped", () => {
  const f = { ...NO_FILTERS, q: "fado", categories: ["music", "dance"], when: "weekend" as const };
  assert.deepEqual(toFilters(fromFilters(f)), f);
  assert.deepEqual(parseSearch({ when: "never", event: "x", view: "<b>" }), {});
});

test("the new session of a known show is new, its other ones are not", () => {
  const sessions = [
    { start: "2027-01-15T21:30" },
    { start: "2027-01-16T21:30", newSince: "2026-12-24" },
    { start: "2027-01-17T21:30", newSince: "2026-12-18" },
  ];
  const e = event({ sessions });
  assert.deepEqual(newness(e, sessions, NOW), { what: "session", since: "2026-12-24" });
  const shown = filterEntries(entriesOf([e], NOW), { ...NO_FILTERS, onlyNew: true }, NOW);
  assert.deepEqual(
    shown.map((x) => x.day),
    ["2027-01-16"],
  );
  assert.equal(newness(event({ newSince: "2026-12-24" }), [sessions[0]!], NOW)!.what, "event");
});
