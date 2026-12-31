import type { AdminSession } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { LoadError, PageTitle } from "@/components/admin-bits";
import { Button } from "@/components/ui/button";
import { stamp } from "@/lib/admin";
import { api, ApiError } from "@/lib/api";

export const Route = createFileRoute("/admin/sessions")({ component: Sessions });

function Sessions() {
  const client = useQueryClient();
  const { data, error } = useQuery({
    queryKey: ["admin", "sessions"],
    queryFn: () => api<AdminSession[]>("/admin/sessions"),
    staleTime: 0,
  });
  const end = useMutation({
    mutationFn: (s: AdminSession) => api(`/admin/sessions/${s.id}`, "DELETE"),
    onSuccess: (_, s) => toast.success(`Signed out ${s.device}`),
    onError: (e) => toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ["admin", "sessions"] }),
  });
  const endAll = useMutation({
    mutationFn: () => api("/admin/sessions", "DELETE"),
    // This browser is signed out too, and nothing it has loaded should stay.
    onSuccess: () => location.reload(),
    onError: (e) => {
      // This one had ended already, and the sign-in page says so.
      if (!(e instanceof ApiError && e.status === 401)) {
        toast.error(`Nobody was signed out. ${e.message}`);
      }
    },
  });
  const current = data?.find((s) => s.current);
  const provider = data?.find((s) => s.provider)?.provider;
  return (
    <>
      <PageTitle
        actions={
          <Button variant="outline" disabled={endAll.isPending} onClick={() => endAll.mutate()}>
            Sign out everywhere
          </Button>
        }
      >
        Sessions
      </PageTitle>
      <LoadError error={error} />
      {current && (
        <p className="max-w-[60ch]">
          You are signed in as <strong className="[overflow-wrap:anywhere]">{current.who}</strong>,
          with {current.provider ?? "the password"}.
        </p>
      )}
      <p className="mt-1 max-w-[60ch] text-muted-foreground">
        These browsers are signed in to the admin area. "Sign out everywhere" ends all of them, this
        one too.
        {provider &&
          ` Whoever is still signed in to ${provider} can come back without a password, so sign out there as well.`}
      </p>
      <ul className="mt-6 border-b empty:hidden">
        {data?.map((s) => (
          <li key={s.id} className="flex items-center gap-4 border-t py-3">
            <div className="mr-auto min-w-0">
              <p className="font-medium">
                {s.device}
                {s.current && <span className="font-normal text-ok"> (this browser)</span>}
              </p>
              <p className="data [overflow-wrap:anywhere] text-muted-foreground">
                {s.who} with {s.provider ?? "the password"}, from {s.ip}. Since {stamp(s.at)}, until{" "}
                {stamp(s.until)}
              </p>
            </div>
            {!s.current && (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Sign out ${s.device}, since ${stamp(s.at)}`}
                disabled={end.isPending}
                onClick={() => end.mutate(s)}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
