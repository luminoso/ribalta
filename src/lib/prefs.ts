import type { Lang } from "@shared/i18n";
import type { Search } from "./events";

/** Kept in one first-party cookie: only what the reader chose, nothing that identifies them. */
export interface Prefs {
  theme?: "light" | "dark";
  lang?: Lang;
  search?: Search;
  /** The filters the reader asked to be notified about. */
  push?: { categories: string[]; cities: string[]; venues: string[] };
}

export function readPrefs(): Prefs {
  try {
    const cookie = document.cookie.split("; ").find((c) => c.startsWith("prefs="));
    return cookie ? (JSON.parse(decodeURIComponent(cookie.slice(6))) as Prefs) : {};
  } catch {
    return {};
  }
}

export function savePrefs(change: Partial<Prefs>): void {
  const value = encodeURIComponent(JSON.stringify({ ...readPrefs(), ...change }));
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `prefs=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}
