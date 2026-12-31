// After an agent edits a file: formats it, lints it, and hands the errors back (exit code 2).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { relative } from "node:path";
import { json } from "node:stream/consumers";
import { z } from "zod";

const Input = z.object({ tool_input: z.object({ file_path: z.string() }) });
const file = Input.parse(await json(process.stdin)).tool_input.file_path;
const inside = !relative(process.cwd(), file).startsWith("..");

if (inside && existsSync(file)) {
  spawnSync("node_modules/.bin/prettier", ["--write", "--ignore-unknown", file]);
  if (/\.(ts|tsx|js|mjs)$/.test(file)) {
    const eslint = ["--max-warnings", "0", "--no-warn-ignored", file];
    const { status, stdout } = spawnSync("node_modules/.bin/eslint", eslint, { encoding: "utf8" });
    if (status !== 0) {
      console.error(stdout);
      process.exitCode = 2;
    }
  }
}
