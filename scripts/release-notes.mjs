// Prints the changelog of one version. Fails when there is none, so nothing is released undescribed.
import { readFileSync } from "node:fs";

const version = process.argv[2];
const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
const section = changelog.split(/^## /m).find((s) => s.startsWith(`[${version}]`));
const notes = section?.split("\n").slice(1).join("\n").trim();
if (!notes) {
  console.error(`CHANGELOG.md says nothing about ${version}`);
  process.exit(1);
}
console.log(notes);
