import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

test("an edit with a mistake is handed back, and the file is formatted", (t) => {
  const file = resolve("src/lib/planted-by-hooks-test.ts");
  t.after(() => rmSync(file));
  writeFileSync(file, "export const   x: any = 1");
  const { status, stderr } = spawnSync("node", ["scripts/hooks/post-edit.ts"], {
    input: JSON.stringify({ tool_input: { file_path: file } }),
    encoding: "utf8",
  });
  assert.equal(status, 2);
  assert.match(stderr, /Unexpected any/);
  assert.equal(readFileSync(file, "utf8"), "export const x: any = 1;\n");
});
