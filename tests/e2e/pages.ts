import { readFileSync } from "node:fs";

/** An address for each route with a $parameter. */
const EXAMPLES: Partial<Record<string, string>> = {
  "/admin/sources/$id": "/admin/sources/teatroaveirense",
};

/** Pages worth checking in another state that the address holds. */
const ALSO = [
  "/?view=table",
  "/?event=1",
  "/?q=nada+disto",
  "/?lang=pt",
  "/about?lang=pt",
  "/status?lang=pt",
  "/admin/sources/new",
  "/nothing/here",
];

/** Every page the router knows, so a new page is checked without anyone adding it to a list. */
export function allPages(): string[] {
  const tree = readFileSync("src/routeTree.gen.ts", "utf8");
  const paths = /^ {2}fullPaths:(.*?)^ {2}\w/ms.exec(tree)?.[1] ?? "";
  const routes = [...paths.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? "");
  if (routes.length === 0) throw new Error("No routes found in src/routeTree.gen.ts");
  const pages = routes.map((route) => {
    // A layout and its first page have the same address, apart from the last slash.
    if (!route.includes("$")) return route.replace(/(.)\/$/, "$1");
    const example = EXAMPLES[route];
    if (!example) throw new Error(`Add an address for ${route} to EXAMPLES in tests/e2e/pages.ts`);
    return example;
  });
  return [...new Set([...pages, ...ALSO])];
}
