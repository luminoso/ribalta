import type { EventItem, EventsResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EventSheet } from "@/components/event-sheet";
import { EventsTable, type Sort } from "@/components/events-table";
import { FilterBar, type Options, type View } from "@/components/filter-bar";
import { NotifyButton } from "@/components/notify-button";
import { Ribbon, tally } from "@/components/ribbon";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { Timeline } from "@/components/timeline";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import {
  countEvents,
  entriesOf,
  filterEntries,
  fromFilters,
  isNew,
  NO_FILTERS,
  parseSearch,
  toFilters,
  today,
  type Filters,
  type Search,
} from "@/lib/events";
import { ago, plural } from "@/lib/format";
import { readPrefs, savePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/")({
  validateSearch: parseSearch,
  component: EventsPage,
});

const STALE_HOURS = 36;

function optionsOf(events: EventItem[], now: string): Options {
  const count = (pick: (e: EventItem) => string | null) => {
    const counts = new Map<string, number>();
    for (const e of events) {
      const v = pick(e);
      if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt"));
  };
  return {
    categories: count((e) => e.category),
    cities: count((e) => e.city),
    venues: count((e) => e.venue),
    hasNew: events.some((e) => isNew(e, now)),
  };
}

/** The day at the top of the list, just under the sticky ribbon. */
function useCurrentDay(ready: unknown): string | null {
  const [day, setDay] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = innerWidth < 640 ? 150 : 170;
      let found: string | null = null;
      for (const el of document.querySelectorAll<HTMLElement>("[data-day]")) {
        if (el.getBoundingClientRect().top > line && found) break;
        found = el.dataset.day ?? null;
      }
      setDay(found);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(update);
    };
    update();
    addEventListener("scroll", onScroll, { passive: true });
    return () => {
      removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [ready]);
  return day;
}

function EventsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const now = today();
  const { data, error, refetch, isPending } = useQuery({
    queryKey: ["events"],
    queryFn: () => api<EventsResponse>("/events"),
  });
  const [sort, setSort] = useState<Sort>({ key: "day", down: false });
  const view: View = search.vista === "tabela" ? "tabela" : "cronologia";
  const filters = useMemo(() => toFilters(search), [search]);

  // A bare address restores the reader's last filters; a link with its own filters wins.
  useEffect(() => {
    const saved = readPrefs().search;
    const { evento, ...own } = search;
    if (saved && Object.keys(own).length === 0) {
      void navigate({
        search: { ...parseSearch({ ...saved }), ...(evento ? { evento } : {}) },
        replace: true,
      });
    }
    void api("/visit", "POST").catch(() => {});
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = (next: Search) => {
    const { evento: _, ...kept } = next;
    savePrefs({ search: kept });
    void navigate({ search: next, replace: true, resetScroll: false });
  };
  const withView = (s: Search, v: View): Search => (v === "tabela" ? { ...s, vista: "tabela" } : s);
  const setFilters = (f: Filters) => apply(withView(fromFilters(f), view));

  const all = useMemo(() => entriesOf(data?.events ?? [], now), [data, now]);
  const shown = useMemo(() => filterEntries(all, filters, now), [all, filters, now]);
  const options = useMemo(() => optionsOf(data?.events ?? [], now), [data, now]);
  const current = useCurrentDay(useMemo(() => [shown, view, sort], [shown, view, sort]));

  const jump = useCallback(
    (day: string) => {
      setSort({ key: "day", down: false });
      requestAnimationFrame(() => {
        const rows = [...document.querySelectorAll<HTMLElement>("[data-day]")];
        const target = rows.find((r) => r.dataset.day! >= day) ?? rows.at(-1);
        target?.scrollIntoView({ block: "start", behavior: "smooth" });
      });
    },
    [setSort],
  );

  const stale = data?.updatedAt
    ? Date.now() - Date.parse(data.updatedAt) > STALE_HOURS * 3_600_000
    : false;

  return (
    <div className="[--day-scroll:132px] [--sticky-top:84px] sm:[--day-scroll:152px] sm:[--sticky-top:104px]">
      <a
        href="#eventos"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3"
      >
        Saltar para os eventos
      </a>
      <SiteHeader>
        {data?.updatedAt && (
          <p
            className={cn(
              "data text-[15px] max-md:hidden",
              stale ? "text-warn" : "text-muted-foreground",
            )}
          >
            Atualizado {ago(data.updatedAt)}
          </p>
        )}
        <NotifyButton filters={filters} />
      </SiteHeader>

      <main>
        <h1 className="sr-only">Próximos eventos em Aveiro e arredores</h1>
        <div className="sticky top-0 z-20 bg-background">
          <div className="shell py-1.5">
            <Ribbon all={all} shown={shown} now={now} current={current} onJump={jump} />
          </div>
        </div>
        <div className="shell">
          <FilterBar
            filters={filters}
            options={options}
            count={countEvents(shown)}
            view={view}
            onChange={setFilters}
            onView={(v) => apply(withView(fromFilters(filters), v))}
          />
          {data?.updatedAt && (
            <p
              className={cn(
                "data text-sm md:hidden",
                stale ? "text-warn" : "text-muted-foreground",
              )}
            >
              Atualizado {ago(data.updatedAt)}
              {all.length > 0 &&
                `. No gráfico, o dia mais cheio tem ${plural(Math.max(...tally(all).values()), "evento", "eventos")}.`}
            </p>
          )}

          <div id="eventos" tabIndex={-1} className="outline-none">
            {isPending ? (
              <Loading />
            ) : error ? (
              <Notice title="Não foi possível carregar os eventos">
                <p>O servidor não respondeu. A página volta a funcionar quando ele responder.</p>
                <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
                  Tentar outra vez
                </Button>
              </Notice>
            ) : all.length === 0 ? (
              <Notice title="Ainda não há eventos">
                <p>A primeira leitura das fontes demora alguns minutos. Volte daqui a pouco.</p>
              </Notice>
            ) : shown.length === 0 ? (
              <Notice title="Nenhum evento com estes filtros">
                <p>Há {countEvents(all)} eventos no total. Retire um filtro para ver mais.</p>
                <Button variant="outline" className="mt-4" onClick={() => setFilters(NO_FILTERS)}>
                  Limpar filtros
                </Button>
              </Notice>
            ) : view === "tabela" ? (
              <EventsTable entries={shown} now={now} sort={sort} onSort={setSort} />
            ) : (
              <Timeline entries={shown} now={now} />
            )}
          </div>
        </div>
      </main>
      <SiteFooter version={data?.version} />
      <EventSheet
        event={data?.events.find((e) => e.id === search.evento)}
        open={Boolean(data && search.evento)}
        now={now}
        onClose={() =>
          void navigate({ search: ({ evento: _, ...s }) => s, replace: true, resetScroll: false })
        }
      />
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="my-10 max-w-[60ch] px-4">
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="mt-1 text-muted-foreground">{children}</div>
    </div>
  );
}

function Loading() {
  return (
    <div role="status" className="mt-6 grid gap-3 motion-safe:animate-pulse">
      <span className="sr-only">A carregar eventos</span>
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="grid grid-cols-[4rem_1fr] gap-4 px-4">
          <div className="h-12 rounded-sm bg-muted" />
          <div className="h-16 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}
