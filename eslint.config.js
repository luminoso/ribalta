// @ts-check
// An exception to a rule goes here, per file and with its reason. Inline comments do nothing.
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

const noBang = {
  selector: "TSNonNullExpression",
  message:
    'No "!". Handle the missing value, or use must(value, "what it is") from shared/must.ts when it is always there.',
};
const noCast = [
  "TSAsExpression:not([typeAnnotation.typeName.name='const'])",
  "TSTypeAssertion",
].map((selector) => ({
  selector,
  message:
    "No casts in server/. Parse it with a zod schema: Json.pipe(...) for stored JSON, z.array(Row).parse(...) for rows.",
}));

export default defineConfig(
  {
    ignores: [
      "dist",
      "data",
      "backups",
      "examples",
      ".impeccable",
      "test-results",
      ".look",
      ".claude/worktrees",
      "src/routeTree.gen.ts",
    ],
  },
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  { languageOptions: { parserOptions: { projectService: true } } },
  {
    rules: {
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/no-confusing-void-expression": [
        "error",
        { ignoreArrowShorthand: true, ignoreVoidReturningFunctions: true },
      ],
      // "_" says that a value is left out on purpose.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },

  { files: ["src/**/*.{ts,tsx}"], extends: [reactHooks.configs.flat.recommended] },
  // Plain JavaScript, which TypeScript does not check here.
  { files: ["**/*.{js,mjs}"], extends: [tseslint.configs.disableTypeChecked] },
  {
    files: ["scripts/**"],
    languageOptions: { globals: { process: true, console: true, URL: true } },
  },
  {
    files: ["public/**"],
    languageOptions: {
      globals: { self: true, clients: true, document: true, matchMedia: true, URL: true },
    },
  },

  // A file this long hides what belongs together. Those that were longer already are listed.
  { rules: { "max-lines": ["error", { max: 400 }] } },
  {
    files: [
      "server/migrations.ts",
      "server/scrape/{ai,generate,recipe,run}.ts",
      "src/pages/admin/sources/$id.tsx",
      "tests/{admin,run}.test.ts",
    ],
    rules: { "max-lines": "off" },
  },

  // In place of the rule in the set, whose message does not say what to do. In a test, a missing
  // value fails the test, which is what the test is for.
  { rules: { "@typescript-eslint/no-non-null-assertion": "off" } },
  {
    files: ["server/**", "shared/**", "src/**"],
    rules: { "no-restricted-syntax": ["error", noBang] },
  },
  { files: ["server/**"], rules: { "no-restricted-syntax": ["error", noBang, ...noCast] } },

  // The characters XML does not allow are named in order to remove them.
  { files: ["server/public.ts"], rules: { "no-control-regex": "off" } },
  // Marked as deprecated only to stand out: it allows plain HTTP, for a provider on this machine.
  { files: ["server/oidc.ts"], rules: { "@typescript-eslint/no-deprecated": "off" } },
  {
    files: ["tests/**"],
    rules: {
      // A helper takes the type of an answer from the test that asks for it.
      "@typescript-eslint/no-unnecessary-type-parameters": "off",
      // A request handler that throws ends the run, which is right.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { arguments: false } },
      ],
      // node:test waits for its tests by itself.
      "@typescript-eslint/no-floating-promises": [
        "error",
        { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: "test" }] },
      ],
    },
  },
);
