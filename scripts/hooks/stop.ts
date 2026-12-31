// Before an agent ends its turn: the fast checks must pass, and a change to the pages must have been
// looked at. Exit code 2 hands the reason back and the agent goes on.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { json } from "node:stream/consumers";
import { z } from "zod";

const { stop_hook_active: again } = z
  .object({ stop_hook_active: z.boolean().default(false) })
  .parse(await json(process.stdin));

const git = spawnSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], {
  encoding: "utf8",
});
// Changes that no check looks at, such as a picture left in the folder, start nothing.
const changed = git.stdout
  .split("\0")
  .map((line) => line.slice(3))
  .filter((file) => /\.(ts|tsx|js|mjs|css|html|json|md|ya?ml)$/.test(file));

function stop(reason: string): never {
  console.error(reason);
  process.exit(2);
}

if (changed.length > 0) {
  const check = spawnSync("node", ["scripts/check.ts", "--fast"], { encoding: "utf8" });
  if (check.status !== 0) {
    // Once: an agent that needs a person's answer must be able to stop and ask. CI still refuses it.
    if (again) console.log(JSON.stringify({ systemMessage: "The turn ended with failing checks" }));
    else stop(check.stdout + check.stderr);
  }

  const looked = existsSync(".look") ? statSync(".look").mtimeMs : 0;
  const unseen = changed.filter(
    (file) =>
      /^src\/.*\.(tsx|css)$/.test(file) && existsSync(file) && statSync(file).mtimeMs > looked,
  );
  // Once per turn: a change with nothing to see is for the agent to judge.
  if (unseen.length > 0 && !again) {
    stop(
      `You changed ${unseen.join(", ")} and have not looked at the result. Run npm run look -- <page>, open the images it lists and fix what you see. If nothing visible changed, say so and finish.`,
    );
  }
}
