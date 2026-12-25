import type { FetchMode } from "../../shared/types.ts";
import { config } from "../env.ts";

export interface Page {
  html: string;
  via: "direct" | "byparr";
}

export const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "pt-PT,pt;q=0.9,en;q=0.5",
};
const MAX_CHARS = 8_000_000;

export class BlockedError extends Error {}

// Cloudflare also adds a "challenge-platform" script to pages it lets through, so only the text of
// a real interstitial counts.
const CHALLENGE =
  /<title>\s*(just a moment|attention required|um momento|access denied)|cf-chl-widget|id="challenge-form"|captcha-delivery\.com|_Incapsula_Resource/i;

async function direct(url: string): Promise<Page> {
  let res: Response;
  try {
    res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause?.code;
    throw new Error(`Could not reach the site (${cause ?? (e as Error).name})`);
  }
  const html = await res.text();
  if ([401, 403, 429, 503].includes(res.status) || CHALLENGE.test(html.slice(0, 20_000))) {
    throw new BlockedError(`The site blocked the request (HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(`The site answered HTTP ${res.status}`);
  if (html.length > MAX_CHARS) throw new Error("The page is too large");
  return { html, via: "direct" };
}

async function byparr(url: string): Promise<Page> {
  if (!config.byparrUrl) throw new Error("Byparr is not configured (set BYPARR_URL)");
  let res: Response;
  try {
    res = await fetch(`${config.byparrUrl}/v1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cmd: "request.get", url, maxTimeout: 60_000 }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    throw new Error(`Could not reach Byparr at ${config.byparrUrl} (${(e as Error).name})`);
  }
  const body = (await res.json().catch(() => null)) as {
    detail?: unknown;
    solution?: { response?: string };
  } | null;
  const html = body?.solution?.response;
  if (!res.ok || !html) {
    throw new Error(`Byparr failed (HTTP ${res.status}): ${JSON.stringify(body?.detail ?? "")}`);
  }
  if (CHALLENGE.test(html.slice(0, 20_000))) {
    throw new BlockedError("Byparr could not get past the site's bot check");
  }
  return { html, via: "byparr" };
}

export async function fetchPage(url: string, mode: FetchMode): Promise<Page> {
  if (mode === "byparr") return byparr(url);
  try {
    return await direct(url);
  } catch (e) {
    if (mode === "auto" && config.byparrUrl && e instanceof BlockedError) return byparr(url);
    if (e instanceof BlockedError && !config.byparrUrl) {
      throw new BlockedError(`${e.message}. Set BYPARR_URL to retry through Byparr`);
    }
    if (e instanceof BlockedError) throw e;
    // One retry: most failures here are a dropped connection or a restart.
    await new Promise((r) => setTimeout(r, 2000));
    return direct(url);
  }
}
