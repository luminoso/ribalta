import type { AdminStats } from "@shared/types";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  changeSummary,
  runScope,
  LoadError,
  PageTitle,
  RunButton,
  sourceState,
  StateLabel,
} from "@/components/admin-bits";
import { BarList } from "@/components/charts";
import { Button } from "@/components/ui/button";
import { runsQuery, sourcesQuery, stamp, when } from "@/lib/admin";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/")({ component: Overview });

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

function Visits({ days }: { days: AdminStats["days"] }) {
  const max = Math.max(1, ...days.map((d) => d.views));
  const views = days.reduce((n, d) => n + d.views, 0);
  const [first, today] = [days[0], days.at(-1)];
  if (!first || !today) return null;
  return (
    <section>
      <h2 className="text-lg font-bold">Page views, last 30 days</h2>
      <p className="text-muted-foreground">
        {views} in total. Today {today.views} from {today.visitors}{" "}
        {today.visitors === 1 ? "visitor" : "visitors"}.
      </p>
      <div className="mt-4 flex h-32 items-end gap-[2px] border-b" aria-hidden>
        {days.map((d) => (
          <div
            key={d.day}
            title={`${dayLabel(d.day)}: ${d.views} views, ${d.visitors} visitors`}
            className="group flex h-full flex-1 items-end hover:bg-muted"
          >
            <i
              className="w-full rounded-t-[3px] bg-primary"
              style={{ height: d.views ? `${Math.max(2, (d.views / max) * 100)}%` : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between data text-sm text-muted-foreground" aria-hidden>
        <span>{dayLabel(first.day)}</span>
        <span>highest {max === 1 && views === 0 ? 0 : max}</span>
        <span>today</span>
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer link">Show as a table</summary>
        <table className="mt-2 w-full max-w-sm text-left data tabular-nums [&_td]:border-t [&_td]:py-1">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Views</th>
              <th scope="col">Visitors</th>
            </tr>
          </thead>
          <tbody>
            {[...days].reverse().map((d) => (
              <tr key={d.day}>
                <td>{dayLabel(d.day)}</td>
                <td>{d.views}</td>
                <td>{d.visitors}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function Overview() {
  const stats = useQuery({
    queryKey: ["admin", "stats"],
    queryFn: () => api<AdminStats>("/admin/stats"),
    refetchInterval: 15_000,
  });
  const sources = useQuery(sourcesQuery);
  const runs = useQuery(runsQuery());
  const test = useMutation({
    mutationFn: () => api<{ sent: number; total: number }>("/admin/push/test", "POST", {}),
    onSuccess: ({ sent, total }) =>
      total === 0
        ? toast.info("Nobody has turned on notifications yet")
        : toast.success(`Delivered to ${sent} of ${total} subscribers`),
    onError: (e) => toast.error(e.message),
  });
  const s = stats.data;
  const problems = sources.data?.filter((x) => sourceState(x) === "failed") ?? [];

  return (
    <>
      <PageTitle
        actions={
          <RunButton running={s?.running ?? false}>
            {s?.running ? "Reading" : "Read all now"}
          </RunButton>
        }
      >
        Overview
      </PageTitle>
      <LoadError error={stats.error ?? sources.error ?? runs.error} />
      {s && (
        <dl className="grid gap-x-10 gap-y-2 border-y py-4 sm:grid-cols-2 lg:grid-cols-3 [&_dt]:text-muted-foreground [&>div]:flex [&>div]:justify-between [&>div]:gap-4">
          <div>
            <dt>Upcoming events</dt>
            <dd className="font-semibold">
              {s.upcoming} ({s.soldOut} sold out)
            </dd>
          </div>
          <div>
            <dt>Next reading</dt>
            <dd className="font-semibold">{s.nextRun ? stamp(s.nextRun) : "not scheduled"}</dd>
          </div>
          <div>
            <dt>Sources failing</dt>
            <dd className={cn("font-semibold", problems.length > 0 && "text-destructive")}>
              {problems.length}
            </dd>
          </div>
          <div>
            <dt>Notification subscribers</dt>
            <dd className="font-semibold">{s.subscribers}</dd>
          </div>
          <div>
            <dt>Byparr</dt>
            <dd className="truncate font-semibold">{s.byparr ?? "not set"}</dd>
          </div>
          <div className="items-center">
            <dt>Notifications</dt>
            <dd>
              <Button
                variant="outline"
                size="sm"
                disabled={test.isPending}
                onClick={() => test.mutate()}
              >
                Send a test
              </Button>
            </dd>
          </div>
        </dl>
      )}

      <div className="mt-10 grid gap-12 lg:grid-cols-2">
        {s && <Visits days={s.days} />}
        <section>
          <h2 className="mb-3 text-lg font-bold">Upcoming events by source</h2>
          {sources.data && (
            <BarList items={sources.data.map((x) => ({ label: x.name, value: x.upcoming }))} />
          )}
          <p className="mt-3 text-sm text-muted-foreground">
            An event listed by two sources counts once in each.
          </p>
        </section>
      </div>

      <section className="mt-12">
        <h2 className="mb-2 text-lg font-bold">Latest activity</h2>
        <ul>
          {runs.data?.slice(0, 5).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t py-2.5">
              <span className="w-32">
                <StateLabel state={r.status} />
              </span>
              <span className="w-32 data text-muted-foreground">{when(r.startedAt)}</span>
              <span>{runScope(r.sources)}</span>
              <span className="text-muted-foreground">
                {changeSummary(r.sources.map((x) => x.changes))}
              </span>
            </li>
          ))}
        </ul>
        {runs.data?.length === 0 && (
          <p className="text-muted-foreground">Nothing has been read yet.</p>
        )}
        <Link to="/admin/runs" className="mt-3 inline-block link">
          All activity
        </Link>
      </section>
    </>
  );
}
