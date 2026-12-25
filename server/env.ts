import { readFileSync } from "node:fs";

const env = process.env;
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

export const config = {
  version: pkg.version as string,
  port: Number(env.PORT ?? 8080),
  dataDir: env.DATA_DIR ?? "./data",
  area: env.AREA_NAME ?? "Aveiro",
  adminPassword: env.ADMIN_PASSWORD ?? "",
  byparrUrl: (env.BYPARR_URL ?? "").replace(/\/+$/, ""),
  schedule: env.SCHEDULE ?? "0 9 * * *",
  scrapeOnStart: env.SCRAPE_ON_START !== "false",
  /** Set to true only behind a reverse proxy that sets X-Forwarded-For itself. */
  trustProxy: env.TRUST_PROXY === "true",
  vapidSubject: env.VAPID_SUBJECT ?? "https://github.com",
};

export const TZ = "Europe/Lisbon";

/** Current Lisbon wall time as "YYYY-MM-DDTHH:mm". */
export function lisbonNow(at = new Date()): string {
  return at.toLocaleString("sv-SE", { timeZone: TZ }).slice(0, 16).replace(" ", "T");
}
