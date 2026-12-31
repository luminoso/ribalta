import { test as base } from "@playwright/test";
import { startSite } from "./site.ts";

type Site = Awaited<ReturnType<typeof startSite>>;

/** Playwright's test, where each test has its own site. `seeded: false` starts it empty. */
export const test = base.extend<{ seeded: boolean; signedIn: boolean; site: Site }>({
  seeded: [true, { option: true }],
  signedIn: [false, { option: true }],
  site: async ({ seeded }, use) => {
    const site = await startSite({ seeded });
    await use(site);
    await site.close();
  },
  baseURL: async ({ site }, use) => {
    await use(site.url);
  },
  context: async ({ context, site, signedIn }, use) => {
    if (signedIn) await context.addCookies([site.cookie]);
    await use(context);
  },
});
