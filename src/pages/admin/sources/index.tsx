import type { SourceRow } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { LoadError, PageTitle, RunButton, sourceState, StateLabel } from "@/components/admin-bits";
import { HistoryStrip } from "@/components/charts";
import { buttonVariants } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { runsQuery, sourcesQuery, when } from "@/lib/admin";
import { api } from "@/lib/api";

export const Route = createFileRoute("/admin/sources/")({ component: Sources });

function Sources() {
  const client = useQueryClient();
  const { data, error } = useQuery(sourcesQuery);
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
          <Link to="/admin/sources/$id" params={{ id: "new" }} className={buttonVariants()}>
            <Plus />
            Add source
          </Link>
        }
      >
        Sources
      </PageTitle>
      <LoadError error={error} />
      <div className="overflow-x-auto">
        <table className="w-full text-left [&_td]:border-t [&_td]:py-3 [&_td]:pr-3 md:[&_td]:pr-5 [&_th]:pr-5 [&_th]:pb-2 [&_th]:font-semibold">
          <thead>
            <tr>
              <th scope="col">On</th>
              <th scope="col">Source</th>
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
                    {new URL(s.url).host}, {s.parser === "ai" ? "AI parser" : "rules"}
                    {s.fetchMode !== "auto" && `, ${s.fetchMode}`}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 md:hidden">
                    <StateLabel state={sourceState(s)} />
                    {s.lastRun && (
                      <span className="data text-muted-foreground">
                        {when(s.lastRun.startedAt)}
                      </span>
                    )}
                  </span>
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
                <td className="data text-right tabular-nums">{s.upcoming}</td>
                <td className="data text-right text-muted-foreground tabular-nums max-md:hidden">
                  {s.tracked}
                </td>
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
