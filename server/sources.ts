import type { z } from "zod";
import type { Recipe } from "./scrape/recipe.ts";

type RecipeInput = z.input<typeof Recipe>;

const NOT_EVENTS =
  "\\b(vouchers?|cheque[- ]oferta|cart(ão|ões)[- ]presente|packs?|perlim|pista de gelo|bilhete museu)\\b";

/** BOL's cards carry JSON-LD, but it says InStock even for sold-out shows, so the badge decides. */
const bol = (city: string): RecipeInput => ({
  item: ".montra-itens.eventos .item-montra.evento",
  jsonld: true,
  key: { prefix: "bol", regex: "/Bilhetes/(\\d+)" },
  fields: {
    title: ".overlay a.nome",
    url: { sel: ".overlay a.nome", attr: "href" },
    venue: { sel: ".base + .overlay a.entidade", regex: "(?:.* - )?(.+)$" },
    city: { const: city },
    category: ".overlay .descricao",
    image: { sel: ".base img", attr: "src" },
    soldOut: ".label-esgotado",
  },
  // A search with one result leads straight to that event.
  single: {
    category: "#infoNomeEsp + span",
    city: { const: city },
    soldOut: "li.itemEsgotado",
  },
  empty: "#Corpo_MensagemSemResultados",
  exclude: [
    { field: "category", regex: "cinema|desporto" },
    { field: "title", regex: NOT_EVENTS },
  ],
  detail: {
    description: { sel: '.info-restante h3:contains("Sinopse")', until: "h3" },
    // The listing's poster is 185 pixels wide, this one 740.
    image: { sel: 'meta[property="og:image"]', attr: "content" },
  },
});

export const DEFAULT_SOURCES: { id: string; name: string; url: string; recipe: RecipeInput }[] = [
  {
    id: "teatroaveirense",
    name: "Teatro Aveirense",
    url: "https://www.teatroaveirense.pt/pt/programacao/",
    recipe: {
      item: ".programa_item",
      key: { prefix: "ta", regex: "/evento/([^/]+)" },
      fields: {
        title: { sel: "h2", own: true },
        subtitle: "h2 span",
        url: { sel: ".evento_wrap > a", attr: "href" },
        venue: { const: "Teatro Aveirense" },
        city: { const: "Aveiro" },
        category: ".categoria-item span:last-child",
        date: ".data",
        image: { sel: ".img img", attr: "src" },
        summary: ".resumo",
        soldOut: { sel: ".resumo", regex: "esgotado" },
      },
      exclude: [{ field: "summary", regex: "^\\W*sess(ão|ões) para (o )?público escolar\\W*$" }],
      detail: {
        date: ".horarios li",
        description: ".texto > div",
        price: ".ficha_tecnica",
      },
    },
  },
  {
    id: "bol_agueda",
    name: "Centro de Artes de Águeda",
    url: "https://www.bol.pt/Comprar/Pesquisa?q=&dist=1&e=j1U1",
    recipe: bol("Águeda"),
  },
  {
    id: "bol_europarque",
    name: "Europarque",
    url: "https://www.bol.pt/Comprar/Pesquisa?q=&dist=1&e=ThCs",
    recipe: bol("Santa Maria da Feira"),
  },
  {
    id: "bol_ilhavo_cultura",
    name: "Casa da Cultura de Ílhavo",
    url: "https://www.bol.pt/Comprar/Pesquisa?q=&dist=1&e=TJa",
    recipe: bol("Ílhavo"),
  },
  {
    id: "bol_ilhavo_municipio",
    name: "Município de Ílhavo",
    url: "https://ilhavo.bol.pt/",
    recipe: bol("Ílhavo"),
  },
  {
    id: "bol_campus_santiago",
    name: "Campus de Santiago",
    url: "https://www.bol.pt/Comprar/Pesquisa?q=&dist=1&e=GMDUdaK9",
    recipe: bol("Aveiro"),
  },
  {
    id: "bol_campus_univ_santiago",
    name: "Campus Univ. Santiago",
    url: "https://www.bol.pt/Comprar/Pesquisa?q=&dist=1&e=ejQu",
    recipe: bol("Aveiro"),
  },
  {
    id: "ticketline_auchan",
    name: "Auchan Live Academia",
    url: "https://www.ticketline.pt/evento/auchan-live-academia-aveiro-98167",
    recipe: {
      // "Top da semana" further down the page uses the same cards for other venues.
      item: "#sessoes #eventList .events_list > li",
      key: { prefix: "ticketline", regex: "-(\\d+)$" },
      fields: {
        title: ".title",
        subtitle: ".details .state",
        url: { sel: "a[itemprop=url]", attr: "href" },
        venue: { const: "Academia Auchan Live" },
        city: { const: "Aveiro" },
        category: ".categories",
        date: { sel: ".date", attr: "data-date" },
        image: { sel: ".thumb img", attr: "data-src-original" },
      },
      exclude: [{ field: "title", regex: NOT_EVENTS }],
      detail: {
        date: { sel: "#sessoes .date[itemprop=startDate]", attr: "content" },
        description: "#sinopse .text",
        price: "#sessoes .price_range > span[itemprop=lowPrice]",
      },
    },
  },
];
