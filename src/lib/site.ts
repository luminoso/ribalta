import type { SiteInfo } from "@shared/types";

/** The server writes this installation's name into the page. The dev server does not. */
export const SITE: SiteInfo = JSON.parse(
  document.querySelector<HTMLMetaElement>('meta[name="site"]')?.content ||
    '{"name":"Ribalta","area":"","owner":""}',
) as SiteInfo;
