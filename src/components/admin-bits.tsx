import type { ChangeKind, ChangeLog, RunSource, SourceRow } from "@shared/types";
import { CHANGE_KINDS } from "@shared/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CircleAlert,
  CircleCheck,
  CirclePause,
  CircleX,
  Clock,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export type StateName = "ok" | "partial" | "failed" | "running" | "paused" | "waiting";

const STATES = {
  ok: [CircleCheck, "OK", "text-ok"],
  partial: [CircleAlert, "Partly failed", "text-warn"],
  failed: [CircleX, "Failed", "text-destructive"],
  running: [LoaderCircle, "Running", "text-primary"],
  paused: [CirclePause, "Paused", "text-muted-foreground"],
  waiting: [Clock, "Not read yet", "text-muted-foreground"],
} as const;

export function StateLabel({ state }: { state: StateName }) {
  const [Icon, label, color] = STATES[state];
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium whitespace-nowrap", color)}>
      <Icon
        aria-hidden
        className={cn("size-4", state === "running" && "motion-safe:animate-spin")}
      />
      {label}
    </span>
  );
}

export const sourceState = (s: SourceRow): StateName =>
  !s.enabled ? "paused" : !s.lastRun ? "waiting" : s.lastRun.ok ? "ok" : "failed";

const CHANGE_WORDS: Record<ChangeKind, string> = {
  new: "new",
  returned: "listed again",
  soldOut: "sold out",
  onSale: "on sale again",
  moved: "changed date",
  gone: "withdrawn",
};

export function changeSummary(logs: ChangeLog[]): string {
  const parts = CHANGE_KINDS.map(
    (k) => [logs.reduce((n, l) => n + l[k].length, 0), CHANGE_WORDS[k]] as const,
  )
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`);
  return parts.join(", ") || "No changes";
}

/** Which sources a run read, and how many events they listed. */
export function runScope(sources: RunSource[]): string {
  const listed = sources.reduce((n, s) => n + s.listed, 0);
  const [only] = sources;
  const what = sources.length === 1 && only ? only.sourceName : `${sources.length} sources`;
  return `${what}, ${listed} listed`;
}

export function ChangeList({ changes }: { changes: ChangeLog }) {
  const kinds = CHANGE_KINDS.filter((k) => changes[k].length > 0);
  if (!kinds.length) return null;
  return (
    <dl className="grid grid-cols-[7rem_1fr] gap-x-4 gap-y-1">
      {kinds.map((k) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground first-letter:uppercase">{CHANGE_WORDS[k]}</dt>
          <dd>{changes[k].join("; ")}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The address at the end, if there is one, becomes a link. */
function Warning({ text }: { text: string }) {
  const [, words, url] = /^(.*) (https?:\/\/\S+)$/s.exec(text) ?? [];
  if (!url) return text;
  return (
    <>
      {words}{" "}
      <a href={url} target="_blank" rel="noreferrer" className="link">
        Open its page
      </a>
    </>
  );
}

export function Problems({ run }: { run: RunSource }) {
  return (
    <>
      {run.error && <p className="text-destructive">{run.error}</p>}
      {run.warnings.length > 0 && (
        <ul className="list-disc pl-5 text-warn">
          {run.warnings.map((w, i) => (
            <li key={i}>
              <Warning text={w} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function RunButton({
  sourceId,
  running,
  children,
  ...props
}: {
  sourceId?: string;
  running?: boolean;
  children: ReactNode;
  variant?: "default" | "outline" | "ghost";
}) {
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: () => api("/admin/runs", "POST", sourceId ? { sourceId } : {}),
    onSuccess: () => {
      toast.success("Reading started");
      void client.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Button {...props} disabled={running || run.isPending} onClick={() => run.mutate()}>
      <RefreshCw className={cn(running && "motion-safe:animate-spin")} />
      {children}
    </Button>
  );
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <h1 className="mr-auto text-2xl font-bold">{children}</h1>
      {actions}
    </div>
  );
}

export const LoadError = ({ error }: { error: Error | null }) =>
  error && (
    <p role="alert" className="mb-4 text-destructive">
      {error.message}
    </p>
  );
