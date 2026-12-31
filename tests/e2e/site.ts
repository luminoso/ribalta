import { serve } from "@hono/node-server";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../server/app.ts";
import { createSession } from "../../server/auth.ts";
import { openDb } from "../../server/db.ts";
import { config } from "../../server/env.ts";
import { saveAiSettings } from "../../server/scrape/ai.ts";
import { seed } from "./seed.ts";

export const PASSWORD = "only for the tests";

/**
 * The built site on a free port with a database of its own, so tests never share data. Nothing it
 * does leaves this computer, and nothing of the person who runs it gets in.
 */
export async function startSite({ seeded = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "ribalta-e2e-"));
  delete process.env.OPENROUTER_API_KEY;
  Object.assign(config, {
    dataDir: dir,
    backupDir: dir,
    adminPassword: PASSWORD,
    passwordLogin: true,
    signInPauseMs: 0,
    publicUrl: "",
    oidc: null,
    byparrUrl: "",
    trustProxy: false,
    describe: false,
    goatcounter: "",
  });
  const db = openDb(":memory:");
  if (seeded) seed(db);
  const app = createApp(db);
  const { promise, resolve } = Promise.withResolvers<AddressInfo>();
  const server = serve(
    {
      port: 0,
      fetch: (request, env) =>
        new URL(request.url).pathname === "/model-service/models"
          ? Response.json({ data: [{ id: "made-up-small" }, { id: "made-up-large" }] })
          : app.fetch(request, env),
    },
    resolve,
  );
  const url = `http://localhost:${(await promise).port}`;
  // The AI page asks for a list of models. By default that is OpenRouter's.
  saveAiSettings(db, {
    provider: "compatible",
    baseUrl: `${url}/model-service`,
    model: "made-up-small",
    describe: true,
  });
  createSession(db, "password", "admin", {
    ip: "10.0.0.7",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1",
  });
  return {
    db,
    url,
    /** For a browser that is signed in to the admin area. */
    cookie: {
      name: "admin_session",
      value: createSession(db, "password", "admin").value,
      url: `${url}/api/admin`,
    },
    async close() {
      if ("closeAllConnections" in server) server.closeAllConnections();
      await new Promise((done) => server.close(done));
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
