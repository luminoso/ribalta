import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import type { AdminSession } from "../../shared/types.ts";
import { endAllSessions, endSession, sessions } from "../auth.ts";
import { config } from "../env.ts";
import { recorder, type Admin } from "./http.ts";

export function sessionRoutes(db: DatabaseSync) {
  const admin = new Hono<Admin>();
  const changed = recorder(db);

  admin.get("/sessions", (c) =>
    c.json(
      sessions(db).map(({ id, who, method, device, ip, at, until }): AdminSession => ({
        id,
        who,
        provider: method === "oidc" ? (config.oidc?.name ?? null) : null,
        device,
        ip,
        at,
        until,
        current: id === c.get("session"),
      })),
    ),
  );
  admin.delete("/sessions", (c) => {
    const n = sessions(db).length;
    endAllSessions(db);
    changed(c, "sign-in", `Signed out everywhere: ${n} ${n === 1 ? "session" : "sessions"}`);
    return c.json({ ok: true });
  });
  admin.delete("/sessions/:id", (c) => {
    const session = sessions(db).find((s) => s.id === c.req.param("id"));
    if (!session) return c.json({ error: "That session has already ended" }, 404);
    endSession(db, session.id);
    changed(c, "sign-in", `Signed out ${session.who}, ${session.device}, ${session.ip}`);
    return c.json({ ok: true });
  });
  return admin;
}
