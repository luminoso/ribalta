import assert from "node:assert/strict";
import { test } from "node:test";
import { openDb } from "../server/db.ts";
import { sourceEvents, toEvent, upcomingEvents } from "../server/events.ts";

type Show = [title: string, venue: string, start: string, source?: string, city?: string];

/** What readers see when the sources list these, in this order. */
function shown(...shows: Show[]) {
  return upcomingEvents(stored(...shows));
}
function stored(...shows: Show[]) {
  const db = openDb(":memory:");
  shows.forEach(([title, venue, start, source = `s${shows.length}`, city = "Aveiro"], i) => {
    db.prepare(
      "INSERT OR IGNORE INTO sources (id, name, url, recipe) VALUES (?, ?, 'u', '{}')",
    ).run(source, source);
    db.prepare(
      `INSERT INTO events (key, title, venue, city, category, url, status, sessions, last_date,
         listed_dates, first_seen, price, description)
       VALUES (?, ?, ?, ?, 'music', 'https://a.pt', 'unknown', ?, '2099-12-31', '[]', '2026-01-01', ?, ?)`,
    ).run(
      String(i),
      title,
      venue,
      city,
      JSON.stringify([{ start }]),
      i ? "9" : null,
      i ? "Um concerto de jazz com o trio." : null,
    );
    db.prepare("INSERT INTO event_sources (event_id, source_id) VALUES (?, ?)").run(i + 1, source);
  });
  return db;
}
const NIGHT = "2099-01-20T21:30";
const TA = "Teatro Aveirense";

test("one show from two sources is shown once, with what the other knew", () => {
  for (const [a, b] of [
    ["Andy Sheppard Trio", "Andy Sheppard"],
    ["A Re(invenção) dos GNR", "A Re (Invenção) dos Gnr"],
    ["Música na Escola 2027", "Música na Escola"],
    ["Optimista Céptico", "Oliv. Azeméis | Optimista Céptico - Diogo Batáguas"],
  ]) {
    const events = shown([a!, TA, NIGHT, "one"], [b!, `${TA} - Sala Principal`, NIGHT, "two"]);
    assert.equal(events.length, 1, a);
    const [e] = events;
    assert.deepEqual([e!.title, e!.price, e!.sources], [a, "9", ["one", "two"]]);
    assert.match(e!.brief.pt!, /jazz/);
  }
  const morto = "Daqui Fala o morto–Teatro Ribalta[Espetáculo Solidário] Rotary Ílhavo";
  const group = '"Daqui Fala o Morto" Grupo de Teatro Ribalta';
  assert.equal(shown([morto, TA, NIGHT, "one"], [group, TA, NIGHT, "two"]).length, 1);
  assert.equal(shown([morto, TA, NIGHT, "one"], [group, TA, "2099-01-20", "two"]).length, 2);
  const [ideas, cut] = ["Fábrica Ideias Gafanha Nazaré", "Fábrica Ideias Gaf.Nazaré"];
  assert.equal(shown(["Novelaço", ideas, NIGHT, "one"], ["Novelaço", cut, NIGHT, "two"]).length, 1);
  assert.equal(
    shown(["Lan Trio", TA, "2099-01-20", "one"], ["Lan Trio", TA, NIGHT, "two"]).length,
    1,
  );
});

test("shows that only look alike stay apart", () => {
  const first: Show = ["Concerto de Ano Novo", TA, NIGHT, "one"];
  const others: [string, Show][] = [
    ["another hour", ["Concerto de Ano Novo", TA, "2099-01-20T18:00", "two"]],
    ["another day", ["Concerto de Ano Novo", TA, "2099-01-21T21:30", "two"]],
    ["another venue", ["Concerto de Ano Novo", "Igreja das Carmelitas", NIGHT, "two"]],
    ["another city", ["Concerto de Ano Novo", TA, NIGHT, "two", "Porto"]],
    ["another title", ["Concerto de Natal", TA, NIGHT, "two"]],
    ["another title, mostly alike", ["Concerto de Ano Bom", TA, NIGHT, "two"]],
    ["one source lists both", ["Concerto de Ano Novo", TA, NIGHT, "one"]],
  ];
  for (const [why, other] of others) assert.equal(shown(first, other).length, 2, why);
});

test("a source's own events are listed as it gave them, with what became of each", () => {
  const db = stored(
    ["Lan Trio", TA, NIGHT, "one"],
    ["Lan Trio ao vivo", TA, NIGHT, "two"],
    ["Só aqui", TA, "2099-01-05T21:30", "two"],
    ["Retirado", TA, "2099-01-01T21:30", "two"],
  );
  db.exec("UPDATE event_sources SET misses = 4 WHERE event_id = 4");
  const from = (id: string) => sourceEvents(db, { id, name: id });
  assert.deepEqual(
    from("two").map((e) => [e.title, e.shownAs?.title ?? null, e.alsoFrom, e.gone]),
    [
      ["Só aqui", null, [], false],
      ["Lan Trio ao vivo", "Lan Trio", [], false],
      ["Retirado", null, [], true],
    ],
  );
  const [kept] = from("one");
  assert.deepEqual([kept!.alsoFrom, kept!.price], [["two"], null], "nothing borrowed in this view");
});

test("a joined show links to the source that sells the tickets", () => {
  const db = stored(["Lan Trio", TA, NIGHT, "town"], ["Lan Trio", TA, NIGHT, "shop"]);
  const link = () => upcomingEvents(db).map((e) => [e.url, e.status]);
  db.exec("UPDATE events SET url = 'https://shop.pt', status = 'sold_out' WHERE id = 2");
  assert.deepEqual(link(), [["https://shop.pt", "sold_out"]]);
  db.exec("UPDATE events SET status = 'on_sale' WHERE id = 1");
  assert.deepEqual(link(), [["https://a.pt", "on_sale"]]);
});

test("a stored description in an older form is left out, and a column that is gone is an error", () => {
  const db = openDb(":memory:");
  db.exec(`INSERT INTO events (id, key, title, venue, category, url, status, sessions, last_date, listed_dates, first_seen, about)
    VALUES (1, 'k', 'Fado', 'Sala', 'music', 'https://a.pt', 'unknown', '[]', '2099-01-01', '[]', '2026-01-01', '{"known":["Ana"]}')`);
  const row = { ...db.prepare("SELECT * FROM events").get() };
  assert.deepEqual(toEvent(row).known, []);
  delete row.venue;
  assert.throws(() => toEvent(row), /venue/);
});
