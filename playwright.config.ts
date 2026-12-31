import { defineConfig, devices } from "@playwright/test";

// The tests start the site themselves (tests/e2e/site.ts), from the build in dist/.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: true,
  // A test that passes on the second try is broken, so there is no second try.
  retries: 0,
  timeout: 20_000,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    locale: "en-GB",
    trace: "retain-on-failure",
    contextOptions: { reducedMotion: "reduce" },
  },
});
