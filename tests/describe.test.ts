import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, test } from "node:test";

process.env.OPENROUTER_API_KEY = "test-key";
const { config } = await import("../server/env.ts");
const { openDb, setSetting } = await import("../server/db.ts");
const { PROVIDERS } = await import("../server/providers.ts");
const { upcomingEvents } = await import("../server/events.ts");
const { adminLog } = await import("../server/audit.ts");
const { describeEvents, namesIn } = await import("../server/describe.ts");
const { addDays } = await import("../server/scrape/dates.ts");
const { lisbonNow } = await import("../server/env.ts");

/** name → what Wikidata would answer: description and number of Wikipedias. */
const PEOPLE: Record<string, [id: string, what: string, wikis: number][]> = {
  "Andy Sheppard": [
    ["Q2", "Canadian broadcaster", 1],
    ["Q1", "British jazz saxophonist and composer", 12],
  ],
  "Luana do Bem": [["Q3", "Portuguese television presenter", 1]],
  Minotauro: [["Q4", "2006 horror film by Jonathan English", 20]],
  "Andrey Zvyagintsev": [["Q5", "Russian film director", 40]],
  Evita: [
    ["Q8", "1996 film directed by Alan Parker", 30],
    ["Q9", "1978 stage musical", 15],
  ],
  "Clube dos Poetas Mortos": [["Q10", "1989 film directed by Peter Weir", 60]],
  Picas: [["Q6", "family name", 3]],
  "Banda Obscura": [["Q7", "Portuguese band", 0]],
};
let calls: string[] = [];
let throttle = false;
let apiError = false;
let asked: { response_format?: unknown; provider?: unknown; messages?: { content: string }[] }[] =
  [];
let answer: unknown;
let keyRefused = false;
const server = createServer(async (req, res) => {
  const url = new URL(req.url!, "http://x");
  const json = (body: unknown) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/ai/chat/completions") {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    asked.push(JSON.parse(body) as (typeof asked)[number]);
    if (keyRefused) {
      res.statusCode = 401;
      return json({ error: { message: "User not found." } });
    }
    return json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { cost: 0.001 },
    });
  }
  calls.push(req.url!);
  if (throttle) {
    res.statusCode = 429;
    return res.end();
  }
  if (apiError) return json({ error: { code: "maxlag" } });
  if (url.pathname.startsWith("/views")) return json({ items: [{ views: 900 }, { views: 1100 }] });
  if (url.searchParams.get("action") === "wbsearchentities") {
    const name = url.searchParams.get("search")!;
    return json({
      search: (PEOPLE[name] ?? []).map(([id, description]) => ({
        id,
        description,
        match: { text: name },
      })),
    });
  }
  const id = url.searchParams.get("ids")!;
  const [name, person] = Object.entries(PEOPLE)
    .flatMap(([n, l]) => l.map((p) => [n, p] as const))
    .find(([, p]) => p[0] === id)!;
  const letters = Array.from("abcdefghijklmnopqrstuvwxyz");
  const wikis = ["pt", "en", ...letters, ...letters].slice(0, person[2]);
  json({
    entities: {
      [id]: {
        descriptions: { en: { value: person[1] } },
        sitelinks: Object.fromEntries<{ title: string }>([
          ...wikis.map((w, i): [string, { title: string }] => [
            `${w}${i > 1 ? i : ""}`.replace(/\d+/, (d) => "x".repeat(+d)) + "wiki",
            { title: name },
          ]),
          ["commonswiki", { title: name }],
        ]),
      },
    },
  });
});

let db: DatabaseSync;
const useTestModel = () => {
  PROVIDERS.openrouter.baseUrl = `${base}/ai`;
  setSetting(
    db,
    "ai",
    JSON.stringify({ provider: "openrouter", providers: { openrouter: { model: "test/model" } } }),
  );
};
let base = "";
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(config, {
    wikidataUrl: `${base}/wd`,
    wikiViewsUrl: `${base}/views`,
    wikiPauseMs: 0,
    describe: true,
  });
});
after(() => server.close());
beforeEach(() => {
  db = openDb(":memory:");
  calls = [];
  asked = [];
  throttle = false;
  apiError = false;
  keyRefused = false;
});

let n = 0;
const add = (
  title: string,
  category: string,
  over: { subtitle?: string; summary?: string; description?: string } = {},
) => {
  const day = addDays(lisbonNow().slice(0, 10), ++n);
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO events (key, title, subtitle, venue, category, url, status, sessions, last_date, listed_dates, first_seen, summary, description)
       VALUES (?, ?, ?, 'Sala', ?, 'https://a.pt', 'on_sale', ?, ?, '', ?, ?, ?)`,
    )
    .run(
      `k${n}`,
      title,
      over.subtitle ?? null,
      category,
      JSON.stringify([{ start: day }]),
      day,
      day,
      over.summary ?? null,
      over.description ?? null,
    );
  db.prepare("INSERT INTO event_sources (event_id, source_id) VALUES (?, 'bol_agueda')").run(
    lastInsertRowid,
  );
};
const only = () => upcomingEvents(db)[0]!;

test("names come from the title, the subtitle and the film's director", () => {
  const of = (title: string, subtitle: string | null = null, summary: string | null = null) =>
    namesIn({ title, subtitle, summary });
  assert.ok(of("O Céu Pode Esperar | Luana do Bem").includes("Luana do Bem"));
  assert.ok(of("Filarmonia com Carlão").includes("Carlão"));
  assert.ok(of("Nilton a solo").includes("Nilton"));
  assert.ok(of("Capitão Fausto Têm Os Dias Contados: 10 Anos").includes("Capitão Fausto"));
  assert.deepEqual(of("Andy Sheppard Trio", "Quartas em Contratempo"), [
    "Andy Sheppard Trio",
    "Andy Sheppard",
  ]);
  assert.ok(of("Gala", "Com Sílvia Sequeira e Pedro Rodrigues").includes("Pedro Rodrigues"));
  assert.deepEqual(of("Concerto de Ano Novo"), []);
  assert.ok(of("Exílio", "Miguel Moreira e Romeu Runa").includes("Romeu Runa"));
  assert.equal(
    of("Minotauro", "Os Filmes das Nossas Terças", "Um filme de Andrey Zvyagintsev.")[0],
    "Andrey Zvyagintsev",
  );
});

test("the right namesake is picked, and fame follows from Wikipedia's numbers", async () => {
  add("Andy Sheppard", "music");
  await describeEvents(db);
  const [fame] = only().known;
  assert.equal(fame!.what.en, "British jazz saxophonist and composer");
  assert.deepEqual([fame!.level, fame!.languages, fame!.views], [3, 12, 2000]);
  assert.equal(fame!.url.en, "https://en.wikipedia.org/wiki/Andy_Sheppard");
});

test("one language but many readers is well known", async () => {
  add("O Céu Pode Esperar | Luana do Bem", "comedy");
  await describeEvents(db);
  assert.equal(only().known[0]!.level, 2);
});

test("a film with the same title by someone else is not matched, its director is", async () => {
  add("Minotauro", "cinema", { summary: "Um filme de Andrey Zvyagintsev." });
  await describeEvents(db);
  assert.deepEqual(
    only().known.map((k) => k.name),
    ["Andrey Zvyagintsev"],
  );
});

test("on stage, the musical is preferred to its film", async () => {
  add("Evita", "theatre");
  await describeEvents(db);
  assert.equal(only().known[0]!.what.en, "1978 stage musical");
});

test("a play counts as famous when it is known only as a film", async () => {
  add("Clube dos Poetas Mortos", "theatre");
  await describeEvents(db);
  assert.equal(only().known[0]!.level, 3);
});

test("family names and people without a Wikipedia page are not famous", async () => {
  add("Picas", "music", { subtitle: "Banda Obscura" });
  await describeEvents(db);
  assert.deepEqual(only().known, []);
});

test("each event is looked up once, and names are remembered", async () => {
  add("Andy Sheppard", "music");
  await describeEvents(db);
  const first = calls.length;
  await describeEvents(db);
  add("Andy Sheppard", "music", { description: "Outra data." });
  await describeEvents(db);
  assert.equal(calls.length, first);
});

test("when Wikipedia throttles, the event is left for next time", async () => {
  add("Andy Sheppard", "music");
  add("Luana do Bem", "comedy");
  throttle = true;
  await describeEvents(db);
  assert.equal(calls.length, 3, "three tries for the first name, then it stops");
  throttle = false;
  await describeEvents(db);
  assert.equal(
    upcomingEvents(db).every((e) => e.known.length === 1),
    true,
  );
});

test("AI: structured output, both languages, and only names the venue mentions", async () => {
  useTestModel();
  add("Noite de jazz", "music", {
    description:
      "O saxofonista Andy Sheppard toca o novo disco, com quarteto e convidados da cidade.",
  });
  answer = {
    about_en: "Jazz by a saxophonist.",
    about_pt: "Jazz por um saxofonista.",
    names: ["Andy Sheppard", "Luana do Bem"],
  };
  assert.equal(await describeEvents(db), 0.001);
  const [request] = asked;
  assert.deepEqual(request!.provider, { require_parameters: true });
  const format = request!.response_format as {
    type: string;
    json_schema: { strict: boolean; schema: { required: string[]; additionalProperties: boolean } };
  };
  assert.equal(format.type, "json_schema");
  assert.equal(format.json_schema.strict, true);
  assert.deepEqual(format.json_schema.schema.required, ["about_en", "about_pt", "names"]);
  assert.equal(format.json_schema.schema.additionalProperties, false);
  assert.deepEqual(only().brief, { en: "Jazz by a saxophonist.", pt: "Jazz por um saxofonista." });
  assert.deepEqual(
    only().known.map((k) => k.name),
    ["Andy Sheppard"],
  );
  await describeEvents(db);
  assert.equal(asked.length, 1);
});

test("AI: a bad answer keeps the venue's words and is asked again next time", async () => {
  useTestModel();
  add("Noite de jazz", "music", {
    summary: "Uma noite de jazz com músicos da cidade e muitos convidados.",
  });
  answer = { nonsense: true };
  await describeEvents(db);
  assert.equal(only().brief.en, "Uma noite de jazz com músicos da cidade e muitos convidados.");
  await describeEvents(db);
  assert.equal(asked.length, 2);
});

test("a notification does not wait for a long round", async () => {
  add("Andy Sheppard", "music");
  add("Luana do Bem", "comedy");
  const round = describeEvents(db);
  await describeEvents(db, [upcomingEvents(db)[1]!.id]);
  assert.equal(only().known.length, 0, "returned while the round was still going");
  await round;
  assert.equal(only().known.length, 1);
});

test("an error inside a normal reply is not remembered as nobody", async () => {
  add("Andy Sheppard", "music");
  apiError = true;
  await describeEvents(db);
  assert.deepEqual(only().known, []);
  apiError = false;
  await describeEvents(db);
  assert.equal(only().known.length, 1);
});

test("AI: a key that stopped working is reported once, and events still get their star", async () => {
  useTestModel();
  add("Andy Sheppard", "music", {
    summary: "Uma noite de jazz com músicos da cidade e convidados.",
  });
  add("Luana do Bem", "comedy");
  add("Picas", "music");
  keyRefused = true;
  await describeEvents(db);
  assert.equal(asked.length, 1, "the next events are not tried with a refused key");
  assert.deepEqual(
    upcomingEvents(db).map((e) => e.known.length),
    [1, 1, 0],
  );
  assert.match(only().brief.en!, /noite de jazz/);
  const lines = adminLog(db, ["ai"], "9999", 10);
  assert.equal(lines.length, 1);
  assert.match(lines[0]!.what, /Describing events with AI failed: .*HTTP 401.*User not found/);

  keyRefused = false;
  answer = { about_en: "Jazz.", about_pt: "Jazz.", names: [] };
  await describeEvents(db);
  assert.equal(only().brief.en, "Jazz.", "asked again once the key works");
  assert.equal(adminLog(db, ["ai"], "9999", 10).length, 1);
});
