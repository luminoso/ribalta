// Photographs pages so that you can see your work, and reports what a program can tell is wrong.
//   npm run look -- / /admin/sources     pages with made-up events, at two sizes in both themes
//   npm run look -- / --empty            without events
//   npm run look -- / --click "Filters"  after pressing a button; repeat it for more, in order
import { chromium } from "@playwright/test";
import { mkdirSync, rmSync } from "node:fs";
import { parseArgs } from "node:util";
import { build } from "vite";
import { inspect, settle, VIEWS, watch } from "../tests/e2e/inspect.ts";
import { startSite } from "../tests/e2e/site.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    empty: { type: "boolean", default: false },
    click: { type: "string", multiple: true, default: [] },
  },
});
const paths = positionals.length > 0 ? positionals : ["/"];

await build({ logLevel: "warn" });
rmSync(".look", { recursive: true, force: true });
mkdirSync(".look");
const site = await startSite({ seeded: !values.empty });
const browser = await chromium.launch();
const shots = paths.flatMap((path) => VIEWS.map((view) => ({ path, view })));
const found = await Promise.all(
  shots.map(async ({ path, view: { name, ...view } }) => {
    const context = await browser.newContext({
      ...view,
      baseURL: site.url,
      locale: "en-GB",
      // The end of an animation, and not a moment in the middle.
      reducedMotion: "reduce",
    });
    if (path.startsWith("/admin")) await context.addCookies([site.cookie]);
    const page = await context.newPage();
    const problems = watch(page);
    const notes: string[] = [];
    await page.goto(path);
    await settle(page);
    for (const button of values.click) {
      try {
        const visible = page.getByRole("button", { name: button }).filter({ visible: true });
        await visible.first().click({ timeout: 5000 });
      } catch {
        // Not always a mistake: some are only there on a phone.
        notes.push(`no button "${button}" to press at this size`);
      }
    }
    await settle(page);
    const file = `.look/${path.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "home"}-${name}.png`;
    // A panel covers the window, and a photograph of the whole page would show it cut off.
    await page.screenshot({ path: file, fullPage: values.click.length === 0 });
    problems.push(...(await inspect(page)));
    await context.close();
    return { file, problems, notes };
  }),
);
await browser.close();
await site.close();

for (const { file, problems, notes } of found) {
  const lines = [...problems.map((problem) => `PROBLEM ${problem}`), ...notes];
  console.log([file, ...lines.map((line) => `  ${line}`)].join("\n"));
}
console.log("\nOpen the images and compare them with DESIGN.md before you go on.");
if (found.some(({ problems }) => problems.length > 0)) process.exitCode = 1;
