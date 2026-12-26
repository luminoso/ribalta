import {
  ACTIVITY_TYPES,
  type ActivityPage,
  type ActivityType,
  type AdminAction,
  type Run,
} from "@shared/types";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import {
  ChangeList,
  changeSummary,
  runScope,
  LoadError,
  PageTitle,
  Problems,
  RunButton,
  StateLabel,
} from "@/components/admin-bits";
import { Button } from "@/components/ui/button";
import { runsQuery, seconds, stamp, usd } from "@/lib/admin";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/runs")({
  component: Activity,
  validateSearch: (raw): { type?: ActivityType | undefined } => {
    const type = ACTIVITY_TYPES.find((t) => t === raw.type);
    return type ? { type } : {};
  },
});

/** Readings and everything else line up in the same columns. */
const ROW =
  "grid grid-cols-[1.25rem_1fr] items-center gap-x-4 gap-y-0.5 py-3 sm:grid-cols-[1.25rem_9.5rem_5rem_5.5rem_1fr_auto]";

const TRIGGERS: Record<Run["trigger"], string> = {
  schedule: "Scheduled",
  manual: "Started here",
  startup: "At start-up",
  cli: "Command line",
};

export function RunItem({ run, open, type }: { run: Run; open?: boolean; type?: string }) {
  const ms = run.finishedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : null;
  const cost = run.aboutCost + run.sources.reduce((n, s) => n + s.cost, 0);
  const failed = run.sources.filter((s) => !s.ok).length;
  return (
    <details open={open} className="group border-t">
      <summary
        className={cn(
          "cursor-pointer list-none hover:bg-muted",
          type
            ? ROW
            : "grid grid-cols-[1.25rem_1fr] items-center gap-x-4 gap-y-0.5 py-3 sm:grid-cols-[1.25rem_9.5rem_5.5rem_1fr_auto]",
        )}
      >
        <ChevronRight
          aria-hidden
          className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
        />
        <time dateTime={run.startedAt} className="data">
          {stamp(run.startedAt)}
        </time>
        {type && <span className="text-muted-foreground max-sm:col-start-2">{type}</span>}
        <span className="max-sm:col-start-2">
          <StateLabel state={run.status} />
        </span>
        <span className="max-sm:col-start-2">
          {run.status === "running"
            ? `${run.sources.length} ${run.sources.length === 1 ? "source" : "sources"} read so far`
            : runScope(run.sources)}
          {run.status !== "running" && (
            <span className="text-muted-foreground">
              {". "}
              {changeSummary(run.sources.map((s) => s.changes))}
            </span>
          )}
          {failed > 0 && <span className="text-destructive">, {failed} failed</span>}
        </span>
        <span className="data text-sm text-muted-foreground max-sm:col-start-2 sm:pr-2 sm:text-right">
          {run.startedBy ?? TRIGGERS[run.trigger]}
          {ms !== null && `, ${seconds(ms)}`}
        </span>
      </summary>
      <div className="grid gap-4 pt-1 pb-5 pl-8">
        {run.notified > 0 && (
          <p className="text-muted-foreground">
            {run.notified} {run.notified === 1 ? "subscriber was" : "subscribers were"} notified.
          </p>
        )}
        {run.sources.map((s) => (
          <article key={s.sourceId}>
            <h3 className="flex flex-wrap items-center gap-x-4">
              <Link
                to="/admin/sources/$id"
                params={{ id: s.sourceId }}
                className="font-semibold hover:underline"
              >
                {s.sourceName}
              </Link>
              {!s.ok && <StateLabel state="failed" />}
              <span className="data text-muted-foreground">
                {s.listed} listed
                {s.excluded > 0 && `, ${s.excluded} excluded`}, {seconds(s.ms)}
                {s.via === "byparr" && ", through Byparr"}
                {s.cost > 0 && `, ${usd(s.cost)}`}
              </span>
            </h3>
            <Problems run={s} />
            <ChangeList changes={s.changes} />
          </article>
        ))}
        {cost > 0 && <p className="text-muted-foreground">AI cost of this reading: {usd(cost)}</p>}
      </div>
    </details>
  );
}

const TYPE_NAMES: Record<ActivityType, string> = {
  reading: "Reading",
  source: "Source",
  "sign-in": "Sign-in",
  ai: "AI",
  backup: "Backup",
  database: "Database",
  settings: "Settings",
};

function Activity() {
  const { type } = Route.useSearch();
  const { data, error, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ["admin", "activity", type ?? "all"],
    queryFn: ({ pageParam }) =>
      api<ActivityPage>(
        `/admin/activity?${new URLSearchParams({ ...(type ? { type } : {}), ...(pageParam ? { before: pageParam } : {}) })}`,
      ),
    initialPageParam: "",
    getNextPageParam: (last) => last.next,
    // Quick while something is happening, slow otherwise.
    refetchInterval: (q) => (isReading(q.state.data?.pages[0]) ? 2_000 : 15_000),
  });
  const items = data?.pages.flatMap((p) => p.items) ?? [];
  const running = useQuery(runsQuery()).data?.[0]?.status === "running";
  return (
    <>
      <PageTitle actions={<RunButton running={running}>Read all now</RunButton>}>
        Activity
      </PageTitle>
      <nav aria-label="Type of activity" className="mb-4 flex flex-wrap gap-1.5">
        {([undefined, ...ACTIVITY_TYPES] as const).map((t) => (
          <Link
            key={t ?? "all"}
            to="/admin/runs"
            search={{ type: t }}
            activeOptions={{ exact: true, includeSearch: true }}
            className="rounded-md border px-3 py-1 hover:bg-muted data-[status=active]:border-foreground data-[status=active]:bg-foreground data-[status=active]:font-semibold data-[status=active]:text-background"
          >
            {t ? TYPE_NAMES[t] : "All"}
          </Link>
        ))}
      </nav>
      <LoadError error={error} />
      {data && items.length === 0 && (
        <p className="text-muted-foreground">
          {type ? "Nothing of this type yet." : "Nothing has happened yet."}
        </p>
      )}
      <div className="border-b">
        {items.map((item) =>
          item.type === "reading" ? (
            <RunItem key={`r${item.run.id}`} run={item.run} type={TYPE_NAMES.reading} />
          ) : (
            <ActionItem key={item.id} action={item} />
          ),
        )}
      </div>
      {hasNextPage && (
        <Button
          variant="outline"
          className="mt-4"
          disabled={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          Show older
        </Button>
      )}
    </>
  );
}

const isReading = (page: ActivityPage | undefined) =>
  page?.items.some((i) => i.type === "reading" && i.run.status === "running") ?? false;

function ActionItem({ action: a }: { action: AdminAction }) {
  return (
    <div className={cn("border-t", ROW)}>
      <span />
      <time dateTime={a.at} className="data">
        {stamp(a.at)}
      </time>
      <span className="text-muted-foreground max-sm:col-start-2">{TYPE_NAMES[a.type]}</span>
      <span className="max-sm:col-start-2">
        <StateLabel state={a.failed ? "failed" : "ok"} />
      </span>
      <span className="[overflow-wrap:anywhere] max-sm:col-start-2">{a.what}</span>
      <span className="data text-sm text-muted-foreground max-sm:col-start-2 sm:pr-2 sm:text-right">
        {a.who ?? "Not signed in"}
        {a.ip !== "local" && `, ${a.ip}`}
      </span>
    </div>
  );
}
