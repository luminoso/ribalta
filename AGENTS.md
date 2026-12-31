# Working in this repository

Ribalta reads the programme pages of venues once a day and shows every upcoming event on one page. One process and one SQLite file: Hono on Node behind, React in front. It is released and runs on other people's servers. The README explains what it does. Read `DESIGN.md` before you change how it looks.

## Commands

- `npm run check`: a change is done when this passes. CI runs it too. It builds the site and prints the output of failures only. `-- --fast` skips the browser.
- `npm run look -- <page>...`: photographs pages with made-up events, at phone and desktop width in light and dark, into `.look/`, and says what a program can tell is wrong. Add `--empty` for a site without events, or `--click "<button>"` to press something first.
- `npm run dev`: the site on :5173 and the API on :8080. It reads real venue sites unless `SCRAPE_ON_START=false`, and asks Wikipedia unless `DESCRIBE_EVENTS=false`. Set `DATA_DIR` to a new folder to leave `data/` alone.
- `node --test tests/<name>.test.ts`: one test file.
- `npx playwright test -g "<title>"`: one browser test, against the last build. `npx playwright install chromium` gets the browser once.
- `npm run lint`: ESLint and knip, which finds unused files, exports and packages.

Node 22.18 or later runs the TypeScript in `server/` as it is, so there: write `.ts` in relative imports, and use no enums, namespaces or parameter properties.

In Claude Code, a hook formats and lints each file you edit. Another runs the fast checks when you finish, and sends you back once if you did not look at a page you changed. Compare the images with `DESIGN.md`.

## Where code goes

- `server/`: the API, the database, timers, backups, sign-in, notifications. `index.ts` starts it, `app.ts` has what every request goes through, `migrations.ts` changes the database, `env.ts` the settings.
- `server/api/`: the routes, one file for each group, mounted in `app.ts`. Admin routes are mounted behind its sign-in check.
- `server/scrape/`: from a venue's page to events. `fetch.ts` gets pages, `recipe.ts` reads them by rules, `ai.ts` by a model, `dates.ts` understands Portuguese dates, `run.ts` does a whole reading and stores it.
- `server/sources.ts`: the built-in sources and their rules.
- `shared/`: what both sides use. `schemas.ts` for what is stored, `types.ts` for what the API sends, `i18n.ts` for texts the server writes too.
- `src/pages/`: one file per address. `src/components/`: what pages are made of, with the basic controls in `ui/`. `src/lib/`: the API client, texts, filters, preferences.
- `tests/`: `node:test` against a real database in memory. `tests/e2e/`: Playwright against the built site with the made-up events of `seed.ts`. No test uses the network: the ones that fetch start their own server.
- `src/routeTree.gen.ts` comes from the build. Do not edit it.

## Rules

- migrations: append only. `MIGRATIONS` in `server/migrations.ts` is counted by `PRAGMA user_version`, so never edit, reorder or remove an entry. Write its SQL as text. Do not build it from code or data that can change later. `tests/migrations.test.ts` has a line for each.
- backups: an import accepts archives from every older version. Keep `events.db`, `settings.env` and `backup.json` in them.
- times: event times and "today" are wall time where the venues are (`TZ` in `server/env.ts`, Lisbon), stored as `2027-01-16T21:30`, or `2027-01-16` without a time. Use `lisbonNow()`. Timers, backups and the admin area use the server's clock, `SERVER_TZ`. When something happened is an ISO time in UTC.
- languages: every text on a public page, in the feed and in notifications exists in English and Portuguese (`src/lib/i18n.tsx`, `shared/i18n.ts`). The admin area is English only.
- errors: the API answers `{ error }` with a sentence that tells the person what to do, and a fitting status.
- one copy: only one process may run on a database. State such as "a reading is in progress" lives in memory.
- input: parse request bodies with zod, as `body()` does. Pass SQL values as `?`.
- secrets: the AI key, passwords and session secrets never leave the server and are never logged.
- readers: nothing is stored that identifies them. The README's Privacy section is a promise.
- an empty or failed page is never read as "everything was cancelled".
- the linter: fix the cause. Comments that silence it do nothing. When a rule is wrong for a file, the exception goes in `eslint.config.js` with its reason.
- values that are always there: `must(value, "what it is")` from `shared/must.ts`, not `!`.
- database rows, stored JSON and answers from other services: parse them with a zod schema. `as` is an error in `server/`. JSON in a column or a cookie is `Json.pipe(schema)`.
- old values: an older version may have stored something in another form. Give the schema a `.catch()` or `.default()`, or one odd row takes the page away on someone's server.
- `shared/schemas.ts`: browser code imports only its types, through `types.ts`, or every reader downloads zod.
- TypeScript stays at 6 until typescript-eslint accepts 7.
- dependencies: 8 at runtime. Ask before you add one.
- text for people: plain and short, no em dashes.
- files: 400 lines at most.

## Add a source

1. Add it to `DEFAULT_SOURCES` in `server/sources.ts`. The README's "Sources and rules" explains the rules. Sources for one venue need the same `venue` and `city`.
2. A new installation gets it by itself, switched off. For existing ones, append a migration that inserts it with `enabled` 0, as the last one in `server/migrations.ts` does. Its rules are text there too, a copy of what `sources.ts` says today.
3. Test its rules in `tests/recipe.test.ts` on a shortened copy of the page in `tests/fixtures/`.
4. Name it in the README under "Venues" and in the changelog.

## Add a page

1. Write `src/pages/<name>.tsx` with `createFileRoute`. `added.tsx` is a short example: `usePageTitle`, then `useVisit`, `SiteHeader`, one `h1`, `SiteFooter`. Admin pages go in `src/pages/admin/` and are listed in `TABS` in `src/pages/admin.tsx`.
2. Put its texts in both languages in `src/lib/i18n.tsx`.
3. Link to it in `src/components/site-header.tsx`.
4. Show what happens while it loads, when it fails and when there is nothing.
5. Run `npm run build`, which adds it to the route tree. The browser tests then check it by themselves, except that a `$parameter` or a state in the address needs a line in `tests/e2e/pages.ts`.
6. List it at the top of the README.

## Add a setting

One that belongs to the installation is an environment variable. It goes in all of these, under one name:

1. `server/env.ts`: read it into `config`, with a default that changes nothing for people who do not set it. Report a value that makes no sense in the log and go on without it, as `countUrl` does.
2. `ENV_NAMES` in the same file: backups then carry it.
3. `.env.example`: a comment that says what it does, and the default.
4. `compose.yaml`: `- NAME=${NAME:-default}`, with the same default.
5. `README.md`: in the section about that feature, or under "Container settings" if it has none.
6. `CHANGELOG.md`.

`PORT`, `DATA_DIR`, `BACKUP_DIR`, `SCRAPE_ON_START`, `WIKIDATA_URL` and `WIKI_VIEWS_URL` are only in `server/env.ts` on purpose: the image or a developer sets them.

Never rename one or change what a value means. One that an admin changes while it runs is a row in `settings` instead: `server/site.ts` is a short example, and `src/pages/admin/settings.tsx` its form.

## Finish

- describe what users will notice under `## [Unreleased]` at the top of `CHANGELOG.md`. Add that heading when it is missing, with `### Added`, `### Changed` or `### Fixed` below it.
- commit messages: one sentence in the imperative, such as "Add an About page and GoatCounter".
- `update.yml` releases dependency updates every Tuesday, but not while `main` has unreleased work. So keep work on a branch until then.

## Do not

- release, push a tag or change a version number. A person does that.
- read, print or copy `.env`, or anything in `data/` or `backups/`: they hold passwords and keys.
- publish or commit `examples/`.
- point tests or `npm run dev` at a database that somebody uses.
