// Opens a fresh container in a real browser, as a reader and as the admin.
//   smoke.mjs <container> <address>
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";

const [container, address] = process.argv.slice(2);
const logs = spawnSync("docker", ["logs", container], { encoding: "utf8" });
const password = /Admin password: (\S+)/.exec(logs.stdout + logs.stderr)?.[1];
assert.ok(password, "the log shows the admin password");

const start = `${new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)}T21:30`;
const insert = `
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync("/config/events.db");
  db.prepare("INSERT INTO events (id, key, title, venue, city, category, description, url, status, sessions, last_date, listed_dates, first_seen) VALUES (1, 'smoke', 'Concerto de teste', 'Sala', 'Aveiro', 'music', 'Um concerto.', 'https://example.org', 'on_sale', ?, ?, '[]', ?)")
    .run('[{"start":"${start}"}]', "${start.slice(0, 10)}", "2026-01-01");
  db.exec("INSERT INTO event_sources (event_id, source_id) SELECT 1, id FROM sources LIMIT 1");`;
execFileSync("docker", ["exec", container, "node", "-e", insert]);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ locale: "en-GB" });
page.setDefaultTimeout(15_000);
const errors = [];
page.on("pageerror", (e) => errors.push(`${page.url()}: ${e.message}`));
page.on("response", (r) => {
  if (r.status() >= 500) errors.push(`${r.url()}: ${r.status()}`);
});

await page.goto(address);
await page.getByText("Concerto de teste").first().click();
await page.getByRole("dialog").getByText("Um concerto.").first().waitFor();
await page.goto(`${address}/?view=table`);
await page.getByRole("table").getByText("Concerto de teste").first().waitFor();
for (const path of ["/added", "/status"]) {
  await page.goto(address + path);
  await page.getByRole("heading", { level: 1 }).first().waitFor();
}

await page.goto(`${address}/admin`);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: /Sign in/ }).click();
await page.getByRole("button", { name: "Sign out" }).waitFor();
for (const [path, heading] of [
  ["/admin", "Overview"],
  ["/admin/sources", "Sources"],
  ["/admin/runs", "Activity"],
  ["/admin/ai", "AI"],
  ["/admin/settings", "Settings"],
]) {
  await page.goto(address + path);
  await page.getByRole("heading", { name: heading, level: 1 }).waitFor();
}
await browser.close();
assert.deepEqual(errors, []);
console.log("the site and the admin area work");
