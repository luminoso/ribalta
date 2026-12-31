import { must } from "../shared/must.ts";
import { newPassword } from "./auth.ts";
import { restore } from "./backup.ts";
import { openDataDb } from "./db.ts";
import { config } from "./env.ts";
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
    const ids = db
      .prepare("SELECT id FROM sources")
      .all()
      .map((s) => String(s.id));
    throw new Error(`No source "${arg}". There are: ${ids.join(", ")}`);
  }
  const run = must(startRun(db, "cli", arg), "a reading, because one is in progress");
  await run.done;
  console.log("Read. Now looking up what the events are about. Stopping here loses nothing");
  await run.described;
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
} else {
  console.error(
    "usage: npm run scrape [-- source-id]\n       node server/cli.ts restore <backup> (with the server stopped)\n       node server/cli.ts reset-password",
  );
  process.exitCode = 1;
}
db.close();
