import { readFileSync } from "node:fs";
import { newPassword } from "./auth.ts";
import { restore } from "./backup.ts";
import { openDataDb } from "./db.ts";
import { config } from "./env.ts";
import { importState } from "./import-state.ts";
import { startRun } from "./scrape/run.ts";

const [command, arg] = process.argv.slice(2);
// Before anything opens the database it replaces.
if (command === "restore" && arg) {
  const kept = restore(arg, config.dataDir);
  console.log(`Restored ${arg}${kept ? `. The previous database is now ${kept}` : ""}`);
  process.exit(0);
}
const db = openDataDb();
if (command === "scrape") {
  if (arg && !db.prepare("SELECT 1 FROM sources WHERE id = ?").get(arg)) {
    const ids = db.prepare("SELECT id FROM sources").all() as { id: string }[];
    throw new Error(`No source "${arg}". There are: ${ids.map((s) => s.id).join(", ")}`);
  }
  await startRun(db, "cli", arg)!.done;
} else if (command === "reset-password") {
  if (config.adminPassword) {
    console.error(
      "The password is set by ADMIN_PASSWORD. Change it there and recreate the container",
    );
    process.exitCode = 1;
  } else {
    console.log(`New admin password: ${newPassword(db)}`);
    if (!config.passwordLogin) console.log("PASSWORD_LOGIN is false, so it does not work yet");
  }
} else if (command === "import-state" && arg) {
  const { matched, total } = importState(db, readFileSync(arg, "utf8"));
  console.log(`${matched} of ${total} entries matched an event and kept their first-seen date`);
} else {
  console.error(
    "usage: npm run scrape [-- source-id]\n       npm run import-state -- <file>\n       node server/cli.ts restore <backup> (with the server stopped)\n       node server/cli.ts reset-password",
  );
  process.exitCode = 1;
}
db.close();
