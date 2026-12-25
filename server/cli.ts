import { readFileSync } from "node:fs";
import { openDataDb } from "./db.ts";
import { importState } from "./import-state.ts";
import { startRun } from "./scrape/run.ts";

const [command, arg] = process.argv.slice(2);
const db = openDataDb();
if (command === "scrape") {
  await startRun(db, "cli", arg)!.done;
} else if (command === "import-state" && arg) {
  const { matched, total } = importState(db, readFileSync(arg, "utf8"));
  console.log(`${matched} of ${total} entries matched an event and kept their first-seen date`);
} else {
  console.error("usage: npm run scrape [-- source-id]\n       npm run import-state -- <file>");
  process.exitCode = 1;
}
db.close();
