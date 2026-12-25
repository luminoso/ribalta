import type { Run } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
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
import { runsQuery, seconds, stamp, usd } from "@/lib/admin";

export const Route = createFileRoute("/admin/runs")({ component: Activity });

const TRIGGERS: Record<Run["trigger"], string> = {
  schedule: "Scheduled",
  manual: "Started here",
  startup: "At start-up",
  cli: "Command line",
};

export function RunItem({ run, open }: { run: Run; open?: boolean }) {
  const ms = run.finishedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : null;
  const cost = run.aboutCost + run.sources.reduce((n, s) => n + s.cost, 0);
  const failed = run.sources.filter((s) => !s.ok).length;
  return (
    <details open={open} className="group border-t">
      <summary className="grid cursor-pointer list-none grid-cols-[1.25rem_1fr] items-center gap-x-3 gap-y-0.5 py-3 hover:bg-muted sm:grid-cols-[1.25rem_8.5rem_11rem_1fr_auto]">
        <ChevronRight
          aria-hidden
          className="size-4 text-muted-foreground transition-transform group-open:rotate-90"
        />
        <StateLabel state={run.status} />
        <span className="data max-sm:col-start-2">{stamp(run.startedAt)}</span>
        <span className="max-sm:col-start-2">
          {run.status === "running"
            ? `${run.sources.length} sources read so far`
            : runScope(run.sources)}
          {run.status !== "running" && (
            <span className="text-muted-foreground">
              {". "}
              {changeSummary(run.sources.map((s) => s.changes))}
            </span>
          )}
          {failed > 0 && <span className="text-destructive">, {failed} failed</span>}
        </span>
        <span className="data text-sm text-muted-foreground max-sm:col-start-2 sm:pr-2">
          {TRIGGERS[run.trigger]}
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

function Activity() {
  const { data, error } = useQuery(runsQuery());
  return (
    <>
      <PageTitle
        actions={<RunButton running={data?.[0]?.status === "running"}>Read all now</RunButton>}
      >
        Activity
      </PageTitle>
      <LoadError error={error} />
      {data?.length === 0 && (
        <p className="text-muted-foreground">
          Nothing has been read yet. Start a reading, or wait for the daily one.
        </p>
      )}
      <div className="border-b">
        {data?.map((run, i) => (
          <RunItem key={run.id} run={run} open={i === 0} />
        ))}
      </div>
      {data?.length === 30 && (
        <p className="mt-3 text-muted-foreground">Showing the latest 30 readings.</p>
      )}
    </>
  );
}
