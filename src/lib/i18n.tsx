import { CATEGORY_LABELS, createFormat, isLang, plural, type Lang } from "@shared/i18n";
import type { ChangeKind } from "@shared/types";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { When } from "./events";
import { SITE } from "./site";
import { readPrefs, savePrefs } from "./prefs";
import { updatePushLanguage } from "./push";

const en = {
  site: SITE.name,
  pages: "Pages",
  status: "Status",
  about: "About",
  otherLang: "PT, mudar para português",
  toDark: "Use dark theme",
  toLight: "Use light theme",
  close: "Close",
  updated: (when: string) => `Updated ${when}`,
  busiest: (n: number) => `The busiest day has ${plural(n, "event", "events")}`,
  footer:
    "Collected once a day from the venues' own sites. Check the official page before you leave home.",
  feed: "Atom feed",
  sourceStatus: "Source status",
  added: "Added",
  recentlyAdded: "Recently added",
  addedIntro: "Every event still to come, by the day it was found. The newest are at the top.",
  addedCount: (n: number) => plural(n, "event", "events"),
  notFound: "This page does not exist",
  notFoundHelp: "The address may have changed.",
  seeEvents: "See the events",
  broken: "This page could not be shown",
  brokenHelp: "Reload it to try again. If that does not help, your browser may be too old.",
  reload: "Reload",
  /** Read aloud before the short messages at the bottom. */
  messages: "Messages",

  skip: "Skip to the events",
  heading: SITE.area ? `Upcoming events in and around ${SITE.area}` : "Upcoming events",
  /** Before and after the link to Ribalta. */
  instance: SITE.owner ? [`${SITE.owner}'s instance of `, ""] : ["Powered by ", ""],
  by: "by",
  loading: "Loading events",
  loadFailed: "The events could not be loaded",
  loadFailedHelp: "The server did not answer. Try again in a moment.",
  retry: "Try again",
  empty: "No events yet",
  emptyHelp: "Nothing has been collected so far. The first reading takes a few minutes.",
  noMatch: "No events match these filters",
  noMatchHelp: (n: number) =>
    `There ${n === 1 ? "is 1 event" : `are ${n} events`} in total. Remove a filter to see more.`,
  clearFilters: "Clear filters",

  ribbon: "Events per day. Arrow keys choose a day, Enter goes to it",
  noEvents: "no events",
  events: (n: number) => plural(n, "event", "events"),
  later: (days: number, month: string) => `and ${plural(days, "day", "days")} from ${month}`,

  filter: "Filter events",
  search: "Search",
  searchLabel: "Search events",
  filters: "Filters",
  category: "Category",
  city: "City",
  venue: "Venue",
  period: "Dates",
  show: "Show",
  clear: "Clear",
  hideSoldOut: "Hide sold out",
  onlyNew: "New only",
  onlyKnown: "Well known only",
  see: (events: string) => `See ${events}`,
  when: {
    all: "Any date",
    week: "Next 7 days",
    weekend: "This weekend",
    month: "Next 30 days",
  } satisfies Record<When, string>,
  view: "View",
  timeline: "Timeline",
  table: "Table",

  today: "today",
  until: (day: string) => `until ${day}`,
  isNew: "New",
  newSession: "New session",
  newHelp: {
    event: (day: string) => `On the list since ${day}. An event is marked as new for 7 days.`,
    session: (day: string) =>
      `This session has been here since ${day}. The show was already listed with other sessions.`,
  },
  soldOut: "Sold out",
  date: "Date",
  event: "Event",
  price: "Price",
  whenLabel: "When",
  where: "Where",
  source: "Source",
  fame: { 3: "Internationally known", 2: "Well known", 1: "On Wikipedia" },
  enlargePoster: "Enlarge the poster",
  posterOf: (title: string) => `Poster of ${title}`,
  who: "Who",
  proof: (languages: number, views: number) =>
    `Wikipedia in ${plural(languages, "language", "languages")}, about ${views.toLocaleString("en-GB")} views a month`,
  noDescription: "The source does not publish a description of this event.",
  tickets: "Tickets and information",
  eventPage: "See the event page",
  newTab: "(opens in a new tab)",
  gone: "This event is no longer listed",
  goneHelp: "It may have passed, or the venue may have withdrawn it.",

  notify: "Get notified",
  notifyOn: "Notifications on",
  notifyTitle: "New event notifications",
  notifyUnsupported: "This browser cannot show notifications for this page. You can follow the",
  notifyIos:
    "On iPhone and iPad, first add this page to the home screen (Share, Add to Home Screen) and open it from there.",
  notifyDenied:
    "Notifications are blocked for this site. Allow them in the browser settings and reload the page.",
  notifyHelp: "At most one a day, and only when there are new events.",
  notifyFiltered: (names: string) => `Your filters apply: ${names}.`,
  notifyAll: "To get only some of them, set the filters on the page first.",
  notifyStart: "Turn on",
  notifyStop: "Turn off",
  notifyCurrent: (names: string) =>
    names ? `You are notified about: ${names}.` : "You are notified about every new event.",
  notifyUseFilters: "Use the current filters",
  notifyUseAll: "Get them all",
  notifyStarted: "You will be notified when there are new events.",
  notifyStopped: "Notifications are off.",
  notifyFailed: "That could not be saved. Try again in a moment.",

  statusFailed: "The status could not be loaded. Try reloading the page.",
  allFine: "Every active source was read without errors.",
  failing: (n: number) =>
    `${plural(n, "source", "sources")} failed at the last reading. Events already known stay on the list.`,
  lastRead: (when: string) => `Last reading ${when}.`,
  readingNow: "A reading is in progress.",
  nextRead: (when: string) => `The next one is on ${when}.`,
  state: "State",
  lastReading: "Last reading",
  lastChange: "Last change",
  recentReadings: "Recent readings",
  changed: (when: string) => `Changed ${when}`,
  paused: "Paused",
  waiting: "Not read yet",
  working: "Working",
  lastFailed: "Last reading failed",
  never: "never",
  none: "none",
  failures: "failures",
  readings: "Readings",
  eventsLabel: "Events",
  byMonth: "Events by month",
  byCategory: "Events by category",
  recentChanges: "Recent changes",
  noChanges:
    "Nothing has changed since the first reading. Events that are new, sold out or withdrawn show up here.",
  kinds: {
    new: "New",
    returned: "Back",
    soldOut: "Sold out",
    onSale: "On sale again",
    moved: "New date",
    gone: "Withdrawn",
  } satisfies Record<ChangeKind, string>,
};

const pt: typeof en = {
  site: SITE.name,
  pages: "Páginas",
  status: "Estado",
  about: "Sobre",
  otherLang: "EN, switch to English",
  toDark: "Usar tema escuro",
  toLight: "Usar tema claro",
  close: "Fechar",
  updated: (when) => `Atualizado ${when}`,
  busiest: (n) => `O dia mais cheio tem ${plural(n, "evento", "eventos")}`,
  footer:
    "Informação recolhida uma vez por dia nos sites das salas. Confirme na página oficial antes de sair de casa.",
  feed: "Feed Atom",
  sourceStatus: "Estado das fontes",
  added: "Novos",
  recentlyAdded: "Adicionados há pouco",
  addedIntro:
    "Todos os eventos que ainda vão acontecer, pelo dia em que foram encontrados. Os mais recentes estão em cima.",
  addedCount: (n) => plural(n, "evento", "eventos"),
  notFound: "Esta página não existe",
  notFoundHelp: "O endereço pode ter mudado.",
  seeEvents: "Ver os eventos",
  broken: "Não foi possível mostrar esta página",
  brokenHelp:
    "Recarregue-a para tentar outra vez. Se não resultar, o browser pode ser demasiado antigo.",
  reload: "Recarregar",
  messages: "Mensagens",

  skip: "Saltar para os eventos",
  heading: SITE.area ? `Próximos eventos em ${SITE.area} e arredores` : "Próximos eventos",
  instance: SITE.owner ? ["", `, instância de ${SITE.owner}`] : ["Feito com ", ""],
  by: "de",
  loading: "A carregar eventos",
  loadFailed: "Não foi possível carregar os eventos",
  loadFailedHelp: "O servidor não respondeu. Tente outra vez dentro de momentos.",
  retry: "Tentar outra vez",
  empty: "Ainda não há eventos",
  emptyHelp: "Ainda não foi recolhido nada. A primeira leitura demora alguns minutos.",
  noMatch: "Nenhum evento com estes filtros",
  noMatchHelp: (n) =>
    `Há ${plural(n, "evento", "eventos")} no total. Retire um filtro para ver mais.`,
  clearFilters: "Limpar filtros",

  ribbon: "Eventos por dia. Setas para escolher o dia, Enter para ir para lá",
  noEvents: "sem eventos",
  events: (n) => plural(n, "evento", "eventos"),
  later: (days, month) => `e ${plural(days, "dia", "dias")} a partir de ${month}`,

  filter: "Filtrar eventos",
  search: "Procurar",
  searchLabel: "Procurar eventos",
  filters: "Filtros",
  category: "Categoria",
  city: "Cidade",
  venue: "Sala",
  period: "Datas",
  show: "Mostrar",
  clear: "Limpar",
  hideSoldOut: "Sem esgotados",
  onlyNew: "Só novidades",
  onlyKnown: "Só conhecidos",
  see: (events) => `Ver ${events}`,
  when: {
    all: "Todas as datas",
    week: "Próximos 7 dias",
    weekend: "Este fim de semana",
    month: "Próximos 30 dias",
  },
  view: "Vista",
  timeline: "Cronologia",
  table: "Tabela",

  today: "hoje",
  until: (day) => `até ${day}`,
  isNew: "Novo",
  newSession: "Nova sessão",
  newHelp: {
    event: (day) => `Na lista desde ${day}. Um evento fica marcado como novo durante 7 dias.`,
    session: (day) => `Esta sessão está aqui desde ${day}. O espetáculo já tinha outras sessões.`,
  },
  soldOut: "Esgotado",
  date: "Data",
  event: "Evento",
  price: "Preço",
  whenLabel: "Quando",
  where: "Onde",
  source: "Fonte",
  fame: { 3: "Conhecido internacionalmente", 2: "Conhecido", 1: "Na Wikipédia" },
  enlargePoster: "Ampliar o cartaz",
  posterOf: (title) => `Cartaz de ${title}`,
  who: "Quem",
  proof: (languages, views) =>
    `Wikipédia em ${plural(languages, "língua", "línguas")}, cerca de ${views.toLocaleString("pt-PT")} visitas por mês`,
  noDescription: "A fonte não publica uma descrição deste evento.",
  tickets: "Bilhetes e informações",
  eventPage: "Ver página do evento",
  newTab: "(abre noutro separador)",
  gone: "Este evento já não está na lista",
  goneHelp: "Pode já ter acontecido ou ter sido retirado pela sala.",

  notify: "Receber avisos",
  notifyOn: "Avisos ativos",
  notifyTitle: "Avisos de novos eventos",
  notifyUnsupported: "Este browser não permite avisos nesta página. Pode seguir as novidades pelo",
  notifyIos:
    "No iPhone e no iPad, primeiro adicione esta página ao ecrã principal (Partilhar, Adicionar ao ecrã principal) e abra-a a partir daí.",
  notifyDenied:
    "Os avisos estão bloqueados para este site. Autorize-os nas definições do browser e recarregue a página.",
  notifyHelp: "No máximo um aviso por dia, só quando aparecem eventos novos.",
  notifyFiltered: (names) => `Os seus filtros aplicam-se: ${names}.`,
  notifyAll: "Para receber só alguns, escolha primeiro os filtros na página.",
  notifyStart: "Ativar avisos",
  notifyStop: "Desativar avisos",
  notifyCurrent: (names) =>
    names ? `Recebe avisos de: ${names}.` : "Recebe avisos de todos os eventos novos.",
  notifyUseFilters: "Usar os filtros atuais",
  notifyUseAll: "Receber todos",
  notifyStarted: "Vai receber um aviso quando houver novidades.",
  notifyStopped: "Deixou de receber avisos.",
  notifyFailed: "Não foi possível guardar. Tente outra vez dentro de momentos.",

  statusFailed: "Não foi possível carregar o estado. Tente recarregar a página.",
  allFine: "Todas as fontes ativas foram lidas sem erros.",
  failing: (n) =>
    `${plural(n, "fonte falhou", "fontes falharam")} na última leitura. Os eventos já conhecidos continuam na lista.`,
  lastRead: (when) => `Última leitura ${when}.`,
  readingNow: "Há uma leitura a decorrer.",
  nextRead: (when) => `A próxima é a ${when}.`,
  state: "Estado",
  lastReading: "Última leitura",
  lastChange: "Última mudança",
  recentReadings: "Leituras recentes",
  changed: (when) => `Mudou ${when}`,
  paused: "Em pausa",
  waiting: "Por ler",
  working: "A funcionar",
  lastFailed: "Última leitura falhou",
  never: "nunca",
  none: "nenhuma",
  failures: "falhas",
  readings: "Leituras",
  eventsLabel: "Eventos",
  byMonth: "Eventos por mês",
  byCategory: "Eventos por categoria",
  recentChanges: "Mudanças recentes",
  noChanges:
    "Ainda não houve mudanças desde a primeira leitura. Eventos novos, esgotados ou retirados aparecem aqui.",
  kinds: {
    new: "Novo",
    returned: "De volta",
    soldOut: "Esgotou",
    onSale: "Tem bilhetes",
    moved: "Mudou de data",
    gone: "Retirado",
  },
};

const LANGUAGES = {
  en: { lang: "en" as Lang, t: en, f: createFormat("en") },
  pt: { lang: "pt" as Lang, t: pt, f: createFormat("pt") },
};

/** The address wins, then the saved choice, then what the server picked from the browser. */
function firstLang(): Lang {
  const asked = new URLSearchParams(location.search).get("lang");
  // The address loses it on the first change of a filter. An own choice made before stays.
  if (isLang(asked) && !readPrefs().lang) savePrefs({ lang: asked });
  const found = [asked, readPrefs().lang, document.documentElement.lang.slice(0, 2)].find(isLang);
  return found ?? "en";
}

const I18n = createContext({ ...LANGUAGES.en, setLang: (_: Lang) => {} });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState(firstLang);
  const value = useMemo(
    () => ({
      ...LANGUAGES[lang],
      setLang: (next: Lang) => {
        savePrefs({ lang: next });
        setLang(next);
        void updatePushLanguage(next);
      },
    }),
    [lang],
  );
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}

export function useI18n() {
  const { lang, ...rest } = useContext(I18n);
  const labels: Partial<Record<string, string>> = CATEGORY_LABELS[lang];
  return {
    ...rest,
    lang,
    category: (c: string) => labels[c] ?? c,
  };
}

/** Public pages only: the admin area is always in English and sets its own. */
export function usePageTitle(title?: string): void {
  const { t, lang } = useI18n();
  useEffect(() => {
    document.documentElement.lang = lang === "pt" ? "pt-PT" : "en";
    document.title = title ? `${title}, ${t.site}` : t.site;
  }, [title, t, lang]);
}
