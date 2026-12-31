import assert from "node:assert/strict";
import { test } from "node:test";
import type { Session } from "../shared/types.ts";
import { calmTitle, parsePrice } from "../server/scrape/recipe.ts";
import { lastDate, parseDates, markAdded } from "../server/scrape/dates.ts";

const TODAY = "2026-12-25";
const cases: [string, unknown][] = [
  ["2027-02-20T21:30:00.0000000", [{ start: "2027-02-20T21:30" }]],
  ["2027-01-09", [{ start: "2027-01-09" }]],
  ["16 janeiro", [{ start: "2027-01-16" }]],
  ["05 de janeiro", [{ start: "2027-01-05" }]],
  ["19 março", [{ start: "2027-03-19" }]],
  ["20 dezembro", [{ start: "2026-12-20" }]],
  ["01-02 janeiro", [{ start: "2027-01-01" }, { start: "2027-01-02" }]],
  ["13 e 14 fevereiro", [{ start: "2027-02-13" }, { start: "2027-02-14" }]],
  ["28+29 novembro", [{ start: "2026-11-28" }, { start: "2026-11-29" }]],
  ["23 - 26 de março", [{ start: "2027-03-23", end: "2027-03-26" }]],
  ["30 de março a 2 de abril", [{ start: "2027-03-30", end: "2027-04-02" }]],
  ["20 dezembro a 10 janeiro", [{ start: "2026-12-20", end: "2027-01-10" }]],
  ["até 15 janeiro", [{ start: "2026-12-25", end: "2027-01-15" }]],
  ["janeiro a abril", [{ start: "2027-01-01", end: "2027-04-30" }]],
  [
    "Sábado, 16 Janeiro 2027\n16h00 — Sala Estúdio",
    [{ start: "2027-01-16T16:00", room: "Sala Estúdio" }],
  ],
  [
    "Domingo, 17 Janeiro 2027 11h e 16h30",
    [{ start: "2027-01-17T11:00" }, { start: "2027-01-17T16:30" }],
  ],
  [
    "Terça-feira, 30 Março 2027\n09h00 - 17h00 — Teatro Aveirense",
    [{ start: "2027-03-30T09:00", room: "Teatro Aveirense" }],
  ],
  ["5 de janeiro, 19h00 (duração 1h30)", [{ start: "2027-01-05T19:00" }]],
  ["sex 8 e sáb 9 janeiro", [{ start: "2027-01-08" }, { start: "2027-01-09" }]],
  ["Quarteto, 1 dezembro", [{ start: "2026-12-01" }]],
  ["2027-07-16T20:30:00Z", [{ start: "2027-07-16T21:30" }]],
  ["2027-07-16T20:30:00+01:00", [{ start: "2027-07-16T20:30" }]],
  ["31 fevereiro", []],
  ["2027-00-00T00:00:00+00:00", []],
  ["2027-01-16T25:00:00Z", []],
  ["2027-00-00 a 2027-00-00", []],
  ["2027-01-10 a 2027-13-01", []],
  ["2027-01-16T25:00", [{ start: "2027-01-16" }]],
  ["brevemente", []],
];
for (const [text, expected] of cases) {
  test(`parseDates: ${text.replace("\n", " ")}`, () => {
    assert.deepEqual(parseDates(text, TODAY), expected);
  });
}

test("a text made to be slow is not", () => {
  const started = performance.now();
  parseDates("1, ".repeat(100_000), TODAY);
  calmTitle("ABCDEF ".repeat(40_000));
  parsePrice("1".repeat(300_000));
  parsePrice("1.111".repeat(60_000));
  assert.ok(performance.now() - started < 1000);
});

test("a stated weekday picks the year", () => {
  // 21 Nov is a Saturday in 2026 and a Sunday in 2027.
  assert.deepEqual(parseDates("dom, 21 nov", "2026-12-25"), [{ start: "2027-11-21" }]);
  assert.deepEqual(parseDates("sáb, 21 nov", "2026-12-25"), [{ start: "2026-11-21" }]);
});

test("lastDate covers ranges", () => {
  assert.equal(
    lastDate([{ start: "2027-01-01", end: "2027-04-30" }, { start: "2027-02-01" }]),
    "2027-04-30",
  );
});

test("a range that is going on today wins over last year's", () => {
  assert.deepEqual(parseDates("10 de janeiro a 20 de dezembro", "2027-01-15"), [
    { start: "2027-01-10", end: "2027-12-20" },
  ]);
  assert.deepEqual(parseDates("janeiro a dezembro", "2027-01-05"), [
    { start: "2027-01-01", end: "2027-12-31" },
  ]);
  assert.deepEqual(parseDates("1 a 20 de dezembro", "2027-01-05"), [
    { start: "2026-12-01", end: "2026-12-20" },
  ]);
});

test("dates written year first with slashes, and runs of them", () => {
  assert.deepEqual(parseDates("2027/01/23", "2026-12-25"), [{ start: "2027-01-23" }]);
  assert.deepEqual(parseDates("2026/10/31 a 2027/01/04", "2026-12-25"), [
    { start: "2026-10-31", end: "2027-01-04" },
  ]);
});

test("only a date that is really extra is marked as added", () => {
  const today = "2026-12-26";
  const at = (...starts: string[]) => starts.map((start) => ({ start }));
  const marked = (before: Session[], after: Session[], comparable = true) =>
    markAdded(before, after, today, comparable)
      .filter((s) => s.newSince)
      .map((s) => s.start);
  const [a, b, c] = ["2027-01-15T21:30", "2027-01-16T21:30", "2027-01-23T21:30"];

  assert.deepEqual(marked(at(a), at(a, b)), [b]);
  assert.deepEqual(marked(at(a), at("2027-01-15T17:00", a)), ["2027-01-15T17:00"]);
  assert.deepEqual(marked(at("2026-12-20", a), at(a, b)), [b], "a past one may leave");
  assert.deepEqual(marked(at("2026-12-26T16:00", a), at(a, b)), [b], "so may today's");
  assert.deepEqual(marked(at("2026-12-20"), at(a)), [a], "the show was over");
  assert.deepEqual(marked(at(a), [{ start: a, end: "2027-01-23" }]), [a], "one day became a range");

  assert.deepEqual(marked(at(a), at(b)), [], "moved");
  assert.deepEqual(marked(at("2026-12-26T16:00"), at(b)), [], "moved on the day itself");
  assert.deepEqual(marked(at(a, b), at(a, c)), [], "one of two moved");
  assert.deepEqual(marked(at(a), at("2027-01-15")), [], "the time was lost");
  assert.deepEqual(marked(at("2027-01-15"), at("2027-01-15T17:00", a)), [], "the time was found");
  assert.deepEqual(marked(at(a), at(a, b), false), [], "read in another way");
  const run = [{ start: "2027-01-15", end: "2027-01-23" }];
  assert.deepEqual(marked(run, at(a, b, c)), [], "a range given day by day");
  assert.deepEqual(marked(run, [{ start: "2027-01-15", end: "2027-02-23" }]), [], "a longer run");
});

test("a mark stays with its session", () => {
  const before = [{ start: "2027-01-15T21:30" }, { start: "2027-01-16", newSince: "2026-12-24" }];
  const after = [{ start: "2027-01-15T21:30" }, { start: "2027-01-16T21:30" }];
  assert.deepEqual(markAdded(before, after, "2026-12-26", true), [
    after[0],
    { start: "2027-01-16T21:30", newSince: "2026-12-24" },
  ]);
});
