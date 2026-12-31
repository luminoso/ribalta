import { expect } from "@playwright/test";
import { createSession, endAllSessions, sessions } from "../../server/auth.ts";
import { inspect } from "./inspect.ts";
import { PASSWORD } from "./site.ts";
import { test } from "./test.ts";

test("a reader filters the list, and the address and the next visit keep it", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Search events").pressSequentially("fado", { delay: 90 });
  const found = page.getByRole("search").getByText("1 event", { exact: true });
  await expect(found).toBeVisible();
  await expect(page).toHaveURL(/\?q=fado$/);
  await expect(page.getByText("Fado & Outras Coisas").first()).toBeVisible();
  await expect(page.getByText("Aveiro em Fotografias")).toHaveCount(0);

  await page.goto("/");
  await expect(page).toHaveURL(/\?q=fado$/);
  await expect(page.getByLabel("Search events")).toHaveValue("fado");

  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByLabel("Search events")).toHaveValue("");
  await expect(page.getByText("Aveiro em Fotografias").first()).toBeVisible();

  await page.getByRole("button", { name: "City" }).click();
  await page.getByRole("checkbox", { name: "Ílhavo" }).click();
  await expect(found).toBeVisible();
});

test("a reader opens an event and closes it again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Fado & Outras Coisas" }).first().click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Fado & Outras Coisas" })).toBeVisible();
  await expect(panel).toContainText("Um concerto de fado que não existe.");
  await expect(panel).toContainText("from €12.50");
  await expect(page).toHaveURL(/\?event=1$/);
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test("closing an event leaves no extra step back, and a link to one stays on the site", async ({
  page,
}) => {
  await page.goto("/about");
  await page.getByRole("contentinfo").getByRole("link", { name: "Source status" }).click();
  await page.goto("/");
  const title = page.getByRole("link", { name: "Fado & Outras Coisas" }).first();
  await title.click();
  const panel = page.getByRole("dialog");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/status$/);

  await page.goto("/?event=1");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(title).toBeVisible();
});

test("the filter menus have a name", async ({ page }) => {
  await page.goto("/");
  for (const [button, name] of [
    ["Category", "Category"],
    ["Any date", "Dates"],
    ["Show", "Show"],
  ] as const) {
    await page.getByRole("button", { name: button, exact: true }).click();
    await expect(page.getByRole("dialog", { name, exact: true })).toBeVisible();
    expect(await inspect(page)).toEqual([]);
    await page.keyboard.press("Escape");
  }
});

test("a language in the address is still there after a filter and a reload", async ({ page }) => {
  await page.goto("/?lang=pt");
  await page.getByLabel("Procurar eventos").fill("fado");
  await expect(page).toHaveURL(/\?q=fado$/);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
});

test("an older browser shows the pages, and a page that fails says so", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(Map, "groupBy"));
  for (const path of ["/", "/added"]) {
    await page.goto(path);
    await expect(page.getByText("Fado & Outras Coisas").first()).toBeVisible();
  }
  await page.route("**/api/events", (route) => route.fulfill({ json: { events: [{}] } }));
  await page.goto("/added?lang=pt");
  await expect(page.getByText("Não foi possível mostrar esta página")).toBeVisible();
  expect(await inspect(page)).toEqual([]);
});

test("the keyboard's place on the ribbon can be seen", async ({ page }) => {
  await page.goto("/");
  const ribbon = page.getByRole("slider");
  await expect(ribbon).toBeVisible();
  const before = await ribbon.screenshot();
  await page.keyboard.press("Tab");
  while (!(await ribbon.evaluate((el) => el === document.activeElement))) {
    await page.keyboard.press("Tab");
  }
  expect((await ribbon.screenshot()).equals(before)).toBe(false);
});

test("a reader switches the language, and the site remembers it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "PT, mudar para português" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(page.getByLabel("Procurar eventos")).toBeVisible();
  await page.goto("/about");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await page.getByRole("button", { name: "EN, switch to English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test.describe("without events", () => {
  test.use({ seeded: false });
  test("the list says it is empty", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "No events yet" })).toBeVisible();
    expect(await inspect(page)).toEqual([]);
    await page.goto("/added");
    await expect(page.getByText("No events yet.")).toBeVisible();
  });
});

test("when the events cannot be loaded, the page says so and can try again", async ({ page }) => {
  await page.route("**/api/events", (route) =>
    route.fulfill({ status: 400, json: { error: "Failed on purpose" } }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "The events could not be loaded" })).toBeVisible();
  expect(await inspect(page)).toEqual([]);
  await page.unroute("**/api/events");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Aveiro em Fotografias").first()).toBeVisible();
});

test.describe("signed in", () => {
  test.use({ signedIn: true });
  test("a warning about an event links to its page", async ({ page }) => {
    await page.goto("/admin/sources/bol_agueda");
    await page.locator("summary").first().click();
    const warning = page.getByRole("listitem").filter({ hasText: "No details for" }).first();
    await expect(warning).toHaveText(/fetch failed\. Open its page$/);
    await expect(warning.getByRole("link", { name: "Open its page" })).toHaveAttribute(
      "href",
      "https://example.org/evento",
    );
    expect(await inspect(page)).toEqual([]);
  });

  test("an admin signs out one browser, and then all of them", async ({ page, site }) => {
    await page.goto("/admin");
    await page.getByRole("link", { name: "Signed in as admin" }).click();
    await expect(page.getByText("You are signed in as admin, with the password.")).toBeVisible();
    const rows = page.getByRole("main").getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await page.getByRole("button", { name: /^Sign out Safari on iPhone/ }).click();
    await expect(rows).toHaveCount(1);
    await page.getByRole("button", { name: "Sign out everywhere" }).click();
    await expect(page.getByLabel("Password")).toBeVisible();
    expect(sessions(site.db)).toEqual([]);
  });

  test("a browser that was signed out elsewhere asks to sign in", async ({ page, site }) => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
    endAllSessions(site.db);
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByLabel("Password")).toBeVisible();

    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: /Sign in/ }).click();
    const save = page.getByRole("button", { name: "Save" }).first();
    await expect(save).toBeVisible();
    endAllSessions(site.db);
    await save.click();
    await expect(page.getByLabel("Password")).toBeVisible();
  });

  test("what an admin had typed is still there after signing in again", async ({
    page,
    site,
    context,
  }) => {
    await page.goto("/admin/sources/teatroaveirense");
    const name = page.getByLabel("Name", { exact: true });
    await name.fill("Another name");
    endAllSessions(site.db);
    await page.getByRole("button", { name: "Save" }).click();
    await page.getByLabel("Password").fill(PASSWORD);
    await expect(name).toBeHidden();
    expect(await inspect(page)).toEqual([]);
    await page.getByRole("button", { name: /Sign in/ }).click();
    await expect(name).toHaveValue("Another name");

    // Through a provider, which would take this page away, it happens in another tab.
    await page.route("**/api/admin/session", async (route) => {
      const response = await route.fetch();
      const session = (await response.json()) as object;
      await route.fulfill({ response, json: { ...session, provider: "Authelia" } });
    });
    endAllSessions(site.db);
    await page.getByRole("button", { name: "Save" }).click();
    const provider = page.getByRole("link", { name: "Sign in with Authelia in a new tab" });
    await expect(provider).toHaveAttribute("target", "_blank");
    const { value } = createSession(site.db, "password", "admin");
    await context.clearCookies();
    await context.addCookies([{ ...site.cookie, value }]);
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(name).toHaveValue("Another name");
    await expect(provider).toHaveCount(0);
    await expect(name).toBeVisible();
  });

  test("a source that cannot be read again stays open", async ({ page }) => {
    await page.goto("/admin/sources/teatroaveirense");
    const name = page.getByLabel("Name", { exact: true });
    await name.fill("Another name");
    await page.route("**/api/admin/runs", (route) => route.fulfill({ json: [] }));
    await page.route("**/api/admin/sources/teatroaveirense", (route) =>
      route.fulfill({ status: 400, json: { error: "Failed on purpose" } }),
    );
    const failed = page.waitForResponse("**/api/admin/sources/teatroaveirense");
    await page.getByRole("button", { name: "Read now" }).click();
    await failed;
    await expect(name).toHaveValue("Another name");
  });

  test("the question before deleting can be read in the dark", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/admin/sources/teatroaveirense");
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await inspect(page)).toEqual([]);
  });
});

test("an admin signs in and out, and is told when that fails", async ({ page }) => {
  await page.goto("/admin");
  await page.getByLabel("Password").fill("a wrong one");
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByRole("alert").getByText("Wrong password")).toBeVisible();
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.route("**/api/admin/logout", (route) => route.abort());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("You are still signed in.")).toBeVisible();
  await page.unroute("**/api/admin/logout");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
});
