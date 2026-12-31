import type { EventItem, EventsResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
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
  newness,
  NO_FILTERS,
  parseSearch,
  toFilters,
  today,
  type Filters,
  type Search,
} from "@/lib/events";
import { useI18n, usePageTitle } from "@/lib/i18n";
import { readPrefs, savePrefs } from "@/lib/prefs";
import { cn, smooth } from "@/lib/utils";
import { useVisit } from "@/lib/visit";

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
    hasNew: events.some((e) => newness(e, e.sessions, now)),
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
  const { t, f } = useI18n();
  usePageTitle();
  useVisit();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { history } = useRouter();
  const now = today();
  const { data, dataUpdatedAt, error, refetch, isPending } = useQuery({
    queryKey: ["events"],
    queryFn: () => api<EventsResponse>("/events"),
  });
  const [sort, setSort] = useState<Sort>({ key: "day", down: false });
  const view: View = search.view === "table" ? "table" : "timeline";
  const filters = useMemo(() => toFilters(search), [search]);

  // A bare address restores the reader's last filters; a link with its own filters wins.
  const restore = useEffectEvent(() => {
    const saved = readPrefs().search;
    const { event, ...own } = search;
    if (saved && Object.keys(own).length === 0) {
      void navigate({
        search: { ...parseSearch({ ...saved }), ...(event ? { event } : {}) },
        replace: true,
      });
    }
  });
  // Only on arrival.
  useEffect(() => restore(), []);

  const apply = (next: Search) => {
    const { event: _, ...kept } = next;
    savePrefs({ search: kept });
    void navigate({ search: next, replace: true, resetScroll: false });
  };
  const withView = (s: Search, v: View): Search => (v === "table" ? { ...s, view: "table" } : s);
  const setFilters = (next: Filters) => apply(withView(fromFilters(next), view));

  const all = useMemo(() => entriesOf(data?.events ?? [], now), [data, now]);
  const shown = useMemo(() => filterEntries(all, filters, now), [all, filters, now]);
  const options = useMemo(() => optionsOf(data?.events ?? [], now), [data, now]);
  const current = useCurrentDay(useMemo(() => [shown, view, sort], [shown, view, sort]));

  const jump = useCallback(
    (day: string) => {
      setSort({ key: "day", down: false });
      requestAnimationFrame(() => {
        const rows = [...document.querySelectorAll<HTMLElement>("[data-day]")];
        const target = rows.find((r) => (r.dataset.day ?? "") >= day) ?? rows.at(-1);
        target?.scrollIntoView({ block: "start", behavior: smooth() });
      });
    },
    [setSort],
  );

  const stale = data?.updatedAt
    ? dataUpdatedAt - Date.parse(data.updatedAt) > STALE_HOURS * 3_600_000
    : false;

  return (
    <div className="[--day-scroll:132px] [--sticky-top:84px] sm:[--day-scroll:152px] sm:[--sticky-top:104px]">
      <a
        href="#events"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3"
      >
        {t.skip}
      </a>
      <SiteHeader>
        {data?.updatedAt && (
          <p
            className={cn(
              "data text-[15px] max-md:hidden",
              stale ? "text-warn" : "text-muted-foreground",
            )}
          >
            {t.updated(f.ago(data.updatedAt))}
          </p>
        )}
        <NotifyButton filters={filters} />
      </SiteHeader>

      <main>
        <h1 className="sr-only">{t.heading}</h1>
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
              {t.updated(f.ago(data.updatedAt))}
              {all.length > 0 && `. ${t.busiest(Math.max(...tally(all).values()))}.`}
            </p>
          )}

          <div id="events" tabIndex={-1} className="outline-none">
            {isPending ? (
              <Loading />
            ) : error ? (
              <Notice title={t.loadFailed}>
                <p>{t.loadFailedHelp}</p>
                <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
                  {t.retry}
                </Button>
              </Notice>
            ) : all.length === 0 ? (
              <Notice title={t.empty}>
                <p>{t.emptyHelp}</p>
              </Notice>
            ) : shown.length === 0 ? (
              <Notice title={t.noMatch}>
                <p>{t.noMatchHelp(countEvents(all))}</p>
                <Button variant="outline" className="mt-4" onClick={() => setFilters(NO_FILTERS)}>
                  {t.clearFilters}
                </Button>
              </Notice>
            ) : view === "table" ? (
              <EventsTable entries={shown} now={now} sort={sort} onSort={setSort} />
            ) : (
              <Timeline entries={shown} now={now} />
            )}
          </div>
        </div>
      </main>
      <SiteFooter version={data?.version} />
      <EventSheet
        event={data?.events.find((e) => e.id === search.event)}
        open={Boolean(data && search.event)}
        now={now}
        onClose={() => {
          // Opened from the list, so the list is one step back. From a link there is nothing behind.
          if (history.location.state.opened) history.back();
          else
            void navigate({ search: ({ event: _, ...s }) => s, replace: true, resetScroll: false });
        }}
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
  const { t } = useI18n();
  return (
    <div role="status" className="mt-6 grid gap-3 motion-safe:animate-pulse">
      <span className="sr-only">{t.loading}</span>
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} className="grid grid-cols-[4rem_1fr] gap-4 px-4">
          <div className="h-12 rounded-sm bg-muted" />
          <div className="h-16 rounded-sm bg-muted" />
        </div>
      ))}
    </div>
  );
}
