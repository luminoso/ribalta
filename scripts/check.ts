// The one gate: a change is done when this passes, here and in CI. It runs every check even when
// one fails, and prints the output of the failures only.
//   npm run check             everything
//   npm run check -- --fast   without the browser and the tests of the hooks
import { spawn } from "node:child_process";

const fast = process.argv.includes("--fast");
// Hooks start this file without npm, which would have added the folder.
const env = {
  ...process.env,
  PATH: `${process.cwd()}/node_modules/.bin:${process.env.PATH ?? ""}`,
};

async function run(name: string, command: string): Promise<boolean> {
  const start = performance.now();
  const child = spawn(command, { shell: true, env });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  const code = await new Promise((resolve) => child.on("close", resolve));
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  console.log(code === 0 ? `ok    ${name} (${seconds} s)` : `FAIL  ${name}: ${command}\n${output}`);
  return code === 0;
}

// The build goes first because it writes the route tree that the type check reads.
const built = await run("build", "vite build --logLevel warn");
const passed = await Promise.all([
  run("format", "prettier --check --log-level warn ."),
  run("types", "tsc --noEmit --pretty false"),
  run("lint", "eslint --max-warnings 0 ."),
  run("unused code", "knip"),
  run("server tests", "node --test --test-reporter=dot 'tests/*.test.ts'"),
]);
if (!fast) {
  // Now, because it plants a file with a mistake that the checks above would find.
  passed.push(await run("hook tests", "node --test --test-reporter=dot 'tests/repo/*.test.ts'"));
  // Without a build there is only an old site to test.
  if (built) passed.push(await run("browser tests", "playwright test --reporter=line"));
}
if (!built || passed.includes(false)) process.exitCode = 1;
