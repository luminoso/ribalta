import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { z } from "zod";
import { messageOf } from "../../shared/errors.ts";
import { FetchMode, Parser } from "../../shared/schemas.ts";
import type { PreviewResult, RulesJob } from "../../shared/types.ts";
import { lisbonNow } from "../env.ts";
import { aiConfig, parseWithAi } from "../scrape/ai.ts";
import { fetchPage } from "../scrape/fetch.ts";
import { generateRules } from "../scrape/generate.ts";
import { Recipe, parseListing } from "../scrape/recipe.ts";
import { body, httpUrl, recorder, type Admin } from "./http.ts";
import { recipeText } from "./sources.ts";

const Snapshot = z.object({
  snapshot: z.string(),
  snapshot_at: z.string(),
  snapshot_via: z.string(),
});

/** Keeps the last ten. */
function dropOldest(kept: Map<string, unknown>): void {
  for (const key of [...kept.keys()].slice(0, -10)) kept.delete(key);
}

/** Trying out rules, and having AI write them. Nothing here is saved. */
export function ruleRoutes(db: DatabaseSync) {
  const admin = new Hono<Admin>();
  const changed = recorder(db);

  // Trying out rules must not hit the site on every keystroke, so pages are kept for a while.
  const pages = new Map<string, { html: string; via: string; at: string }>();
  const PageInput = z.object({
    sourceId: z.string().optional(),
    url: httpUrl,
    fetchMode: FetchMode,
  });
  const loadPage = async (from: z.infer<typeof PageInput>, refetch: boolean) => {
    let page = refetch ? undefined : pages.get(from.url);
    let cached = Boolean(page);
    if (!page && !refetch && from.sourceId) {
      const s = Snapshot.optional().parse(
        db
          .prepare(
            "SELECT snapshot, snapshot_at, snapshot_via FROM sources WHERE id = ? AND url = ? AND snapshot IS NOT NULL",
          )
          .get(from.sourceId, from.url),
      );
      if (s) {
        page = { html: s.snapshot, via: s.snapshot_via, at: s.snapshot_at };
        cached = true;
      }
    }
    if (!page) {
      const fetched = await fetchPage(from.url, from.fetchMode);
      page = { ...fetched, at: new Date().toISOString() };
    }
    pages.delete(from.url);
    pages.set(from.url, page);
    dropOldest(pages);
    return { ...page, cached };
  };
  const PreviewInput = PageInput.extend({
    parser: Parser,
    recipe: recipeText,
    aiHint: z.string().max(2000),
    refetch: z.boolean(),
  });
  admin.post("/preview", async (c) => {
    const { data, error } = await body(c, PreviewInput);
    if (!data) return c.json({ error }, 400);
    try {
      const page = await loadPage(data, data.refetch);
      const today = lisbonNow().slice(0, 10);
      const parsed =
        data.parser === "ai"
          ? await parseWithAi(db, page.html, data.url, data.aiHint, today)
          : {
              items: parseListing(
                page.html,
                Recipe.parse(JSON.parse(data.recipe)),
                data.url,
                today,
              ),
              cost: 0,
            };
      return c.json({
        via: page.via,
        fetchedAt: page.at,
        cached: page.cached,
        matched: parsed.items.length,
        cost: parsed.cost,
        items: parsed.items.map(
          ({ title, venue, category, sessions, status, price, url, excludedBy, problem }) => ({
            title,
            venue,
            category,
            sessions,
            status,
            price,
            url,
            excludedBy,
            problem,
          }),
        ),
      } satisfies PreviewResult);
    } catch (e) {
      return c.json({ error: messageOf(e) }, 422);
    }
  });

  // Writing rules takes a minute or more, longer than some proxies wait for an answer. So it runs
  // on its own and the page asks how it is going.
  const jobs = new Map<string, RulesJob>();
  admin.post("/rules", async (c) => {
    const { data, error } = await body(c, PageInput.extend({ notes: z.string().max(2000) }));
    if (!data) return c.json({ error }, 400);
    if (!aiConfig(db).ready) {
      return c.json({ error: "No AI model is set up. Choose one in AI settings" }, 409);
    }
    if ([...jobs.values()].some((j) => j.state === "working")) {
      return c.json({ error: "Rules are being written already. Wait for them to finish" }, 409);
    }
    const id = randomBytes(8).toString("hex");
    const report = (step: string) => jobs.set(id, { state: "working", step });
    report("Reading the page");
    dropOldest(jobs);
    void (async () => {
      try {
        const page = await loadPage(data, false);
        const today = lisbonNow().slice(0, 10);
        const result = await generateRules(db, data, page.html, today, report);
        jobs.set(id, { state: "done", result });
        const cost = result.cost > 0 ? `, $${result.cost.toFixed(3)}` : "";
        changed(c, "ai", `Had AI write rules for ${data.url} (${result.tries} questions${cost})`);
      } catch (e) {
        jobs.set(id, { state: "failed", error: messageOf(e) });
        changed(c, "ai", `Had AI write rules for ${data.url}, which failed`, true);
      }
    })();
    return c.json({ id }, 202);
  });
  admin.get("/rules/:id", (c) => {
    const job = jobs.get(c.req.param("id"));
    return job ? c.json(job) : c.json({ error: "That job is gone. Start again" }, 404);
  });
  return admin;
}
