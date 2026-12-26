import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  calmTitle,
  categorize,
  parseDetail,
  parseListing,
  saysEmpty,
  parsePrice,
  Recipe,
} from "../server/scrape/recipe.ts";
import { DEFAULT_SOURCES } from "../server/sources.ts";

const TODAY = "2026-12-25";
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const source = (id: string) => {
  const s = DEFAULT_SOURCES.find((d) => d.id === id)!;
  return { url: s.url, recipe: Recipe.parse(s.recipe) };
};
const listing = (id: string, file: string) => {
  const { url, recipe } = source(id);
  return parseListing(fixture(file), recipe, url, TODAY);
};

test("BOL listing: dates, price and link come from the card's data", () => {
  const items = listing("bol_agueda", "bol-listing.html");
  assert.equal(items.length, 5);
  const evita = items.find((i) => i.key === "bol:190045")!;
  assert.equal(evita.title, "Evita");
  assert.equal(evita.venue, "Centro de Artes de Águeda");
  assert.equal(evita.price, "15");
  assert.equal(evita.status, "on_sale");
  assert.deepEqual(evita.sessions, [{ start: "2027-01-15T21:30" }, { start: "2027-01-16T21:30" }]);
});

test("BOL listing: the sold-out badge beats the InStock in the data", () => {
  const items = listing("bol_agueda", "bol-listing.html");
  assert.match(fixture("bol-listing.html"), /InStock/);
  assert.deepEqual(
    items.filter((i) => i.status === "sold_out").map((i) => i.title),
    ["Joana Tavares"],
  );
});

test("BOL detail: a synopsis with nested paragraphs is read up to the next heading", () => {
  const { recipe } = source("bol_agueda");
  const { description } = parseDetail(fixture("bol-detail.html"), recipe, TODAY, "https://a.pt/e");
  assert.match(description!, /^SINOPSE - TOUR ‘INVERBO’/);
  assert.match(description!, /música portuguesa/);
  assert.doesNotMatch(description!, /Preços/);
});

test("Teatro Aveirense: school sessions are excluded, their public twin is kept", () => {
  const items = listing("teatroaveirense", "ta-listing.html");
  const school = items.find((i) => i.key === "ta:quebra-cabecas-v")!;
  const open = items.find((i) => i.key === "ta:quebra-cabecas")!;
  assert.match(school.excludedBy!, /summary/);
  assert.equal(open.excludedBy, null);
  assert.equal(open.title, "Quebra-Cabeças");
  assert.equal(open.subtitle, "Cláudia Nóvoa");
  assert.equal(items.find((i) => i.key === "ta:concerto-de-ano-novo")!.status, "sold_out");
});

test("Teatro Aveirense detail: every session with time and room, and the price", () => {
  const { recipe } = source("teatroaveirense");
  const detail = parseDetail(fixture("ta-detail.html"), recipe, TODAY, "https://a.pt/e");
  assert.deepEqual(detail.sessions, [
    { start: "2027-01-01T18:00", room: "Sala Principal" },
    { start: "2027-01-02T21:30", room: "Sala Principal" },
  ]);
  assert.equal(detail.price, "5");
});

test("Ticketline: 'Top da semana' uses the same cards and is ignored", () => {
  assert.match(fixture("ticketline-listing.html"), /Top da semana/);
  const items = listing("ticketline_auchan", "ticketline-listing.html");
  assert.ok(items.length >= 1);
  assert.ok(items.every((i) => i.category === "Formação"));
  assert.deepEqual(items[0]!.sessions, [{ start: "2027-01-09" }]);
});

test("a recipe with no selectors reads schema.org events from any page", () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"MusicEvent","name":"Jazz &amp; Blues",
    "url":"/e/1","startDate":"2027-03-01T21:00:00+00:00","location":{"name":"Bar"},"offers":[{"price":"12"},{"price":"9"}]},
    {"@type":"Organization","name":"x"}]}</script><script type="application/ld+json">{broken</script>`;
  const [item, ...rest] = parseListing(html, Recipe.parse({}), "https://bar.pt/agenda", TODAY);
  assert.equal(rest.length, 0);
  assert.equal(item!.title, "Jazz & Blues");
  assert.equal(item!.url, "https://bar.pt/e/1");
  assert.equal(item!.key, "bar.pt/e/1");
  assert.equal(item!.price, "9");
});

test("links that are not http are rejected", () => {
  const html = `<div class=e><a href="javascript:alert(1)">X</a></div>`;
  const recipe = Recipe.parse({
    item: ".e",
    fields: { title: "a", url: { sel: "a", attr: "href" } },
  });
  assert.equal(parseListing(html, recipe, "https://a.pt", TODAY)[0]!.problem, "no link");
});

test("calmTitle", () => {
  assert.equal(
    calmTitle("CONCERTO DE ANO NOVO | LENA D'ÁGUA"),
    "Concerto de Ano Novo | Lena D'Água",
  );
  assert.equal(
    calmTitle("CELTIC LEGENDS | Santa Maria da Feira"),
    "Celtic Legends | Santa Maria da Feira",
  );
  assert.equal(calmTitle("EXODUS II"), "Exodus II");
  assert.equal(calmTitle("GNR"), "GNR");
  assert.equal(calmTitle("Capitão Fausto [ESTREIA]"), "Capitão Fausto");
});

test("parsePrice", () => {
  assert.equal(parsePrice("Plateia 35€ Balcão 30€"), "30");
  assert.equal(parsePrice("Geral: 7,50 euros"), "7.5");
  assert.equal(parsePrice("Entrada livre"), "0");
  assert.equal(parsePrice("Maiores de 6 anos"), null);
  assert.equal(parsePrice("10 a 15 €"), "10");
  assert.equal(parsePrice("1.250,50 €"), "1250.5");
  assert.equal(parsePrice("Preço: 15 €. Desconto de 3 € para estudantes"), "15");
  assert.equal(parsePrice("Entrada livre. Jantar 20€"), "0");
  assert.equal(parsePrice("Entrada livre para crianças. Geral 10€"), "10");
});

test("categorize", () => {
  assert.equal(categorize("Teatro & Arte Stand-Up", "x"), "comedy");
  assert.equal(categorize("Teatro & Arte Musical", "x"), "theatre");
  assert.equal(categorize("Música & Festivais Dança", "x"), "dance");
  assert.equal(categorize("Formação", "Risotto"), "workshops");
  assert.equal(categorize(null, "Coisa"), "other");
  assert.equal(categorize("talks", "x"), "talks");
});

test("BOL: a venue with one event leads straight to it", () => {
  const { url, recipe } = source("bol_campus_santiago");
  const [event, ...rest] = parseListing(fixture("bol-single.html"), recipe, url, TODAY);
  assert.equal(rest.length, 0);
  assert.equal(event!.key, "bol:187697");
  assert.equal(event!.title, "Concerto Áurea – 32.º Aniversário da AFUAv");
  assert.equal(event!.venue, "Campus de Santiago");
  assert.equal(event!.city, "Aveiro");
  assert.equal(categorize(event!.category, event!.title), "music");
  assert.equal(event!.status, "on_sale");
  assert.equal(event!.sessions[0]!.start, "2027-01-16T21:30");
  const soldOut = fixture("bol-single.html").replace(
    "<body>",
    '<body><li class="itemEsgotado">Esgotado</li>',
  );
  assert.equal(parseListing(soldOut, recipe, url, TODAY)[0]!.status, "sold_out");
});

test("BOL: a venue with nothing on says so, and a page with events does not", () => {
  const { recipe } = source("bol_campus_santiago");
  assert.equal(saysEmpty(fixture("bol-none.html"), recipe), true);
  assert.equal(saysEmpty(fixture("bol-listing.html"), recipe), false);
  assert.equal(saysEmpty(fixture("bol-single.html"), recipe), false);
});

test("Super Bock Arena: performances with one title are one event with several dates", () => {
  const { url, recipe } = source("super-bock-arena");
  const [ovo, orchestra, ...rest] = parseListing(fixture("sba-listing.html"), recipe, url, TODAY);
  assert.equal(rest.length, 0);
  assert.equal(ovo!.key, "www.superbockarena.pt#cirque-du-soleil-ovo");
  assert.deepEqual(
    ovo!.sessions.map((s) => s.start),
    ["2027-01-06T20:30", "2027-01-07T20:30", "2027-01-08T21:30"],
  );
  assert.equal(ovo!.price, "45");
  assert.match(ovo!.image!, /675x1200\.jpg$/);
  assert.equal(categorize(ovo!.category, ovo!.title), "family");
  assert.equal(categorize(orchestra!.category, orchestra!.title), "music");
});

test("CAE: two shows, with time, price and category from their own page", () => {
  const { url, recipe } = source("cae-figueira-da-foz-outros-eventos");
  const [first, second] = parseListing(fixture("cae-listing.html"), recipe, url, TODAY);
  assert.equal(first!.key, "cae:optimista-ceptico-diogo-bataguas");
  assert.deepEqual(first!.sessions, [{ start: "2027-02-06" }]);
  assert.equal(second!.city, "Figueira da Foz");
  const detail = parseDetail(fixture("cae-detail.html"), recipe, TODAY, first!.url!);
  assert.deepEqual(detail.sessions, [{ start: "2027-02-06T21:30" }]);
  assert.equal(detail.price, "18");
  assert.equal(categorize(detail.category, ""), "comedy");
  assert.equal(saysEmpty(fixture("cae-none.html"), recipe), true);
  assert.equal(saysEmpty(fixture("cae-listing.html"), recipe), false);
});

test("Ticketline venue: no dates from the listing, no season tickets, no film passes", () => {
  const items = listing("ticketline-teatro-aveirense", "ticketline-venue.html");
  const kept = items.filter((i) => !i.excludedBy);
  assert.equal(kept.length, 8);
  assert.ok(kept.every((i) => i.problem === null && i.sessions.length === 0 && i.image));
  // Its card says 21 January, which is another city.
  assert.equal(
    kept.find((i) => i.title === "Quando Menos Se Espera")!.key,
    "ticketline-117:106429",
  );
  const [here, there] = [source("ticketline-tema"), source("ticketline-messias")];
  const keys = [here, there].map(
    (s) => parseListing(fixture("ticketline-venue.html"), s.recipe, s.url, TODAY)[0]!.key,
  );
  assert.notEqual(keys[0], keys[1], "one tour at two venues is two events");
});

test("Ticketline tour: only this venue's date, and the link to its page here", () => {
  const read = (id: string, file: string) =>
    parseDetail(fixture(file), source(id).recipe, TODAY, "https://www.ticketline.pt/evento/x-1");
  const tema = read("ticketline-tema", "ticketline-tour.html");
  assert.deepEqual(tema.sessions, [{ start: "2027-02-13" }]);
  assert.deepEqual(tema.follow, ["https://www.ticketline.pt/evento/optimista-ceptico-109566"]);
  assert.deepEqual(read("ticketline-messias", "ticketline-tour.html").sessions, [
    { start: "2027-01-23" },
  ]);
  const absent = read("ticketline-quartel-das-artes", "ticketline-tour.html");
  assert.deepEqual([absent.sessions, absent.follow], [[], []]);

  const stop = read("ticketline-tema", "ticketline-tour-stop.html");
  assert.deepEqual(stop.sessions, [{ start: "2027-02-13T21:30" }]);
  assert.equal(stop.price, "21.48");
  assert.equal(categorize(stop.category, ""), "comedy");
  assert.deepEqual(stop.follow, [], "booking pages say nothing more");

  assert.deepEqual(read("ticketline-messias", "ticketline-calendar.html").sessions, [
    { start: "2027-05-21T21:30" },
    { start: "2027-05-22T15:30" },
  ]);
});

test("schema.org's endDate is when a show ends, unless the rules say it is the last one", () => {
  const sessions = (startDate: string, endDate: string, endDateIsShow?: boolean) =>
    parseListing(
      `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name: "X", url: "/x", startDate, endDate })}</script>`,
      Recipe.parse({ jsonld: true, endDateIsShow }),
      "https://venue.test",
      "2026-12-26",
    )[0]!.sessions;
  const start = "2027-01-15T21:30";
  assert.deepEqual(sessions(start, "2027-01-15T23:30"), [{ start }]);
  assert.deepEqual(sessions(start, "2027-01-16T00:45"), [{ start }], "after midnight");
  assert.deepEqual(sessions(start, "2027-01-15"), [{ start }]);
  assert.deepEqual(sessions("2027-01-15", "2027-01-16"), [
    { start: "2027-01-15", end: "2027-01-16" },
  ]);
  assert.deepEqual(sessions(start, "2027-01-20T21:30"), [{ start, end: "2027-01-20" }]);
  assert.deepEqual(sessions("2027-01-15T16:00", start, true), [
    { start: "2027-01-15T16:00" },
    { start },
  ]);
});
