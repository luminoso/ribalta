import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { z } from "zod";
import { messageOf } from "../../shared/errors.ts";
import { must } from "../../shared/must.ts";
import { FetchMode, Parser } from "../../shared/schemas.ts";
import type { SourceRow } from "../../shared/types.ts";
import { lisbonNow } from "../env.ts";
import { MAX_MISSES, sourceEvents } from "../events.ts";
import { Recipe, slug } from "../scrape/recipe.ts";
import { SourceRecord, findSource, isRunning } from "../scrape/run.ts";
import { DEFAULT_SOURCES } from "../sources.ts";
import { body, httpUrl, recorder, type Admin } from "./http.ts";
import { RunSourceRow } from "./runs.ts";

export const recipeText = z
  .string()
  .max(20_000)
  .transform((text, ctx) => {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (e) {
      ctx.addIssue({
        code: "custom",
        message: `The rules are not valid JSON: ${messageOf(e)}`,
      });
      return z.NEVER;
    }
    const parsed = Recipe.safeParse(json);
    if (parsed.success) return text;
    const [issue] = parsed.error.issues;
    ctx.addIssue({
      code: "custom",
      message: `Rules: ${issue?.path.join(".") || "root"} ${issue?.message ?? "is wrong"}`,
    });
    return z.NEVER;
  });
const SourceInput = z.object({
  name: z.string().trim().min(1, "Give the source a name").max(120),
  url: httpUrl,
  fetchMode: FetchMode,
  parser: Parser,
  recipe: recipeText,
  aiHint: z.string().max(2000),
});

/** "Edited Ticketline: name, rules", or null when nothing changed. */
function describeEdits(before: SourceRecord, after: z.infer<typeof SourceInput>): string | null {
  const edits = [
    after.name !== before.name && `name to ${after.name}`,
    after.url !== before.url && `address to ${after.url}`,
    after.fetchMode !== before.fetch_mode && `fetch to ${after.fetchMode}`,
    after.parser !== before.parser && `reads with ${after.parser === "ai" ? "AI" : "rules"}`,
    after.recipe !== before.recipe && "rules",
    after.aiHint !== before.ai_hint && "notes for the AI",
  ].filter(Boolean);
  return edits.length ? `Edited ${before.name}: ${edits.join(", ")}` : null;
}

const LastChange = z.object({ at: z.string().nullable() });
const Tracked = z.object({ tracked: z.number(), upcoming: z.number() });

export function sourceRoutes(db: DatabaseSync) {
  const admin = new Hono<Admin>();
  const changed = recorder(db);

  const toSource = (s: SourceRecord): SourceRow => {
    const today = lisbonNow().slice(0, 10);
    const counts = Tracked.parse(
      db
        .prepare(
          `SELECT count(*) AS tracked, count(*) FILTER (WHERE e.last_date >= ? AND es.misses < ?) AS upcoming
         FROM event_sources es JOIN events e ON e.id = es.event_id WHERE es.source_id = ?`,
        )
        .get(today, MAX_MISSES, s.id),
    );
    const runs = z
      .array(RunSourceRow)
      .parse(
        db
          .prepare("SELECT * FROM run_sources WHERE source_id = ? ORDER BY run_id DESC LIMIT 20")
          .all(s.id),
      );
    const change = LastChange.parse(
      db
        .prepare(
          "SELECT max(started_at) AS at FROM run_sources WHERE source_id = ? AND change_count > 0",
        )
        .get(s.id),
    );
    return {
      id: s.id,
      name: s.name,
      url: s.url,
      enabled: s.enabled === 1,
      fetchMode: s.fetch_mode,
      parser: s.parser,
      recipe: s.recipe,
      aiHint: s.ai_hint,
      hasDefault: DEFAULT_SOURCES.some((d) => d.id === s.id),
      ...counts,
      lastRun: runs[0] ?? null,
      lastChange: change.at,
      history: runs.map(({ runId, listed, ok }) => ({ runId, listed, ok })).reverse(),
    };
  };

  admin.get("/sources", (c) =>
    c.json(
      z
        .array(SourceRecord)
        .parse(db.prepare("SELECT * FROM sources ORDER BY position, id").all())
        .map(toSource),
    ),
  );
  admin.get("/sources/:id", (c) => {
    const source = findSource(db, c.req.param("id"));
    return source ? c.json(toSource(source)) : c.json({ error: "No such source" }, 404);
  });
  admin.get("/sources/:id/events", (c) => {
    const source = findSource(db, c.req.param("id"));
    return source ? c.json(sourceEvents(db, source)) : c.json({ error: "No such source" }, 404);
  });
  admin.get("/sources/:id/default", (c) => {
    const source = DEFAULT_SOURCES.find((d) => d.id === c.req.param("id"));
    return source
      ? c.json({ recipe: JSON.stringify(source.recipe, null, 2) })
      : c.json({ error: "This source has no built-in rules" }, 404);
  });
  admin.post("/sources", async (c) => {
    const { data, error } = await body(c, SourceInput);
    if (!data) return c.json({ error }, 400);
    const base = slug(data.name).slice(0, 60) || "source";
    let id = base;
    for (let n = 2; findSource(db, id); n++) id = `${base}-${n}`;
    db.prepare(
      `INSERT INTO sources (id, name, url, enabled, fetch_mode, parser, recipe, ai_hint, position)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM sources))`,
    ).run(id, data.name, data.url, data.fetchMode, data.parser, data.recipe, data.aiHint);
    changed(c, "source", `Added the source ${data.name} (${data.url})`);
    return c.json(toSource(must(findSource(db, id), `source ${id}`)), 201);
  });
  admin.put("/sources/:id", async (c) => {
    const id = c.req.param("id");
    const before = findSource(db, id);
    if (!before) return c.json({ error: "No such source" }, 404);
    const { data, error } = await body(c, SourceInput);
    if (!data) return c.json({ error }, 400);
    // Either change gives every event a new key, so the next reading starts from a new baseline.
    const keyRule = (recipe: string) => JSON.stringify(Recipe.parse(JSON.parse(recipe)).key);
    const newKeys =
      data.parser !== before.parser || keyRule(data.recipe) !== keyRule(before.recipe);
    db.prepare(
      `UPDATE sources SET name = ?, url = ?, fetch_mode = ?, parser = ?, recipe = ?, ai_hint = ?,
         baselined = CASE WHEN ? THEN 0 ELSE baselined END
       WHERE id = ?`,
    ).run(
      data.name,
      data.url,
      data.fetchMode,
      data.parser,
      data.recipe,
      data.aiHint,
      newKeys ? 1 : 0,
      id,
    );
    const edits = describeEdits(before, data);
    if (edits) changed(c, "source", edits);
    return c.json(toSource(must(findSource(db, id), `source ${id}`)));
  });
  // Apart from the rest, so that neither can undo the other with what a page still remembers.
  admin.put("/sources/:id/enabled", async (c) => {
    const source = findSource(db, c.req.param("id"));
    if (!source) return c.json({ error: "No such source" }, 404);
    const { data, error } = await body(c, z.object({ enabled: z.boolean() }));
    if (!data) return c.json({ error }, 400);
    const { changes } = db
      .prepare("UPDATE sources SET enabled = ?1 WHERE id = ?2 AND enabled <> ?1")
      .run(data.enabled ? 1 : 0, source.id);
    if (changes) changed(c, "source", `Turned ${data.enabled ? "on" : "off"} ${source.name}`);
    return c.json({ ok: true });
  });
  admin.delete("/sources/:id", (c) => {
    if (isRunning()) return c.json({ error: "Wait for the current reading to finish" }, 409);
    const source = findSource(db, c.req.param("id"));
    if (!source) return c.json({ error: "No such source" }, 404);
    db.prepare("DELETE FROM sources WHERE id = ?").run(source.id);
    changed(c, "source", `Deleted the source ${source.name} (${source.url})`);
    return c.json({ ok: true });
  });
  return admin;
}
