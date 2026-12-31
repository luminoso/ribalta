import { lookup } from "node:dns/promises";
import { BlockList, isIP, isIPv4 } from "node:net";
import { Agent, buildConnector, fetch as fetchFrom, type Response as Answer } from "undici";
import { z } from "zod";
import { Json } from "../../shared/schemas.ts";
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
const MAX_BYTES = 10_000_000;

class BlockedError extends Error {}

// ---- Where a venue's page may lead ----

const PRIVATE = new BlockList();
for (const range of [
  ...["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16"],
  ...["172.16.0.0/12", "192.0.0.0/24", "192.168.0.0/16", "198.18.0.0/15", "224.0.0.0/3"],
  ...["::/127", "fc00::/7", "fe80::/10", "ff00::/8"],
]) {
  const [address = "", bits] = range.split("/");
  PRIVATE.addSubnet(address, Number(bits), isIPv4(address) ? "ipv4" : "ipv6");
}
/** Also for an IPv4 address written as IPv6. Not an address at all counts as private. */
export function isPrivate(address: string): boolean {
  const bare = address.replace(/%.*$/, "");
  const version = isIP(bare);
  return version === 0 || PRIVATE.check(bare, version === 4 ? "ipv4" : "ipv6");
}

class PrivateAddress extends Error {
  constructor() {
    super("The page leads to a private address, which is not opened");
  }
}
const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));
/** fetch() says only "fetch failed" and keeps the reason in `cause`. */
export const reasonOf = (e: unknown) => {
  const { cause, message } = asError(e);
  return cause instanceof PrivateAddress ? cause.message : message;
};

export const addressOf = async (url: string): Promise<string | undefined> =>
  (await lookup(new URL(url).hostname.replace(/^\[|\]$/g, "")).catch(() => null))?.address;

interface Way {
  agent: Agent;
  /** By the admin, who may well mean a private address. */
  typed: boolean;
  /** For Byparr, which connects by itself. */
  mayOpen: (url: string) => Promise<boolean>;
}
export interface Visit {
  /** For the address the admin typed, which may be at home. */
  listing: Way;
  /** For addresses the page gave: events, posters. */
  links: Way;
}

/**
 * The connections for reading one source. A page is written by strangers, so its links and
 * redirects may not lead into the network this runs in. The one private address allowed is the one
 * the source itself is at. The address is looked at once connected and before anything is asked,
 * so neither a name that changes its address nor a redirect gets around it.
 */
export function visit(own?: string): Visit {
  const dial = buildConnector({});
  const allowed = (address: string) => address === own || !isPrivate(address);
  const connector =
    (listing: boolean): buildConnector.connector =>
    (options, done) =>
      dial(options, (...[error, socket]) => {
        if (error) return done(error, null);
        const address = socket.remoteAddress ?? "";
        if (listing) own ??= address;
        if (allowed(address)) return done(null, socket);
        socket.destroy();
        done(new PrivateAddress(), null);
      });
  // shortcut: a name could still change its address before Byparr asks, and Byparr opens a private
  // page before we refuse it. Put Byparr on a network of its own if that matters.
  const mayOpen = async (url: string) => {
    const address = await addressOf(url);
    return address === undefined || allowed(address);
  };
  return {
    listing: { agent: new Agent({ connect: connector(true) }), typed: true, mayOpen },
    links: { agent: new Agent({ connect: connector(false) }), typed: false, mayOpen },
  };
}

// ---- Reading a page ----

class TooLarge extends Error {}

/** Stops at the limit, so that an endless answer, or a small one that unpacks to a huge one, does not fill the memory. */
export async function readBody(
  res: { body: AsyncIterable<Uint8Array> | null },
  max: number,
  what: string,
): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.length;
    if (size > max) throw new TooLarge(`${what} is too large`);
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** What the server says, then what the page says, then UTF-8. */
async function decode(res: Answer): Promise<string> {
  const bytes = await readBody(res, MAX_BYTES, "The page");
  const start = bytes.subarray(0, 1024).toString("latin1");
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(res.headers.get("content-type") ?? "")?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(start)?.[1];
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    // A character set nobody knows.
    return new TextDecoder().decode(bytes);
  }
}

// Cloudflare also adds a "challenge-platform" script to pages it lets through, so only the text of
// a real interstitial counts.
const CHALLENGE =
  /<title>\s*(just a moment|attention required|um momento|access denied)|cf-chl-widget|id="challenge-form"|captcha-delivery\.com|_Incapsula_Resource/i;

const WithCode = z.object({ code: z.string() });

async function direct(url: string, { agent }: Way): Promise<Page> {
  let res: Answer;
  try {
    res = await fetchFrom(url, {
      headers: HEADERS,
      signal: AbortSignal.timeout(30_000),
      dispatcher: agent,
    });
  } catch (e) {
    const { cause, name } = asError(e);
    if (cause instanceof PrivateAddress) throw cause;
    throw new Error(`Could not reach the site (${WithCode.safeParse(cause).data?.code ?? name})`, {
      cause: e,
    });
  }
  const html = await decode(res);
  if ([401, 403, 429, 503].includes(res.status) || CHALLENGE.test(html.slice(0, 20_000))) {
    throw new BlockedError(`The site blocked the request (HTTP ${res.status})`);
  }
  if (!res.ok) throw new Error(`The site answered HTTP ${res.status}`);
  return { html, via: "direct" };
}

const Solved = Json.pipe(
  z.object({
    detail: z.unknown().optional(),
    solution: z
      .object({ url: z.string().optional(), response: z.string().optional() })
      .optional()
      .catch(undefined),
  }),
)
  .nullable()
  .catch(null);

async function byparr(url: string, way: Way): Promise<Page> {
  if (!config.byparrUrl) throw new Error("Byparr is not configured (set BYPARR_URL)");
  if (!way.typed && !(await way.mayOpen(url))) throw new PrivateAddress();
  let res: Response;
  try {
    res = await fetch(`${config.byparrUrl}/v1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cmd: "request.get", url, maxTimeout: 60_000 }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (e) {
    throw new Error(`Could not reach Byparr at ${config.byparrUrl} (${asError(e).name})`, {
      cause: e,
    });
  }
  // The page comes as JSON, which makes it longer.
  const answer = await readBody(res, 2 * MAX_BYTES, "The page from Byparr");
  const body = Solved.parse(answer.toString());
  const html = body?.solution?.response;
  if (!res.ok || !html) {
    throw new Error(`Byparr failed (HTTP ${res.status}): ${JSON.stringify(body?.detail ?? "")}`);
  }
  // Where it ended up, after any redirect.
  const end = body.solution?.url;
  if (
    end &&
    URL.canParse(end) &&
    new URL(end).host !== new URL(url).host &&
    !(await way.mayOpen(end))
  ) {
    throw new PrivateAddress();
  }
  if (CHALLENGE.test(html.slice(0, 20_000))) {
    throw new BlockedError("Byparr could not get past the site's bot check");
  }
  return { html, via: "byparr" };
}

export async function fetchPage(
  url: string,
  mode: FetchMode,
  way: Way = visit().listing,
): Promise<Page> {
  if (mode === "byparr") return byparr(url, way);
  try {
    return await direct(url, way);
  } catch (e) {
    if (mode === "auto" && config.byparrUrl && e instanceof BlockedError) return byparr(url, way);
    if (e instanceof BlockedError && !config.byparrUrl) {
      throw new BlockedError(`${e.message}. Set BYPARR_URL to retry through Byparr`);
    }
    if ([BlockedError, PrivateAddress, TooLarge].some((kind) => e instanceof kind)) throw e;
    // One retry: most failures here are a dropped connection or a restart.
    await new Promise((r) => setTimeout(r, 2000));
    return direct(url, way);
  }
}
