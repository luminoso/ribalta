import type { AiModel, AiSettings } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LoadError, PageTitle } from "@/components/admin-bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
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
        The model has two jobs: reading events from pages that rules cannot follow, and describing
        each event in a sentence. Both use structured output, and both ask again only when the text
        changes.
      </p>
      <LoadError error={error} />
      {data && <Settings settings={data} />}
    </>
  );
}

function Settings({ settings }: { settings: AiSettings }) {
  const client = useQueryClient();
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(settings.model);
  const [describe, setDescribe] = useState(settings.describe);
  const [query, setQuery] = useState("");
  const models = useQuery({
    queryKey: ["admin", "ai-models", settings.baseUrl],
    queryFn: () => api<AiModel[]>("/admin/ai/models"),
    staleTime: 3_600_000,
  });
  const save = useMutation({
    mutationFn: () =>
      api<AiSettings>("/admin/ai", "PUT", {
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
          <span className="font-medium">API key</span>
          <Input
            type="password"
            autoComplete="off"
            disabled={settings.keyFromEnv}
            placeholder={settings.keyHint ? `Saved, ends in ${settings.keyHint}` : "sk-or-"}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            className="bg-card"
          />
          <span className="text-sm text-muted-foreground">
            {settings.keyFromEnv
              ? "Set by OPENROUTER_API_KEY on the server."
              : "Create one at openrouter.ai/keys. It stays on the server and is not shown again."}
          </span>
        </label>
        <label className="grid gap-1">
          <span className="font-medium">Provider address</span>
          <Input
            type="url"
            required
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            className="bg-card"
          />
          <span className="text-sm text-muted-foreground">
            OpenRouter, or another service with the same API. Changing it forgets the saved key.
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
          <Checkbox
            className="mt-1"
            checked={describe}
            onCheckedChange={(v) => setDescribe(v === true)}
          />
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
        <Button type="submit" className="justify-self-start" disabled={save.isPending}>
          Save
        </Button>
      </div>

      <section className="min-w-0">
        <h2 className="text-lg font-bold">Models that support structured output</h2>
        <Input
          type="search"
          aria-label="Search models"
          placeholder="Search models"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="mt-2 max-w-xs bg-card"
        />
        <LoadError error={models.error} />
        {models.isPending && <p className="mt-3 text-muted-foreground">Loading the list</p>}
        {models.data && (
          <div className="mt-3 max-h-[32rem] overflow-y-auto border-y">
            <table className="w-full text-left [&_td]:border-t [&_td]:py-1.5 [&_td]:pr-3">
              <thead className="sticky top-0 bg-background">
                <tr className="[&_th]:py-2 [&_th]:pr-3 [&_th]:font-semibold">
                  <th scope="col">Model</th>
                  <th scope="col" className="text-right">
                    Input, $ per 1M tokens
                  </th>
                  <th scope="col" className="text-right">
                    Output
                  </th>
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
                    </td>
                    <td className="data text-right tabular-nums">{m.promptPrice.toFixed(2)}</td>
                    <td className="data text-right tabular-nums">{m.completionPrice.toFixed(2)}</td>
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
