# local-events

One page with every upcoming event around Aveiro, Portugal. Once a day it reads the programme pages of local venues and stores what it finds in SQLite. You get a timeline or a table, with filters.

- `/` is the events page, in English or Portuguese.
- `/status` is public too: when each source was last read, whether that worked, and what changed.
- `/admin` is for you: sources and their rules, an activity log, page views and AI settings.
- `/feed.xml` is an Atom feed of new events.

## Run it

```bash
cp .env.example .env    # set ADMIN_PASSWORD, and BYPARR_URL if you have Byparr
docker compose up -d --build
```

Open http://localhost:8080. The first reading starts by itself. It takes about six minutes: it opens every event's own page and copies its poster. Later readings take seconds, apart from a weekly refresh.

Everything lives in the `data` volume: events, posters, settings and notification keys. Back that up.

To update, pull the new code and run the same `docker compose` command again. With podman-compose, add `--force-recreate`, or it keeps the old container running.

### In a Docker stack

`docker stack deploy` neither builds images nor reads `.env`. Do both first:

```bash
docker build -t localhost/local-events:latest .
set -a; . ./.env; set +a
docker stack deploy -c compose.yaml events
```

With more than one node, push the image to a registry and set `IMAGE`. Keep one replica: SQLite allows a single writer, and the volume is local to one node.

### Notifications need HTTPS

Browsers allow push notifications only on `https://` addresses and `localhost`. Put the app behind your reverse proxy with a certificate, and pass the original `Host` header.

Then set `TRUST_PROXY=true`. Without it every visitor looks like the same one, and ten wrong passwords from anybody lock the admin sign-in for 15 minutes.

On iPhone and iPad, notifications work only after the reader adds the page to the home screen.

If the site is open to the internet, limit `/admin` and `/api/admin` to your own network at the proxy.

## Languages

English is the default. A browser set to Portuguese gets the public pages in Portuguese, and the header has a switch that is remembered. `?lang=pt` or `?lang=en` in the address forces one, which also works for `/feed.xml`. Notifications follow the reader's choice too. The admin area is in English only.

Event titles and descriptions stay as the venue wrote them.

The text is in `src/lib/i18n.tsx` and `shared/i18n.ts`.

## Watching the site

The event list is also in the page's plain HTML, so changedetection.io and similar tools can follow it without a browser. Or point them at `/feed.xml`.

## Sites that block bots

Each source is fetched directly, always through [Byparr](https://github.com/ThePhaseless/Byparr), or automatically. Automatic sends a plain request and turns to Byparr only if the site blocks it or no events are found. All six built-in sources answered plain requests on 25 December 2026.

`BYPARR_URL` can point at an instance you already run. If you have none, add one:

```bash
docker compose -f compose.yaml -f compose.byparr.yaml up -d
```

Byparr 3.1.1 times out on bol.pt. BOL puts a Cloudflare script on every page, and Byparr takes it for a challenge and waits for it to go away. Leave those sources on automatic.

## Sources and rules

A source is a page address plus a way to read it. Edit both in `/admin/sources`. Preview shows what your settings find in a saved copy of the page. Nothing is stored until you save.

Rules are JSON:

```json
{
  "item": ".event-card",
  "fields": {
    "title": "h2",
    "url": { "sel": "a", "attr": "href" },
    "date": ".date",
    "venue": { "const": "Teatro Aveirense" },
    "soldOut": { "sel": ".badge", "regex": "esgotado" }
  },
  "exclude": [{ "field": "title", "regex": "voucher|pack" }],
  "detail": { "date": ".sessions li", "description": ".synopsis" }
}
```

| Setting   | Meaning                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `item`    | CSS selector for one event card. Leave it out to read schema.org event data from the whole page.                                                             |
| `jsonld`  | `true` reads schema.org data inside each card for anything `fields` does not set.                                                                            |
| `key`     | `{ "prefix", "regex" }`. Builds the event's permanent key from its link, so two sources that list one event share it. By default the link itself is the key. |
| `fields`  | `title`, `subtitle`, `url`, `venue`, `city`, `category`, `date`, `image`, `summary`, `price`, `soldOut`.                                                     |
| `exclude` | Drops cards whose `title`, `category`, `summary` or `venue` matches.                                                                                         |
| `detail`  | `date`, `description` and `price` from the event's own page.                                                                                                 |

A field is a CSS selector, or an object with `sel` and any of: `attr` (read an attribute), `regex` (keep the first group), `const` (a fixed value), `own` (ignore child elements), `until` (read what follows, up to the next match).

Dates are understood in ISO and in Portuguese: `16 janeiro`, `13 e 14 fevereiro`, `23 - 26 de março`, `até 15 dezembro`, `sáb, 21 nov 21h30`. A date with no year gets the one that makes it upcoming.

### AI parser

Some pages have no structure that rules can follow. Set those sources to AI. The page's text goes to a model through [OpenRouter](https://openrouter.ai), or another service with the same API, and comes back as a fixed list of fields. Set the key and model in `/admin/ai`.

The model is called only when the page's text changes, and the activity log shows what each call cost. It can link only to addresses that are on the page.

Use rules where they work. They are free and cannot invent a date.

### What counts as new, changed or gone

- The first reading of a source is a baseline. Its events are listed but not announced.
- After that, a new event is marked "New" for a week. Subscribers get one notification per reading, however many events it found.
- An event missing from its source for four readings in a row is withdrawn. If it comes back, it is announced again.
- A reading that fails or finds nothing never removes events.
- Switching a source between rules and AI, or changing its `key`, starts a new baseline. The next reading replaces that source's events and announces none of them.

## Privacy

There are no third-party scripts. One cookie, `prefs`, remembers what the reader chose: filters, view, theme and language. Visits are counted with a hash of address and browser whose random salt changes daily, so a visitor cannot be followed from one day to the next. Posters are copied once and served from here, so the venues' sites never see your readers.

## Development

Needs Node 22.18 or later.

```bash
npm install
npm run dev        # site on :5173, API on :8080
npm run check      # formatting, types and tests
npm run scrape     # one reading from the command line; add -- <source-id> for one source
npm run import-state -- <file>   # first-seen dates from the old agent's note
```

The server is TypeScript that Node runs directly, in `server/`. The site is React, in `src/`. Types they share are in `shared/`. To release, update `CHANGELOG.md` and run `npm version`.

## Licence

MIT
