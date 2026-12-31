import { expect } from "@playwright/test";
import { endAllSessions, sessions } from "../../server/auth.ts";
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
