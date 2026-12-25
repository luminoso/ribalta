import assert from "node:assert/strict";
import { test } from "node:test";
import { briefOf } from "../server/brief.ts";

test("a venue's own summary is used as it is", () => {
  const summary =
    "[ESTREIA] Uma noite de humor com Nilton, num espetáculo a solo cheio de histórias.";
  assert.equal(
    briefOf(summary, "Outro texto, muito mais longo, que não é preciso."),
    "Uma noite de humor com Nilton, num espetáculo a solo cheio de histórias.",
  );
});

test("a film gets its director and its plot", () => {
  const plot =
    "A história de um país contada através da história de uma das suas grandes companhias de dança. É esta a proposta.";
  assert.equal(
    briefOf("Um filme de Marco Martins.", plot),
    "Um filme de Marco Martins. A história de um país contada através da história de uma das suas grandes companhias de dança.",
  );
});

test("a long plot is cut at a word, not dropped", () => {
  const plot = `Uma astrónoma ${"faz de tudo para evitar o amor ".repeat(12)}e o casamento.`;
  const brief = briefOf("Um filme de Tina Gharavi.", plot)!;
  assert.ok(brief.startsWith("Um filme de Tina Gharavi. Uma astrónoma faz"));
  assert.ok(brief.length <= 203 && /\p{L}\.\.\.$/u.test(brief));
});

test("headings at the top are skipped", () => {
  const body = "Tour Maresia apresenta Bárbara Bandeira num formato acústico, íntimo e especial.";
  assert.equal(briefOf(null, `TOUR MARESIA\n\n${body}\n\nInspirada por Lusa.`), body);
  assert.equal(briefOf(null, `Do Pomar ao Prato.\n\nDoce e Salgado\n\n${body}`), body);
});

test("lines broken in the middle of a sentence are joined", () => {
  assert.equal(
    briefOf(
      null,
      "Depois de duas temporadas esgotadas no Teatro da Trindade\nINATEL, a peça parte\nem digressão.",
    ),
    "Depois de duas temporadas esgotadas no Teatro da Trindade INATEL, a peça parte em digressão.",
  );
});

test("short or missing text", () => {
  assert.equal(briefOf(null, null), null);
  assert.equal(briefOf("Um filme de X.", null), "Um filme de X.");
  assert.equal(briefOf(null, "Concerto."), "Concerto.");
  assert.equal(briefOf("Concerto.", "Concerto."), "Concerto.");
});

test("a quotation that is cut off loses its opening mark", () => {
  assert.equal(
    briefOf(
      null,
      '"Há segredos que parecem perfeitos até ao dia em que tudo começa a correr mal. Joaquim tem duas vidas."',
    ),
    "Há segredos que parecem perfeitos até ao dia em que tudo começa a correr mal.",
  );
});
