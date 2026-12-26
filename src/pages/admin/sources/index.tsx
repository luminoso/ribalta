import type { AiSettings, SourceRow } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Braces, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { LoadError, PageTitle, RunButton, sourceState, StateLabel } from "@/components/admin-bits";
import { HistoryStrip } from "@/components/charts";
import { buttonVariants } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { runsQuery, sourcesQuery, when } from "@/lib/admin";
import { api } from "@/lib/api";

export const Route = createFileRoute("/admin/sources/")({ component: Sources });

/** Rules cost nothing and need no model. AI needs one, and says so when there is none. */
function ReadWith({ source, aiReady }: { source: SourceRow; aiReady: boolean }) {
  if (source.parser === "rules") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <Braces aria-hidden className="size-4 text-muted-foreground" />
        Rules
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-medium whitespace-nowrap">
      <Sparkles aria-hidden className="size-4 text-primary" />
      AI
      {!aiReady && (
        <Link to="/admin/ai" className="link text-destructive">
          no model set
        </Link>
      )}
    </span>
  );
}

function Sources() {
  const client = useQueryClient();
  const { data, error } = useQuery(sourcesQuery);
  const ai = useQuery({
    queryKey: ["admin", "ai"],
    queryFn: () => api<AiSettings>("/admin/ai"),
  });
  // Not known yet is no reason to warn.
  const aiReady = ai.data?.ready ?? true;
  const running = useQuery(runsQuery()).data?.[0]?.status === "running";
  const toggle = useMutation({
    mutationFn: ({ source: s, enabled }: { source: SourceRow; enabled: boolean }) =>
      api(`/admin/sources/${s.id}`, "PUT", {
        name: s.name,
        url: s.url,
        enabled,
        fetchMode: s.fetchMode,
        parser: s.parser,
        recipe: s.recipe,
        aiHint: s.aiHint,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: ["admin", "sources"] }),
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <PageTitle
        actions={
          <>
            <RunButton running={running} variant="outline">
              Read all now
            </RunButton>
            <Link to="/admin/sources/$id" params={{ id: "new" }} className={buttonVariants()}>
              <Plus />
              Add source
            </Link>
          </>
        }
      >
        Sources
      </PageTitle>
      <LoadError error={error} />
      {data && !data.some((s) => s.enabled) && (
        <p className="mb-6 max-w-[70ch] rounded-md bg-muted px-4 py-3">
          Nothing is read yet. Switch on the venues you want, or add your own, then press "Read all
          now". After that they are read every day.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left [&_td]:border-t [&_td]:py-3 [&_td]:pr-3 md:[&_td]:pr-5 [&_th]:pr-5 [&_th]:pb-2 [&_th]:font-semibold">
          <thead>
            <tr>
              <th scope="col">On</th>
              <th scope="col">Source</th>
              <th scope="col" className="max-md:hidden">
                Read with
              </th>
              <th scope="col" className="max-md:hidden">
                Last reading
              </th>
              <th scope="col" className="max-md:hidden">
                Checked
              </th>
              <th scope="col" className="max-md:hidden">
                Changed
              </th>
              <th scope="col" className="text-right">
                Upcoming
              </th>
              <th scope="col" className="text-right max-md:hidden">
                Ever seen
              </th>
              <th scope="col" className="max-md:hidden">
                Listed per reading
              </th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data?.map((s) => (
              <tr key={s.id} className="hover:bg-muted">
                <td>
                  <Switch
                    checked={s.enabled}
                    aria-label={`Read ${s.name} every day`}
                    onCheckedChange={(enabled) => toggle.mutate({ source: s, enabled })}
                  />
                </td>
                <td>
                  <Link
                    to="/admin/sources/$id"
                    params={{ id: s.id }}
                    className="font-semibold hover:underline"
                  >
                    {s.name}
                  </Link>
                  <span className="block text-sm text-muted-foreground">
                    {new URL(s.url).host}
                    {s.fetchMode !== "auto" && `, ${s.fetchMode}`}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 md:hidden">
                    <ReadWith source={s} aiReady={aiReady} />
                    <StateLabel state={sourceState(s)} />
                    {s.lastRun && (
                      <span className="data text-muted-foreground">
                        {when(s.lastRun.startedAt)}
                      </span>
                    )}
                  </span>
                </td>
                <td className="max-md:hidden">
                  <ReadWith source={s} aiReady={aiReady} />
                </td>
                <td className="max-md:hidden">
                  <StateLabel state={sourceState(s)} />
                </td>
                <td className="data whitespace-nowrap max-md:hidden">
                  {s.lastRun ? when(s.lastRun.startedAt) : ""}
                </td>
                <td className="data whitespace-nowrap max-md:hidden">
                  {s.lastChange ? when(s.lastChange) : ""}
                </td>
                <td className="data text-right">
                  <Link
                    to="/admin/sources/$id"
                    params={{ id: s.id }}
                    hash="events"
                    aria-label={`${s.upcoming} upcoming events from ${s.name}`}
                    className="link"
                  >
                    {s.upcoming}
                  </Link>
                </td>
                <td className="data text-right text-muted-foreground max-md:hidden">{s.tracked}</td>
                <td className="max-md:hidden">
                  <HistoryStrip
                    history={s.history}
                    labels={{ ok: (n) => `${n} listed`, failed: "failed", summary: "Readings" }}
                  />
                </td>
                <td className="text-right">
                  <RunButton sourceId={s.id} running={running} variant="ghost">
                    Read
                  </RunButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
