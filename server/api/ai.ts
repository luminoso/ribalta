import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { z } from "zod";
import { messageOf } from "../../shared/errors.ts";
import { AiProvider } from "../../shared/schemas.ts";
import { describeEvents } from "../describe.ts";
import { PROVIDERS } from "../providers.ts";
import { aiConfig, listModels, publicAiSettings, saveAiSettings, testModel } from "../scrape/ai.ts";
import { body, httpUrl, recorder, type Admin } from "./http.ts";

const AiDraft = z.object({
  provider: AiProvider,
  baseUrl: z.union([httpUrl, z.literal("")]),
  model: z.string().trim().max(200),
  apiKey: z.string().trim().max(500).optional(),
});

export function aiRoutes(db: DatabaseSync) {
  const admin = new Hono<Admin>();
  const changed = recorder(db);

  admin.get("/ai", (c) => c.json(publicAiSettings(db)));
  admin.put("/ai", async (c) => {
    const { data, error } = await body(c, AiDraft.extend({ describe: z.boolean() }));
    if (!data) return c.json({ error }, 400);
    const before = aiConfig(db);
    saveAiSettings(db, data);
    const after = aiConfig(db);
    const edits = [
      after.provider !== before.provider && `provider to ${PROVIDERS[after.provider].name}`,
      after.baseUrl !== before.baseUrl && `address to ${after.baseUrl || "none"}`,
      after.model !== before.model && `model to ${after.model || "none"}`,
      after.describe !== before.describe && `descriptions ${after.describe ? "on" : "off"}`,
      data.apiKey !== undefined && "API key",
    ].filter(Boolean);
    if (edits.length) changed(c, "ai", `Changed the AI settings: ${edits.join(", ")}`);
    // Not awaited: with a new model every event is described again, which takes minutes.
    void describeEvents(db);
    return c.json(publicAiSettings(db));
  });
  admin.post("/ai/test", async (c) => {
    const { data, error } = await body(c, AiDraft);
    if (!data) return c.json({ error }, 400);
    const name = `${data.model || "no model"} at ${PROVIDERS[data.provider].name}`;
    try {
      const result = await testModel(db, data);
      const verdict = result.correct ? "it works" : "it misread a simple date";
      changed(c, "ai", `Tested ${name}: ${verdict}`, !result.correct);
      return c.json(result);
    } catch (e) {
      changed(c, "ai", `Tested ${name}: ${messageOf(e)}`, true);
      return c.json({ error: messageOf(e) }, 422);
    }
  });
  admin.get("/ai/models", async (c) => {
    const provider = AiProvider.safeParse(c.req.query("provider"));
    if (!provider.success) return c.json({ error: "No such provider" }, 400);
    try {
      return c.json(await listModels(db, provider.data));
    } catch (e) {
      return c.json({ error: `Could not load the model list. ${messageOf(e)}` }, 502);
    }
  });
  return admin;
}
