import type { AiModel, AiProvider, AiSettings, AiTest } from "@shared/types";
import { must } from "@shared/must";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LoadError, PageTitle } from "@/components/admin-bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { seconds, usd } from "@/lib/admin";
import { api } from "@/lib/api";
import { fold } from "@/lib/events";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/ai")({ component: AiPage });

function AiPage() {
  const { data, error } = useQuery({
    queryKey: ["admin", "ai"],
    queryFn: () => api<AiSettings>("/admin/ai"),
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <PageTitle>AI</PageTitle>
      <p className="-mt-3 mb-6 max-w-[70ch] text-muted-foreground">
        The model has three jobs: reading events from pages that rules cannot follow, describing
        each event in a sentence, and writing rules for a source when you ask. All three use
        structured output.
      </p>
      <LoadError error={error} />
      {data && <Settings settings={data} />}
    </>
  );
}

function Settings({ settings }: { settings: AiSettings }) {
  const client = useQueryClient();
  const [provider, setProvider] = useState(settings.provider);
  const settingsOf = (id: AiProvider) =>
    must(
      settings.providers.find((p) => p.id === id),
      `settings of ${id}`,
    );
  const current = settingsOf(provider);
  const [baseUrl, setBaseUrl] = useState(current.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(current.model);
  const [describe, setDescribe] = useState(settings.describe);
  const [query, setQuery] = useState("");
  const pick = (id: AiProvider) => {
    const next = settingsOf(id);
    setProvider(id);
    setBaseUrl(next.baseUrl);
    setModel(next.model);
    setApiKey("");
  };
  const models = useQuery({
    // The list comes from the saved address, so saving another one has to load it again.
    queryKey: ["admin", "ai-models", provider, current.baseUrl, current.keyHint],
    queryFn: () => api<AiModel[]>(`/admin/ai/models?provider=${provider}`),
    enabled: current.baseUrl !== "",
    staleTime: 3_600_000,
  });
  const save = useMutation({
    mutationFn: () =>
      api<AiSettings>("/admin/ai", "PUT", {
        provider,
        baseUrl,
        model,
        describe,
        ...(apiKey ? { apiKey } : {}),
      }),
    onSuccess: (next) => {
      client.setQueryData(["admin", "ai"], next);
      setApiKey("");
      toast.success("Saved");
    },
  });
  const test = useMutation({
    mutationFn: () =>
      api<AiTest>("/admin/ai/test", "POST", {
        provider,
        baseUrl,
        model,
        ...(apiKey ? { apiKey } : {}),
      }),
  });
  const priced = models.data?.some((m) => m.promptPrice !== null);
  const found = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return (models.data ?? []).filter((m) =>
      words.every((w) => fold(`${m.id} ${m.name}`).includes(w)),
    );
  }, [models.data, query]);

  return (
    <form
      className="grid gap-10 lg:grid-cols-[24rem_1fr]"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid content-start gap-4">
        <label className="grid gap-1">
          <span className="font-medium">Provider</span>
          <select
            value={provider}
            onChange={(e) => pick(e.target.value as AiProvider)}
            className="h-9 w-full min-w-0 rounded-md border border-input bg-card px-2 focus-visible:outline-2 focus-visible:outline-primary"
          >
            {settings.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {current.ownAddress && (
          <label className="grid gap-1">
            <span className="font-medium">Address</span>
            <Input
              type="url"
              required
              placeholder="http://ollama:11434/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="bg-card"
            />
            <span className="text-sm text-muted-foreground">
              Any service with OpenAI's API: OpenAI itself, or Ollama on your own network. Changing
              the address forgets the saved key.
            </span>
          </label>
        )}
        <label className="grid gap-1">
          <span className="font-medium">API key{current.ownAddress && " (if it needs one)"}</span>
          <Input
            type="password"
            autoComplete="off"
            disabled={current.keyFromEnv !== null}
            placeholder={current.keyHint ? `Saved, ends in ${current.keyHint}` : ""}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className="bg-card"
          />
          <span className="text-sm text-muted-foreground">
            {current.keyFromEnv
              ? `Set by ${current.keyFromEnv} on the server.`
              : provider === "openrouter"
                ? "Create one at openrouter.ai/keys. It stays on the server and is not shown again."
                : "It stays on the server and is not shown again."}
          </span>
        </label>
        <label className="grid gap-1">
          <span className="font-medium">Model</span>
          <Input
            value={model}
            placeholder="Pick one from the list"
            onChange={(e) => setModel(e.target.value)}
            className="bg-card"
          />
        </label>
        <label className="flex items-start gap-2.5">
          <Checkbox className="mt-1" checked={describe} onCheckedChange={(on) => setDescribe(on)} />
          <span>
            <span className="font-medium">Describe every event</span>
            <span className="block text-sm text-muted-foreground">
              One short sentence in English and Portuguese, and the names to look up on Wikipedia.
              Each event is sent once, and again only if its text changes.
            </span>
          </span>
        </label>
        <p role="alert" className="text-destructive empty:hidden">
          {save.error?.message}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={save.isPending}>
            Save
          </Button>
          <Button
            variant="outline"
            disabled={!model || test.isPending}
            onClick={() => test.mutate()}
          >
            {test.isPending ? "Testing" : "Test"}
          </Button>
        </div>
        <p
          role="status"
          className={cn(
            "[overflow-wrap:anywhere] empty:hidden",
            test.error || test.data?.correct === false ? "text-destructive" : "text-ok",
          )}
        >
          {test.error
            ? test.error.message
            : test.data &&
              (test.data.correct
                ? `It works. ${test.data.model} answered in ${seconds(test.data.ms)}${test.data.cost > 0 ? `, for ${usd(test.data.cost)}` : ""}.`
                : `${test.data.model} answered, but misread a simple date. Choose another model.`)}
        </p>
      </div>

      <section className="min-w-0">
        <h2 className="text-lg font-bold">
          {provider === "openrouter" ? "OpenRouter models with structured output" : "Models"}
        </h2>
        <p className="mt-1 max-w-[60ch] text-muted-foreground">
          {provider === "openrouter"
            ? current.keyHint
              ? 'Those your key may use, by the privacy and provider settings of its account. Models named "latest" always point to the newest version.'
              : "OpenRouter's public list. With a key saved, only the ones it may use are shown."
            : current.baseUrl
              ? `Loaded from ${current.baseUrl}. It does not say which models support structured output. An answer in the wrong shape is refused and nothing is stored.`
              : "Save the address to load its models."}
        </p>
        <Input
          type="search"
          aria-label="Search models"
          placeholder="Search models"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="mt-2 max-w-xs bg-card"
        />
        <LoadError error={models.error} />
        {models.isLoading && <p className="mt-3 text-muted-foreground">Loading the list</p>}
        {models.data && (
          <div className="mt-3 max-h-[32rem] overflow-y-auto border-y">
            <table className="w-full text-left [&_td]:border-t [&_td]:py-1.5 [&_td]:pr-3">
              <thead className="sticky top-0 bg-background">
                <tr className="[&_th]:py-2 [&_th]:pr-3 [&_th]:font-semibold">
                  <th scope="col">Model</th>
                  {priced && (
                    <>
                      <th scope="col" className="text-right">
                        Input, $ per 1M tokens
                      </th>
                      <th scope="col" className="text-right">
                        Output
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {found.slice(0, 100).map((m) => (
                  <tr key={m.id} className={cn("hover:bg-muted", m.id === model && "bg-muted")}>
                    <td>
                      <button
                        type="button"
                        className="cursor-pointer text-left font-medium hover:underline"
                        aria-pressed={m.id === model}
                        onClick={() => setModel(m.id)}
                      >
                        {m.name}
                      </button>
                      {m.name !== m.id && (
                        <span className="block text-sm [overflow-wrap:anywhere] text-muted-foreground">
                          {m.id}
                        </span>
                      )}
                    </td>
                    {priced && (
                      <>
                        <td className="text-right data tabular-nums">
                          {m.promptPrice?.toFixed(2)}
                        </td>
                        <td className="text-right data tabular-nums">
                          {m.completionPrice?.toFixed(2)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {found.length === 0 && <p className="py-3 text-muted-foreground">No model matches.</p>}
            {found.length > 100 && (
              <p className="border-t py-2 text-sm text-muted-foreground">
                Showing 100 of {found.length}. Search to narrow the list.
              </p>
            )}
          </div>
        )}
      </section>
    </form>
  );
}
