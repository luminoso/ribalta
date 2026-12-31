import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/** Every page is checked at both sizes in both themes. */
export const VIEWS = (["light", "dark"] as const).flatMap((colorScheme) => [
  { name: `phone-${colorScheme}`, colorScheme, viewport: { width: 375, height: 812 } },
  { name: `desktop-${colorScheme}`, colorScheme, viewport: { width: 1280, height: 800 } },
]);

/** Starts to collect what goes wrong on a page. Call it before the page opens. */
export function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`uncaught error: ${error.message}`));
  page.on("console", (message) => {
    // The browser's own line about a failed request; the response below says which one it was.
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
      problems.push(`console error: ${message.text()}`);
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.url()}`);
  });
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "localhost" && !request.url().startsWith("data:")) {
      problems.push(`asks another site: ${request.url()}`);
    }
  });
  return problems;
}

/** What a page measures, it draws again. With many pages open at once that takes a few frames. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate(async () => {
    for (let n = 0; n < 5; n++) await new Promise((done) => requestAnimationFrame(done));
  });
}

/** What a machine can tell is wrong with the page as it looks now. */
export async function inspect(page: Page): Promise<string[]> {
  const problems: string[] = [];
  const wide = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    return [...document.querySelectorAll("body *")]
      .filter((element) => element.getBoundingClientRect().right > width + 1)
      .slice(0, 3)
      .map((element) => element.outerHTML.slice(0, 120));
  });
  if (wide.length > 0) problems.push(`wider than the screen: ${wide.join(" | ")}`);
  const headings = await page.locator("h1:visible").count();
  if (headings !== 1) problems.push(`${headings} h1 headings, where a page has one`);
  const { violations } = await new AxeBuilder({ page })
    // Off by default. Who controls the browser by voice says the words they see.
    .options({ rules: { "label-content-name-mismatch": { enabled: true } } })
    .analyze();
  for (const { id, help, nodes } of violations) {
    const where = nodes.slice(0, 3).map((node) => node.html.slice(0, 160));
    problems.push(`accessibility, ${id}: ${help}: ${where.join(" | ")}`);
  }
  return problems;
}
