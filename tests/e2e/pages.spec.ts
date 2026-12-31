import { expect } from "@playwright/test";
import { inspect, settle, VIEWS, watch } from "./inspect.ts";
import { allPages } from "./pages.ts";
import { test } from "./test.ts";

test.describe("a very narrow screen", () => {
  test.use({ signedIn: true, viewport: { width: 320, height: 640 } });
  test("no page is wider than it", async ({ context }) => {
    await Promise.all(
      allPages().map(async (path) => {
        const page = await context.newPage();
        await page.goto(path);
        await settle(page);
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(width, path).toBe(320);
      }),
    );
  });
});

for (const { name, ...view } of VIEWS) {
  test.describe(name, () => {
    test.use(view);
    for (const path of allPages()) {
      test.describe(() => {
        test.use({ signedIn: path.startsWith("/admin") });
        test(`${path} has no problem a machine can see`, async ({ page }) => {
          const problems = watch(page);
          await page.goto(path);
          await settle(page);
          problems.push(...(await inspect(page)));
          expect(problems).toEqual([]);
        });
      });
    }
    test("the sign-in page has no problem a machine can see", async ({ page }) => {
      const problems = watch(page);
      await page.goto("/admin", { waitUntil: "networkidle" });
      await expect(page.getByLabel("Password")).toBeVisible();
      problems.push(...(await inspect(page)));
      expect(problems).toEqual([]);
    });
  });
}
