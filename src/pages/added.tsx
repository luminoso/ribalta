import { nextSession, type EventsResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { FameLine, NewLabel, Poster, SoldOutLabel } from "@/components/event-bits";
import { EventSheet } from "@/components/event-sheet";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { api } from "@/lib/api";
import { groupBy, newness, today } from "@/lib/events";
import { useI18n, usePageTitle } from "@/lib/i18n";
import { useVisit } from "@/lib/visit";

export const Route = createFileRoute("/added")({ component: AddedPage });

function AddedPage() {
  const { t, f, category } = useI18n();
  const { data, error, isPending } = useQuery({
    queryKey: ["events"],
    queryFn: () => api<EventsResponse>("/events"),
  });
  const [picked, setPicked] = useState<number>();
  const [open, setOpen] = useState(false);
  const now = today();
  usePageTitle(t.recentlyAdded);
  useVisit();
  const days = groupBy(data?.events ?? [], (e) => e.firstSeen).sort(([a], [b]) =>
    b.localeCompare(a),
  );

  return (
    <>
      <SiteHeader />
      <main className="shell pt-6">
        <h1 className="text-3xl font-bold">{t.recentlyAdded}</h1>
        <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">{t.addedIntro}</p>
        {error && <p className="mt-4 text-destructive">{t.loadFailed}</p>}
        {isPending && (
          <p role="status" className="mt-8">
            {t.loading}
          </p>
        )}
        {data?.events.length === 0 && (
          <p className="mt-8">
            {t.empty}. {t.emptyHelp}
          </p>
        )}
        {days.map(([day, events]) => (
          <section key={day} className="mt-8">
            <h2 className="flex flex-wrap items-baseline gap-x-3 border-b pb-1.5 text-lg font-bold">
              <span className="first-letter:uppercase">{f.fullDate(day)}</span>
              <span className="data text-base font-normal text-muted-foreground">
                {t.addedCount(events.length)}
              </span>
            </h2>
            <ul>
              {events.map((e) => {
                const next = nextSession(e.sessions, now);
                return (
                  <li
                    key={e.id}
                    className="group relative grid grid-cols-[1fr_auto] items-start gap-x-5 rounded-md px-2 py-2.5 hover:bg-foreground/[0.045] md:grid-cols-[13rem_minmax(0,1fr)_7rem_3rem] md:items-center"
                  >
                    <span className="data text-[15px] max-md:col-start-1">
                      {next && f.sessionText(next)}
                      {e.sessions.length > 1 && ` +${e.sessions.length - 1}`}
                    </span>
                    <div className="min-w-0 max-md:col-start-1">
                      <h3 className="flex flex-wrap items-center gap-x-2 text-[17px] leading-snug font-semibold">
                        <button
                          type="button"
                          className="cursor-pointer text-left after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-primary"
                          onClick={() => {
                            setPicked(e.id);
                            setOpen(true);
                          }}
                        >
                          {e.title} <NewLabel is={newness(e, e.sessions, now)} />
                        </button>
                        {e.status === "sold_out" && <SoldOutLabel />}
                      </h3>
                      <p className="text-muted-foreground">
                        {e.venue}
                        {e.city && !e.venue.includes(e.city) && `, ${e.city}`}
                      </p>
                      <FameLine event={e} />
                    </div>
                    <span className="data text-[15px] text-muted-foreground max-md:col-start-1">
                      {category(e.category)}
                    </span>
                    <Poster
                      event={e}
                      className="h-16 w-12 rounded-sm saturate-[0.4] transition-[filter] duration-200 group-hover:saturate-100 max-md:col-start-2 max-md:row-span-3 max-md:row-start-1"
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>
      <SiteFooter version={data?.version} />
      <EventSheet
        event={data?.events.find((e) => e.id === picked)}
        open={open}
        now={now}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
