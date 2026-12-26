// What is newer in a release that only updates dependencies.
//   update-notes.mjs <old> <new>            folders with package-lock.json and packages.txt (apk info -v)
//   update-notes.mjs --write <version> <notes>    puts those notes in CHANGELOG.md
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** "nodejs-26.1.0-r0" to ["nodejs", "26.1.0-r0"] */
const apk = (dir) =>
  new Map(
    readFileSync(join(dir, "packages.txt"), "utf8")
      .split("\n")
      .flatMap((line) => {
        const m = /^(.+?)-(\d[^-]*-r\d+)$/.exec(line.trim());
        return m ? [[m[1], m[2]]] : [];
      }),
  );

function npm(dir) {
  const { packages } = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8"));
  const root = packages[""];
  const direct = new Set(Object.keys({ ...root.dependencies, ...root.devDependencies }));
  const all = Object.entries(packages).filter(([path]) => path);
  return {
    direct: new Map(
      all.flatMap(([path, p]) => {
        const name = path.replace(/^node_modules\//, "");
        return direct.has(name) ? [[name, p.version]] : [];
      }),
    ),
    all: new Map(all.map(([path, p]) => [path, p.version])),
  };
}

const changes = (before, after) =>
  [...new Set([...before.keys(), ...after.keys()])].sort().flatMap((name) => {
    const [a, b] = [before.get(name), after.get(name)];
    if (a === b) return [];
    return [!a ? `${name} ${b} (new)` : !b ? `${name} (removed)` : `${name} ${a} to ${b}`];
  });

if (process.argv[2] === "--write") {
  const [version, notes] = process.argv.slice(3);
  const path = "CHANGELOG.md";
  const text = readFileSync(path, "utf8");
  const at = text.indexOf("\n## [") + 1;
  if (!at) throw new Error("CHANGELOG.md has no version to put this before");
  const day = new Date().toISOString().slice(0, 10);
  const section = `## [${version}] - ${day}\n\n### Changed\n\n${readFileSync(notes, "utf8").trim()}\n\n`;
  writeFileSync(path, text.slice(0, at) + section + text.slice(at));
} else {
  const [before, after] = process.argv.slice(2);
  const [a, b] = [npm(before), npm(after)];
  const direct = changes(a.direct, b.direct);
  const system = changes(apk(before), apk(after));
  if (direct.length) console.log(`- Updated libraries: ${direct.join(", ")}.`);
  else if (changes(a.all, b.all).length) console.log("- Updated libraries that others depend on.");
  if (system.length) console.log(`- Updated system packages: ${system.join(", ")}.`);
}
