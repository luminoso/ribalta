import type {
  AiSettings,
  FetchMode,
  GeneratedRules,
  Parser,
  PreviewResult,
  RulesJob,
  SourceEvent,
  SourceRow,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { LoadError, PageTitle, RunButton } from "@/components/admin-bits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { runsQuery, sourcesQuery, usd, when } from "@/lib/admin";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { RunItem } from "../runs";

export const Route = createFileRoute("/admin/sources/$id")({ component: SourcePage });

const EMPTY_RECIPE = `{
  "exclude": []
}`;

const select =
  "h-9 w-full min-w-0 rounded-md border border-input bg-card px-2 focus-visible:outline-2 focus-visible:outline-primary";

function SourcePage() {
  const { id } = Route.useParams();
  const { data, error } = useQuery({
    queryKey: ["admin", "source", id],
    queryFn: () => api<SourceRow>(`/admin/sources/${id}`),
    enabled: id !== "new",
    // Never replace what is being edited.
    refetchOnWindowFocus: false,
  });
  if (id === "new") return <Editor key="new" source={null} />;
  // One failed question later on must not take away what is being edited.
  return data ? <Editor key={data.id} source={data} /> : <LoadError error={error} />;
}

function Labelled({
  label,
  help,
  children,
}: {
  label: string;
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="grid content-start gap-1">
      <span className="font-medium">{label}</span>
      {children}
      {help && <span className="text-sm text-muted-foreground">{help}</span>}
    </label>
  );
}

function Editor({ source }: { source: SourceRow | null }) {
  const client = useQueryClient();
  const navigate = Route.useNavigate();
  const [name, setName] = useState(source?.name ?? "");
  const [url, setUrl] = useState(source?.url ?? "");
  const [fetchMode, setFetchMode] = useState<FetchMode>(source?.fetchMode ?? "auto");
  const [parser, setParser] = useState<Parser>(source?.parser ?? "rules");
  const [recipe, setRecipe] = useState((source?.recipe as string | undefined) ?? EMPTY_RECIPE);
  const [aiHint, setAiHint] = useState(source?.aiHint ?? "");
  const { data: sources } = useQuery({ ...sourcesQuery, enabled: !source });
  const draft = { url, fetchMode, parser, recipe, aiHint };

  const preview = useMutation({
    mutationFn: ({ refetch = false, ...change }: { refetch?: boolean; recipe?: string }) =>
      api<PreviewResult>("/admin/preview", "POST", {
        ...draft,
        ...change,
        refetch,
        ...(source ? { sourceId: source.id } : {}),
      }),
  });
  const [step, setStep] = useState("");
  const write = useMutation({
    mutationFn: async () => {
      setStep("Reading the page");
      const { id } = await api<{ id: string }>("/admin/rules", "POST", {
        url,
        fetchMode,
        notes: aiHint,
        ...(source ? { sourceId: source.id } : {}),
      });
      for (;;) {
        await new Promise((r) => setTimeout(r, 1500));
        const job = await api<RulesJob>(`/admin/rules/${id}`);
        if (job.state === "failed") throw new Error(job.error);
        if (job.state === "done") return job.result;
        setStep(job.step);
      }
    },
    onSuccess: (result) => {
      setRecipe(result.recipe);
      preview.mutate({ recipe: result.recipe });
    },
  });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...draft, name };
      return source
        ? api<SourceRow>(`/admin/sources/${source.id}`, "PUT", body)
        : api<SourceRow>("/admin/sources", "POST", body);
    },
    onSuccess: (saved) => {
      toast.success("Saved. The next reading uses these settings");
      client.setQueryData(["admin", "source", saved.id], saved);
      void client.invalidateQueries({ queryKey: ["admin", "sources"] });
      if (!source) void navigate({ to: "/admin/sources/$id", params: { id: saved.id } });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/admin/sources/${id}`, "DELETE"),
    onSuccess: async () => {
      await navigate({ to: "/admin/sources" });
      void client.invalidateQueries({ queryKey: ["admin", "sources"] });
    },
    onError: (e) => toast.error(e.message),
  });
  const restore = useMutation({
    mutationFn: (id: string) => api<{ recipe: string }>(`/admin/sources/${id}/default`),
    onSuccess: (d) => {
      setRecipe(d.recipe);
      toast.info("Original rules restored here. Save to use them");
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <>
      <p className="mb-1">
        <Link to="/admin/sources" className="link">
          Sources
        </Link>
      </p>
      <PageTitle
        actions={
          source && (
            <>
              <RunButton sourceId={source.id} variant="outline">
                Read now
              </RunButton>
              <Dialog>
                <DialogTrigger render={<Button variant="destructive" />}>Delete</DialogTrigger>
                <DialogContent className="text-[15px] sm:max-w-md">
                  <DialogHeader>
                    <DialogTitle>Delete {source.name}?</DialogTitle>
                    <DialogDescription className="text-[15px]">
                      Its {source.upcoming} upcoming events leave the site unless another source
                      lists them too. To stop reading it but keep its events, turn it off instead.
                    </DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <Button
                      variant="destructive"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(source.id)}
                    >
                      Delete source
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </>
          )
        }
      >
        {source?.name ?? "Add source"}
      </PageTitle>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <form
          className="grid content-start gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Labelled label="Name">
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="bg-card"
            />
          </Labelled>
          <Labelled label="Page address" help="The page that lists the venue's events.">
            <Input
              required
              type="url"
              placeholder="https://"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="bg-card"
            />
          </Labelled>
          <div className="grid gap-4 sm:grid-cols-2">
            <Labelled label="Fetch">
              <select
                value={fetchMode}
                onChange={(e) => setFetchMode(e.target.value as FetchMode)}
                className={select}
              >
                <option value="auto">Direct, then Byparr if blocked</option>
                <option value="direct">Direct only</option>
                <option value="byparr">Always through Byparr</option>
              </select>
            </Labelled>
            <Labelled
              label="Read events with"
              help={
                source &&
                source.tracked > 0 &&
                parser !== source.parser &&
                "The next reading will replace this source's events. Nobody is notified about them."
              }
            >
              <select
                value={parser}
                onChange={(e) => setParser(e.target.value as Parser)}
                className={select}
              >
                <option value="rules">Rules (free, exact)</option>
                <option value="ai">AI (for pages with no clear structure)</option>
              </select>
            </Labelled>
          </div>
          {!source && parser === "rules" && (
            <Labelled
              label="Copy rules from"
              help="For a venue on a site that is already read, such as another one on BOL. Change the venue and city in the rules afterwards."
            >
              <select
                value=""
                onChange={(e) => {
                  const from = sources?.find((s) => s.id === e.target.value);
                  if (from) setRecipe(from.recipe as string);
                }}
                className={select}
              >
                <option value="">Choose a source</option>
                {sources
                  ?.filter((s) => s.parser === "rules")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({new URL(s.url).host})
                    </option>
                  ))}
              </select>
            </Labelled>
          )}
          {parser === "rules" && (
            <WriteRules
              notes={aiHint}
              setNotes={setAiHint}
              step={write.isPending ? step : null}
              error={write.error}
              result={write.data}
              disabled={!url}
              onStart={() => write.mutate()}
            />
          )}
          {parser === "rules" ? (
            <Labelled
              label="Rules"
              help={
                <>
                  <code>item</code> selects one event card, and <code>fields</code> says where each
                  value is inside it. With no <code>item</code>, the page's schema.org event data is
                  read. The README lists every option.
                </>
              }
            >
              <Textarea
                spellCheck={false}
                readOnly={write.isPending}
                value={recipe}
                onChange={(e) => setRecipe(e.target.value)}
                className="[field-sizing:fixed] h-[28rem] resize-y bg-card font-mono text-[13px] leading-relaxed"
              />
            </Labelled>
          ) : (
            <Labelled
              label="Notes for the AI"
              help={
                <>
                  Optional. For example: "Ignore the archive at the bottom". The model is only
                  called when the page's text changes. Choose it in{" "}
                  <Link to="/admin/ai" className="link">
                    AI settings
                  </Link>
                  .
                </>
              }
            >
              <Textarea
                value={aiHint}
                onChange={(e) => setAiHint(e.target.value)}
                className="h-28 bg-card text-[15px]"
              />
            </Labelled>
          )}
          <p role="alert" className="text-destructive empty:hidden">
            {save.error?.message}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
            <Button
              variant="outline"
              disabled={!url || preview.isPending}
              onClick={() => preview.mutate({})}
            >
              Preview
            </Button>
            {source?.hasDefault && parser === "rules" && (
              <Button variant="ghost" onClick={() => restore.mutate(source.id)}>
                Restore original rules
              </Button>
            )}
          </div>
        </form>
        <Preview
          result={preview.data}
          error={preview.error}
          pending={preview.isPending}
          onRefetch={() => preview.mutate({ refetch: true })}
        />
      </div>
      {source && <Events id={source.id} />}
      {source && <History id={source.id} />}
    </>
  );
}

function WriteRules({
  notes,
  setNotes,
  step,
  error,
  result,
  disabled,
  onStart,
}: {
  notes: string;
  setNotes: (notes: string) => void;
  /** What is happening now, or null when nothing is. */
  step: string | null;
  error: Error | null;
  result: GeneratedRules | undefined;
  disabled: boolean;
  onStart: () => void;
}) {
  const { data: ai } = useQuery({
    queryKey: ["admin", "ai"],
    queryFn: () => api<AiSettings>("/admin/ai"),
    refetchOnWindowFocus: false,
  });
  if (!ai) return null;
  const model = ai.providers.find((p) => p.id === ai.provider)?.model;
  return (
    <section aria-label="Write the rules with AI" className="grid gap-2 border-y py-4">
      <h2 className="font-medium">Write the rules with AI</h2>
      {!ai.ready ? (
        <p className="text-muted-foreground">
          <Link to="/admin/ai" className="link">
            Choose a model
          </Link>{" "}
          first. It then reads the page and writes the rules for you.
        </p>
      ) : (
        <>
          <label className="grid gap-1">
            <span className="text-sm text-muted-foreground">
              Anything it should know? For example: "Leave out cinema".
            </span>
            <Input
              value={notes}
              maxLength={2000}
              onChange={(e) => setNotes(e.target.value)}
              className="bg-card"
            />
          </label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button variant="outline" disabled={disabled || step !== null} onClick={onStart}>
              Write rules
            </Button>
            <span role="status" className="text-sm text-muted-foreground">
              {step !== null
                ? `${step}. This can take a few minutes.`
                : disabled
                  ? "Enter the page address first."
                  : `Uses ${model}. Replaces the rules below, and saves nothing until you do.`}
            </span>
          </div>
        </>
      )}
      <p role="alert" className="text-destructive empty:hidden">
        {error?.message}
      </p>
      {result && step === null && (
        <div className="grid gap-2 text-sm">
          <p>
            Written in {result.tries} {result.tries === 1 ? "question" : "questions"}
            {result.cost > 0 && `, cost ${usd(result.cost)}`}. Check the preview, then save.
          </p>
          {result.problems.length > 0 && (
            <div>
              <p className="font-medium">Still to check:</p>
              <ul className="list-disc pl-5">
                {result.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {result.samples.map((s) => (
            <p key={s.url} className="[overflow-wrap:anywhere]">
              From the page of{" "}
              <a href={s.url} target="_blank" rel="noreferrer" className="link">
                {s.title}
              </a>
              :{" "}
              {s.sessions.length
                ? s.sessions
                    .slice(0, 3)
                    .map((d) => d.start.replace("T", " "))
                    .join(", ")
                : "no date"}
              {s.price && `, ${s.price} €`}.{" "}
              <span className="text-muted-foreground">
                {s.description ? s.description.slice(0, 160) : "No description."}
              </span>
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

function Preview({
  result,
  error,
  pending,
  onRefetch,
}: {
  result: PreviewResult | undefined;
  error: Error | null;
  pending: boolean;
  onRefetch: () => void;
}) {
  const used = result?.items.filter((i) => !i.excludedBy && !i.problem).length ?? 0;
  return (
    <section aria-label="Preview" aria-busy={pending} className="min-w-0">
      <h2 className="text-lg font-bold">Preview</h2>
      {pending ? (
        <p className="mt-1 text-muted-foreground">Reading the page</p>
      ) : error ? (
        <p role="alert" className="mt-1 text-destructive">
          {error.message}
        </p>
      ) : !result ? (
        <p className="mt-1 max-w-[55ch] text-muted-foreground">
          See what these settings find before you save. Nothing is stored, and the page is only
          downloaded again when you ask for it.
        </p>
      ) : (
        <>
          <p className="mt-1 text-muted-foreground">
            {used} of {result.matched} found would be used. Page read {when(result.fetchedAt)}
            {result.via === "byparr" ? " through Byparr" : ""}
            {result.cost > 0 && `, cost ${usd(result.cost)}`}.{" "}
            <button type="button" className="cursor-pointer link" onClick={onRefetch}>
              Download again
            </button>
          </p>
          <ul className="mt-3 max-h-[44rem] overflow-y-auto border-b">
            {result.items.map((i, n) => (
              <li
                key={n}
                className={cn(
                  "grid grid-cols-[7.5rem_1fr] gap-x-4 border-t py-2",
                  (i.excludedBy || i.problem) && "text-muted-foreground",
                )}
              >
                <span className="data tabular-nums">
                  {i.sessions.length === 0
                    ? "no date here"
                    : i.sessions.slice(0, 3).map((s) => (
                        <span key={s.start} className="block">
                          {s.start.replace("T", " ")}
                          {s.end && ` to ${s.end}`}
                        </span>
                      ))}
                  {i.sessions.length > 3 && <span>and {i.sessions.length - 3} more</span>}
                </span>
                <div className="min-w-0">
                  {i.url ? (
                    <a
                      href={i.url}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold hover:underline"
                    >
                      {i.title}
                    </a>
                  ) : (
                    <span className="font-semibold">{i.title || "Untitled"}</span>
                  )}
                  <span className="block text-sm">
                    {[
                      i.venue,
                      i.category,
                      i.price && `${i.price} €`,
                      i.status === "sold_out" && "sold out",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                  {i.excludedBy && <span className="block text-sm">Excluded: {i.excludedBy}</span>}
                  {i.problem && (
                    <span className="block text-sm text-destructive">Skipped: {i.problem}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Everything stored from this source that is still to come, for finding out why something is off. */
function Events({ id }: { id: string }) {
  const { data, error } = useQuery({
    queryKey: ["admin", "source", id, "events"],
    queryFn: () => api<SourceEvent[]>(`/admin/sources/${id}/events`),
    refetchInterval: 30_000,
  });
  const section = useRef<HTMLElement>(null);
  const ready = data !== undefined;
  // The list comes after the page, too late for the browser to scroll to it.
  useEffect(() => {
    if (ready && location.hash === "#events") section.current?.scrollIntoView();
  }, [ready]);
  const upcoming = data?.filter((e) => !e.gone).length ?? 0;
  return (
    <section ref={section} id="events" className="mt-12 scroll-mt-4">
      <h2 className="text-lg font-bold">Events from this source</h2>
      <LoadError error={error} />
      {data && (
        <p className="mt-1 mb-3 max-w-[70ch] text-muted-foreground">
          {data.length === 0
            ? "Nothing upcoming is stored. The history below says what the last reading did."
            : `${upcoming} upcoming, as stored from this source.`}
        </p>
      )}
      <ul className="border-b">
        {data?.map((e) => (
          <li
            key={e.id}
            className={cn(
              "grid grid-cols-[7.5rem_1fr] gap-x-4 gap-y-1 border-t py-2 lg:grid-cols-[9rem_1fr_22rem]",
              e.gone && "text-muted-foreground",
            )}
          >
            <span className="data tabular-nums">
              {e.sessions.slice(0, 5).map((s) => (
                <span key={s.start} className="block">
                  {s.start.replace("T", " ")}
                  {s.end && ` to ${s.end}`}
                </span>
              ))}
              {e.sessions.length > 5 && <span>and {e.sessions.length - 5} more</span>}
            </span>
            <div className="min-w-0">
              <a
                href={e.url}
                target="_blank"
                rel="noreferrer"
                className="font-semibold hover:underline"
              >
                {e.title}
              </a>
              <span className="block text-sm">
                {[
                  e.venue,
                  e.city,
                  e.category,
                  e.price === null ? "no price" : e.price === "0" ? "free" : `${e.price} €`,
                  e.status === "sold_out" && "sold out",
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
              <span className="block text-sm break-all text-muted-foreground">{e.key}</span>
            </div>
            <div className="text-sm max-lg:col-start-2">
              <span className="block">{onSite(e)}</span>
              <span className="block text-muted-foreground">
                First seen {e.firstSeen}
                {e.detailAt && `, its own page read ${e.detailAt}`}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function onSite(e: SourceEvent): string {
  if (e.gone) return `Not from this source any more: missing from ${e.misses} readings in a row`;
  const missing =
    e.misses > 0
      ? `. Missing from the last ${e.misses === 1 ? "reading" : `${e.misses} readings`}`
      : "";
  if (e.shownAs) {
    return `Joined with "${e.shownAs.title}", shown from ${e.shownAs.sources[0]}${missing}`;
  }
  return `On the site${e.alsoFrom.length ? `, also from ${e.alsoFrom.join(", ")}` : ""}${missing}`;
}

function History({ id }: { id: string }) {
  const { data } = useQuery(runsQuery(id));
  return (
    <section className="mt-12">
      <h2 className="mb-2 text-lg font-bold">History</h2>
      {data?.length === 0 && <p className="text-muted-foreground">Not read yet.</p>}
      <div className="border-b">
        {data?.map((run) => (
          <RunItem key={run.id} run={run} />
        ))}
      </div>
    </section>
  );
}
