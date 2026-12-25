import type { Run, SourceRow } from "@shared/types";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";

export const sourcesQuery = queryOptions({
  queryKey: ["admin", "sources"],
  queryFn: () => api<SourceRow[]>("/admin/sources"),
  refetchInterval: 15_000,
});

export const runsQuery = (source?: string) =>
  queryOptions({
    queryKey: ["admin", "runs", source ?? "all"],
    queryFn: () =>
      api<Run[]>(`/admin/runs${source ? `?source=${encodeURIComponent(source)}` : ""}`),
    // Quick while something is happening, slow otherwise.
    refetchInterval: (q) => (q.state.data?.[0]?.status === "running" ? 2_000 : 30_000),
  });

/** English, for the admin area. */
export function when(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return stamp(iso);
}

let timeZone = "Europe/Lisbon";
/** The admin area shows the server's time, which TZ sets. */
export const setTimeZone = (zone: string) => {
  timeZone = zone;
};

export const stamp = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });

export const seconds = (ms: number) =>
  ms < 60_000
    ? `${(ms / 1000).toFixed(1)} s`
    : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;

export const usd = (n: number) => `$${n < 0.01 ? n.toFixed(5) : n.toFixed(3)}`;
