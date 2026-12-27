import { useEffect } from "react";
import { api } from "./api";

/** Where GoatCounter takes page views, or empty when this installation has none. */
export const GOATCOUNTER =
  document.querySelector<HTMLMetaElement>('meta[name="goatcounter"]')?.content ?? "";

// Only the first page was reached from another site. Going from page to page is not a new visit.
let referrer = document.referrer;

/**
 * Counts one view of a public page. Call it after usePageTitle, which sets the title it sends.
 * GoatCounter's own script is not used: it would run with the same rights as the admin area.
 */
export function useVisit(): void {
  useEffect(() => {
    void api("/visit", "POST").catch(() => {});
    if (!GOATCOUNTER) return;
    // Without the query: it has the reader's filters and search words.
    const view = new URLSearchParams({
      p: location.pathname,
      t: document.title,
      r: referrer,
      s: `${screen.width},${screen.height},${devicePixelRatio}`,
    });
    // GoatCounter's number for a browser that is driven by a program.
    if (navigator.webdriver) view.set("b", "153");
    referrer = "";
    navigator.sendBeacon(`${GOATCOUNTER}?${view}`);
  }, []);
}
