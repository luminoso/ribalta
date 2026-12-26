import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const script = new URL("../scripts/update-notes.mjs", import.meta.url).pathname;
const run = (args: string[], cwd?: string) =>
  execFileSync(process.execPath, [script, ...args], { encoding: "utf8", cwd });

function release(versions: Record<string, string>, system: string, version = "1.0.0") {
  const dir = mkdtempSync(join(tmpdir(), "le-"));
  const packages = Object.fromEntries(
    Object.entries(versions).map(([name, v]) => [`node_modules/${name}`, { version: v }]),
  );
  const root = { version, dependencies: { hono: "x" }, devDependencies: { "@base-ui/react": "x" } };
  writeFileSync(
    join(dir, "package-lock.json"),
    JSON.stringify({ version, packages: { "": root, ...packages } }),
  );
  writeFileSync(join(dir, "packages.txt"), system);
  return dir;
}
const LIBS = { hono: "5.0.5", "@base-ui/react": "1.10.0", deep: "1.0.0" };
const OS = "nodejs-26.1.0-r0\nicu-data-full-77.1-r1\nca-certificates-20260611-r0\n";

test("only what changed is worth a release, and it is named", () => {
  const before = release(LIBS, OS);
  assert.equal(run([before, release(LIBS, OS, "1.0.1")]), "", "our own version is not a change");
  assert.equal(
    run([before, release({ ...LIBS, hono: "5.0.6" }, OS.replace("26.1.0-r0", "26.2.0-r0"))]),
    "- Updated libraries: hono 5.0.5 to 5.0.6.\n" +
      "- Updated system packages: nodejs 26.1.0-r0 to 26.2.0-r0.\n",
  );
  assert.equal(
    run([before, release({ ...LIBS, deep: "1.0.1" }, OS)]),
    "- Updated libraries that others depend on.\n",
  );
});

test("the notes become the newest version in the changelog", () => {
  const dir = mkdtempSync(join(tmpdir(), "le-"));
  writeFileSync(
    join(dir, "CHANGELOG.md"),
    "# Changelog\n\nAbout.\n\n## [1.0.0] - 2026-01-01\n\nFirst.\n",
  );
  writeFileSync(join(dir, "notes.md"), "- Updated libraries: a.\n");
  run(["--write", "1.0.1", "notes.md"], dir);
  assert.match(
    readFileSync(join(dir, "CHANGELOG.md"), "utf8"),
    /^# Changelog\n\nAbout\.\n\n## \[1\.0\.1\] - \d{4}-\d\d-\d\d\n\n### Changed\n\n- Updated libraries: a\.\n\n## \[1\.0\.0\]/,
  );
});
