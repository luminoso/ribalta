import type { PublicStatus } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CircleCheck, CirclePause, CircleX, Clock } from "lucide-react";
import { useEffect } from "react";
import { BarList, HistoryStrip } from "@/components/charts";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { api } from "@/lib/api";
import { useI18n, usePageTitle } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/status")({ component: StatusPage });

function State({ source: s }: { source: PublicStatus["sources"][number] }) {
  const { t } = useI18n();
  const [Icon, label, color] = s.paused
    ? [CirclePause, t.paused, "text-muted-foreground"]
    : s.ok === null
      ? [Clock, t.waiting, "text-muted-foreground"]
      : s.ok
        ? [CircleCheck, t.working, "text-ok"]
        : [CircleX, t.lastFailed, "text-destructive"];
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium", color)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      {label}
    </span>
  );
}

function Readings({ source: s }: { source: PublicStatus["sources"][number] }) {
  const { t, f } = useI18n();
  return (
    <HistoryStrip
      history={s.history.map((h) => ({ ...h, title: f.dateTime(h.at) }))}
      labels={{ ok: t.events, failed: t.failures, summary: t.readings }}
    />
  );
}

function StatusPage() {
  const { t, f, category } = useI18n();
  const { data, error } = useQuery({
    queryKey: ["status"],
    queryFn: () => api<PublicStatus>("/status"),
    refetchInterval: 60_000,
  });
  usePageTitle(t.sourceStatus);
  useEffect(() => {
    void api("/visit", "POST").catch(() => {});
  }, []);

  const failing = data?.sources.filter((s) => !s.paused && s.ok === false).length ?? 0;
  const lastRead = data?.sources
    .map((s) => s.lastSuccess ?? "")
    .sort()
    .at(-1);

  return (
    <>
      <SiteHeader />
      <main className="shell pt-6">
        <h1 className="text-3xl font-bold">{t.sourceStatus}</h1>
        {error && <p className="mt-2 text-destructive">{t.statusFailed}</p>}
        {data && (
          <>
            <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">
              {failing === 0 ? t.allFine : t.failing(failing)}{" "}
              {lastRead && t.lastRead(f.ago(lastRead))}{" "}
              {data.running ? t.readingNow : data.nextRun && t.nextRead(f.dateTime(data.nextRun))}
            </p>

            <div className="mt-8">
              <table className="w-full text-left [&_td]:border-t [&_td]:py-3 [&_td]:pr-4 md:[&_td]:pr-6 [&_td]:align-top [&_th]:pr-6 [&_th]:pb-2 [&_th]:font-semibold">
                <thead>
                  <tr>
                    <th scope="col">{t.source}</th>
                    <th scope="col" className="max-md:hidden">
                      {t.state}
                    </th>
                    <th scope="col">{t.lastReading}</th>
                    <th scope="col" className="max-md:hidden">
                      {t.lastChange}
                    </th>
                    <th scope="col" className="text-right">
                      {t.eventsLabel}
                    </th>
                    <th scope="col" className="max-md:hidden">
                      {t.recentReadings}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <a href={s.url} target="_blank" rel="noreferrer" className="link">
                          {s.name}
                        </a>
                        <div className="mt-1 grid gap-2 md:hidden">
                          <State source={s} />
                          {s.lastChange && (
                            <span className="data text-muted-foreground">
                              {t.changed(f.ago(s.lastChange))}
                            </span>
                          )}
                          <div>
                            <span className="data text-sm text-muted-foreground">
                              {t.recentReadings}
                            </span>
                            <Readings source={s} />
                          </div>
                        </div>
                      </td>
                      <td className="max-md:hidden">
                        <State source={s} />
                      </td>
                      <td className="data text-[15px]">
                        {s.lastChecked ? f.ago(s.lastChecked) : t.never}
                      </td>
                      <td className="data text-[15px] max-md:hidden">
                        {s.lastChange ? f.ago(s.lastChange) : t.none}
                      </td>
                      <td className="data text-right text-[15px]">{s.upcoming}</td>
                      <td className="max-md:hidden">
                        <Readings source={s} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-12 grid gap-12 md:grid-cols-2">
              <section>
                <h2 className="mb-3 text-xl font-bold">{t.byMonth}</h2>
                <BarList
                  items={data.byMonth.map((m) => ({
                    label: f.monthLong(`${m.month}-01`),
                    value: m.count,
                  }))}
                />
              </section>
              <section>
                <h2 className="mb-3 text-xl font-bold">{t.byCategory}</h2>
                <BarList
                  items={data.byCategory.map((c) => ({ label: category(c.name), value: c.count }))}
                />
              </section>
            </div>

            <section className="mt-12">
              <h2 className="text-xl font-bold">{t.recentChanges}</h2>
              <p className="mt-1">
                <Link to="/added" className="link">
                  {t.recentlyAdded}
                </Link>
              </p>
              {data.changes.length === 0 ? (
                <p className="mt-2 max-w-[60ch] text-muted-foreground">{t.noChanges}</p>
              ) : (
                <ol className="mt-3">
                  {data.changes.map((c, i) => (
                    <li
                      key={i}
                      className="grid gap-x-6 border-t py-2 sm:grid-cols-[9rem_8rem_1fr_auto]"
                    >
                      <span className="data text-[15px] text-muted-foreground">
                        {f.dateTime(c.at)}
                      </span>
                      <span className={cn("font-medium", c.kind === "new" && "text-new")}>
                        {t.kinds[c.kind]}
                      </span>
                      <span>{c.title}</span>
                      <span className="text-muted-foreground">{c.source}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        )}
      </main>
      <SiteFooter version={data?.version} />
    </>
  );
}
