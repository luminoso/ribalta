import type { z } from "zod";
import type { Parser } from "../shared/types.ts";
import type { Recipe } from "./scrape/recipe.ts";

type RecipeInput = z.input<typeof Recipe>;

const NOT_EVENTS =
  "\\b(vouchers?|cheque[- ]oferta|cart(ão|ões)[- ]presente|packs?|perlim|pista de gelo|bilhete museu)\\b";

/** BOL's cards carry JSON-LD, but it says InStock even for sold-out shows, so the badge decides. */
const bol = (city: string): RecipeInput => ({
  item: ".montra-itens.eventos .item-montra.evento",
  jsonld: true,
  endDateIsShow: true,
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

/** The shows are listed by category, each on a page of its own. */
const cae = (category?: string): RecipeInput => ({
  item: ".event_item_container",
  key: { prefix: "cae", regex: "/evento/([^/?]+)" },
  fields: {
    title: ".title h4",
    url: { sel: "a", attr: "href" },
    venue: { const: "CAE" },
    city: { const: "Figueira da Foz" },
    date: ".dates",
    summary: ".summary",
    ...(category ? { category: { const: category } } : {}),
  },
  empty: ".events_list .widget_warning",
  detail: {
    date: "var.atc_date_start",
    description: ".text.widget_field",
    price: ".price.widget_field",
    image: { sel: 'meta[property="og:image"]', attr: "content" },
    // On the page for everything else, the show's own page says what it is:
    // "STAND UP COMEDY | M/16 | Duração: 1h30".
    ...(category ? {} : { category: { sel: ".additional_info", regex: "adicional:\\s*([^|]+)" } }),
  },
});

/**
 * A venue's page on Ticketline. A tour is one card there, with the date of its next show in any
 * city, so dates come from the show's own page: only from the lines that name this venue.
 */
const ticketlineVenue = (
  id: number,
  venue: string,
  city: string,
  listedAs: string,
): RecipeInput => {
  const here = `li:contains("${listedAs}")`;
  return {
    // Not the season tickets.
    item: '#eventos .events_list > li:not(:has(a[href^="/assinatura/"]))',
    // The venue's number too, or one tour at two venues would be one event.
    key: { prefix: `ticketline-${id}`, regex: "-(\\d+)$" },
    fields: {
      title: ".title",
      url: { sel: "a[itemprop=url]", attr: "href" },
      venue: { const: venue },
      city: { const: city },
      image: { sel: ".thumb img", attr: "data-src-original" },
    },
    exclude: [
      { field: "title", regex: NOT_EVENTS },
      // A pass for a month of films, such as "Cinema janeiro 2027".
      { field: "title", regex: "^cinema \\p{L}+ 20\\d\\d\\b" },
    ],
    detail: {
      date: [
        { sel: `#sessoes ${here} [itemprop=startDate]`, attr: "content" },
        // A show with many dates has a calendar instead of a list.
        { sel: "script[data-name=calendar-data]", regex: '"startDate":(\\d{10})', all: true },
      ],
      description: "#sinopse .text",
      price: `#sessoes ${here} .price_range > span[itemprop=lowPrice]`,
      category: ".event_detail .metadata .tags_list",
      // A tour's page has no times or prices. Its page for this venue does.
      follow: {
        sel: `#sessoes .aggregators ${here} a[itemprop=url]:not([href*="/sessao/"])`,
        attr: "href",
      },
    },
  };
};

/** Ready to use, but off: whoever installs this picks the venues near them. */
export const DEFAULT_SOURCES: {
  id: string;
  name: string;
  url: string;
  recipe: RecipeInput;
  parser?: Parser;
}[] = [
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
  {
    id: "ticketline-tema",
    name: "TEMA Oliveira de Azeméis",
    url: "https://www.ticketline.pt/salas/sala/210",
    recipe: ticketlineVenue(
      210,
      "TEMA - Teatro Municipal de Oliveira de Azeméis",
      "Oliveira de Azeméis",
      "Oliveira De Azeméis",
    ),
  },
  {
    id: "ticketline-messias",
    name: "Cineteatro Messias",
    url: "https://www.ticketline.pt/salas/sala/3277",
    recipe: ticketlineVenue(3277, "Cineteatro Messias", "Mealhada", "Cineteatro Messias"),
  },
  {
    id: "ticketline-estaleiro",
    name: "Estaleiro Teatral de Aveiro",
    url: "https://www.ticketline.pt/salas/sala/3702",
    recipe: ticketlineVenue(3702, "Estaleiro Teatral de Aveiro", "Aveiro", "Estaleiro Teatral"),
  },
  {
    id: "ticketline-quartel-das-artes",
    name: "Quartel das Artes",
    url: "https://www.ticketline.pt/salas/sala/2639",
    recipe: ticketlineVenue(2639, "Quartel das Artes", "Oliveira do Bairro", "Quartel Das Artes"),
  },
  {
    id: "ticketline-teatro-aveirense",
    name: "Teatro Aveirense on Ticketline",
    url: "https://www.ticketline.pt/salas/sala/117",
    recipe: ticketlineVenue(117, "Teatro Aveirense", "Aveiro", "Teatro Aveirense"),
  },
  {
    id: "super-bock-arena",
    name: "Super Bock Arena",
    url: "https://www.superbockarena.pt/agenda/",
    recipe: {
      item: ".tribe-events-loop .type-tribe_events",
      merge: true,
      fields: {
        title: "a.tribe-event-url",
        url: { sel: "a.tribe-event-url", attr: "href" },
        venue: { const: "Super Bock Arena" },
        city: { const: "Porto" },
        // The card names its categories only in its class.
        category: {
          attr: "class",
          regex: "tribe-events-category-(.+?)(?: tribe-events-organizer|$)",
        },
        date: ".tribe-event-date-start",
        // The tall poster at double size. The one on the event's own page is cut to a banner.
        image: { sel: ".tribe-events-event-image img", attr: "srcset", regex: "^(\\S+)" },
        price: ".ticket-cost",
      },
      detail: {
        description: ".tribe-events-single-event-description > p",
      },
    },
  },
  {
    id: "cae-figueira-da-foz-teatro",
    name: "CAE Figueira da Foz: Teatro",
    url: "https://www.cae.pt/programacao/teatro",
    recipe: cae("Teatro"),
  },
  {
    id: "cae-figueira-da-foz-outros-eventos",
    name: "CAE Figueira da Foz: Outros Eventos",
    url: "https://www.cae.pt/programacao/outros-eventos",
    recipe: cae(),
  },
  {
    id: "cm-ilhavo",
    name: "Município de Ílhavo: Agenda",
    url: "https://www.cm-ilhavo.pt/municipio/comunicacao/eventos",
    recipe: {
      item: 'li:has(> .linl_block a[href*="/eventos/evento/"])',
      key: { prefix: "cm-ilhavo", regex: "/evento/([^/?]+)" },
      next: { sel: ".pagination .next_page a", attr: "href" },
      fields: {
        title: ".linl_hidden",
        url: { sel: "a.linl_overlay", attr: "href" },
        city: { const: "Ílhavo" },
        date: ".dates",
        summary: ".summary",
        image: { sel: ".thumbnail img", attr: "src" },
      },
      // Museum and lighthouse visits every week or month of the year, 139 of them.
      exclude: [
        { field: "title", regex: "^(visita (à casa gafanhoa|ao farol da barra)|dia aberto no )" },
      ],
      detail: {
        // Midnight stands for no time.
        date: { sel: "var.atc_date_start", regex: "^(\\S+(?: (?!00:00:00)\\S+)?)" },
        venue: "var.atc_location",
        description: ".text.widget_field",
        // Smaller than the one in og:image, which can be 10 MB.
        image: { sel: ".image.widget_field img", attr: "src" },
      },
    },
  },
  {
    id: "o-ilhavense",
    name: "O Ilhavense",
    url: "https://oilhavense.com/feed/",
    parser: "ai",
    recipe: {},
  },
];
