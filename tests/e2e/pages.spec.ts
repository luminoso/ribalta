import { expect } from "@playwright/test";
import { inspect, settle, VIEWS, watch } from "./inspect.ts";
import { allPages } from "./pages.ts";
import { test } from "./test.ts";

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
