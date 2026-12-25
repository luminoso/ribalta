import type { AiModel, AiProvider } from "../shared/types.ts";

/**
 * A service that runs models. All of them speak the OpenAI chat format, so one more is one more
 * entry here, plus its name in AiProvider.
 */
export interface Provider {
  name: string;
  /** null when the admin types the address. */
  baseUrl: string | null;
  /** Environment variable that overrides the saved key. */
  keyEnv: string | null;
  needsKey: boolean;
  /** Fields only this service understands, added to every question. */
  extra: Record<string, unknown>;
  models(baseUrl: string, apiKey: string): Promise<AiModel[]>;
}

export const authorization = (apiKey: string): Record<string, string> =>
  apiKey ? { Authorization: `Bearer ${apiKey}` } : {};

async function getModels<T>(url: string, apiKey: string): Promise<T[]> {
  const res = await fetch(url, {
    headers: authorization(apiKey),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) throw new Error("The service does not accept this key");
  if (!res.ok) throw new Error(`The service answered HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as { data?: T[] } | null;
  if (!Array.isArray(body?.data)) throw new Error("The service did not answer with a model list");
  return body.data;
}

const byName = (a: AiModel, b: AiModel) => a.name.localeCompare(b.name);

interface Listed {
  id: string;
  canonical_slug?: string;
  name?: string;
  supported_parameters?: string[];
  pricing?: { prompt?: string; completion?: string };
  /** The model behind a name such as "~openai/gpt-mini-latest". */
  alias_target?: { slug?: string } | null;
}

export const PROVIDERS: Record<AiProvider, Provider> = {
  openrouter: {
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    keyEnv: "OPENROUTER_API_KEY",
    needsKey: true,
    // Only hosts that enforce the answer's schema may be used.
    extra: { provider: { require_parameters: true } },
    async models(baseUrl, apiKey) {
      const catalog = await getModels<Listed>(`${baseUrl}/models`, "");
      // With a key: only what its account's privacy, provider and guardrail settings allow.
      const own = apiKey ? await getModels<Listed>(`${baseUrl}/models/user`, apiKey) : catalog;
      const allowed = new Set(own.flatMap((m) => [m.id, m.canonical_slug]));
      return (
        catalog
          .filter((m) => allowed.has(m.id) || allowed.has(m.alias_target?.slug))
          // Not with their own filter: it leaves out aliases such as "~openai/gpt-mini-latest".
          .filter((m) => m.supported_parameters?.includes("structured_outputs"))
          .map((m) => ({
            id: m.id,
            name: m.name ?? m.id,
            promptPrice: Number(m.pricing?.prompt ?? 0) * 1e6,
            completionPrice: Number(m.pricing?.completion ?? 0) * 1e6,
          }))
          .filter((m) => m.promptPrice >= 0 && !m.id.endsWith(":batch"))
          .sort(byName)
      );
    },
  },
  compatible: {
    name: "OpenAI-compatible service",
    baseUrl: null,
    keyEnv: null,
    needsKey: false,
    extra: {},
    async models(baseUrl, apiKey) {
      const list = await getModels<{ id: string }>(`${baseUrl}/models`, apiKey);
      return list
        .map((m) => ({ id: m.id, name: m.id, promptPrice: null, completionPrice: null }))
        .sort(byName);
    },
  },
};
