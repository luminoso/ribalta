import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const env = process.env;
const { version } = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")));

const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

interface Oidc {
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Usernames, or email addresses the provider has verified. */
  users: string[];
  groups: string[];
  /** Shown on the button. */
  name: string;
}

const publicUrl = (env.PUBLIC_URL ?? "").replace(/\/+$/, "");

/** Half a configuration is an error to report, never a sign-in that is more open than intended. */
function readOidc(): { oidc: Oidc | null; problem: string | null } {
  const issuer = env.OIDC_ISSUER ?? "";
  if (!issuer) return { oidc: null, problem: null };
  const oidc = {
    issuer,
    clientId: env.OIDC_CLIENT_ID ?? "",
    clientSecret: env.OIDC_CLIENT_SECRET ?? "",
    users: list(env.OIDC_ADMIN_USERS),
    groups: list(env.OIDC_ADMIN_GROUPS),
    name: env.OIDC_NAME ?? "Authelia",
  };
  const missing = [
    !oidc.clientId && "OIDC_CLIENT_ID",
    !oidc.clientSecret && "OIDC_CLIENT_SECRET",
    !publicUrl && "PUBLIC_URL",
    !oidc.users.length && !oidc.groups.length && "OIDC_ADMIN_USERS or OIDC_ADMIN_GROUPS",
  ].filter(Boolean);
  if (missing.length) return { oidc: null, problem: `not set: ${missing.join(", ")}` };
  if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(issuer)) {
    return { oidc: null, problem: "OIDC_ISSUER must start with https://" };
  }
  return { oidc, problem: null };
}
const { oidc, problem: oidcProblem } = readOidc();

/** The address page views go to, from the address of a GoatCounter site. */
export function countUrl(site: string): string {
  if (!site) return "";
  const url = URL.parse(site);
  if (!url || !/^https?:$/.test(url.protocol)) {
    console.error(`GOATCOUNTER_URL "${site}" is not a web address, so GoatCounter is off`);
    return "";
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\/count$/, "")}/count`;
}

export const config = {
  version,
  port: Number(env.PORT ?? 8080),
  dataDir: env.DATA_DIR ?? "./data",
  adminPassword: env.ADMIN_PASSWORD ?? "",
  passwordLogin: env.PASSWORD_LOGIN !== "false",
  signInPauseMs: 1000,
  /** Where readers reach the site. Needed for sign-in through a provider. */
  publicUrl,
  oidc,
  oidcProblem,
  byparrUrl: (env.BYPARR_URL ?? "").replace(/\/+$/, ""),
  backupDir: env.BACKUP_DIR ?? join(env.DATA_DIR ?? "./data", "backups"),
  scrapeOnStart: env.SCRAPE_ON_START !== "false",
  /** Set to true only behind a reverse proxy that sets X-Forwarded-For itself. */
  trustProxy: env.TRUST_PROXY === "true",
  /** Look up what each event is about and who is in it. Names go to Wikipedia. */
  describe: env.DESCRIBE_EVENTS !== "false",
  wikidataUrl: env.WIKIDATA_URL ?? "https://www.wikidata.org/w/api.php",
  wikiViewsUrl:
    env.WIKI_VIEWS_URL ?? "https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article",
  /** Wikimedia asks automated clients for a contact. Yours to give: an address or a site. */
  wikiContact: env.WIKI_CONTACT ?? "",
  /** Wikimedia allows 10 requests a minute, or 200 to clients that give a contact. */
  wikiPauseMs: env.WIKI_CONTACT ? 500 : 6500,
  goatcounter: countUrl(env.GOATCOUNTER_URL ?? ""),
  vapidSubject: env.VAPID_SUBJECT ?? "https://github.com",
};

/** What the image reads by itself. Backups have these since 0.10.1. */
export const CONTAINER_NAMES = ["TZ", "PUID", "PGID", "UMASK"];

/** Everything an admin sets in .env, for the copy that goes with each backup. */
export const ENV_NAMES = [
  "ADMIN_PASSWORD",
  "PASSWORD_LOGIN",
  "PUBLIC_URL",
  "OIDC_ISSUER",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "OIDC_ADMIN_USERS",
  "OIDC_ADMIN_GROUPS",
  "OIDC_NAME",
  "DESCRIBE_EVENTS",
  "WIKI_CONTACT",
  "BYPARR_URL",
  "TRUST_PROXY",
  "GOATCOUNTER_URL",
  "VAPID_SUBJECT",
  "OPENROUTER_API_KEY",
  ...CONTAINER_NAMES,
];

/** Where the venues are. Event times and "today" are always in this zone. */
const TZ = "Europe/Lisbon";

/** The clock of whoever runs the server: timers, backups and times in the admin area. */
export const SERVER_TZ = (() => {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: env.TZ || TZ }).resolvedOptions().timeZone;
  } catch {
    console.error(`TZ "${env.TZ}" is not a time zone, so ${TZ} is used`);
    return TZ;
  }
})();

/** Current Lisbon wall time as "YYYY-MM-DDTHH:mm". */
export function lisbonNow(at = new Date()): string {
  return at.toLocaleString("sv-SE", { timeZone: TZ }).slice(0, 16).replace(" ", "T");
}
