# local-events

One page with every upcoming event around Aveiro, Portugal. Once a day it reads the programme pages of local venues, stores what it finds in SQLite, and shows it as a timeline or a table you can filter.

- `/` is the public page, in Portuguese.
- `/estado` is a public status page: when each source was last read, whether it worked, and what changed.
- `/admin` is for you: sources and their parsing rules, activity log, page views, AI settings.
- `/feed.xml` is an Atom feed of new events. The event list is also in the page's plain HTML, so changedetection.io and similar tools can watch it without a browser.

## Run it

```bash
cp .env.example .env    # set ADMIN_PASSWORD, and BYPARR_URL if you have Byparr
docker compose up -d --build
```

Open http://localhost:8080. The first reading starts by itself and takes about six minutes, because it opens every event's own page and copies its poster. Later ones open only new events, plus a weekly refresh.

Everything the app stores (events, posters, settings, notification keys) is in the `data` volume. Back that up.

To update, pull the new code and run the same `docker compose` command again. With podman-compose, add `--force-recreate`, or it keeps the old container running.

### In a Docker stack

`docker stack deploy` does not build images or read `.env`, so do both first:

```bash
docker build -t localhost/local-events:latest .
set -a; . ./.env; set +a
docker stack deploy -c compose.yaml events
```

With more than one node, push the image to a registry and set `IMAGE`. Keep one replica: SQLite allows a single writer, and the volume is local to one node.

### Notifications need HTTPS

Browsers only allow push notifications on `https://` addresses and on `localhost`. Put the app behind your reverse proxy with a certificate, pass the original `Host` header, and set `TRUST_PROXY=true`. Without that setting every visitor looks like one, so ten wrong passwords from anyone lock the admin sign-in for 15 minutes. On iPhone and iPad the reader must first add the page to the home screen.

If the site is open to the internet, consider limiting `/admin` and `/api/admin` to your own network at the proxy.

## Sites that block bots

Each source has a fetch mode: direct, always through Byparr, or automatic. Automatic sends a plain request first and uses [Byparr](https://github.com/ThePhaseless/Byparr) only if the site blocks it or the page comes back empty. All six built-in sources answer plain requests today.

`BYPARR_URL` can point at an instance you already run. If you have none, add one:

```bash
docker compose -f compose.yaml -f compose.byparr.yaml up -d
```

Known problem: Byparr 3.1.1 times out on bol.pt. It treats a Cloudflare script that BOL puts on every page as a challenge and waits for it to go away. BOL answers plain requests, so leave those sources on automatic.

## Sources and rules

A source is a page address plus a way to read it. Edit both in `/admin/sources`. **Preview** shows what the settings find, using a saved copy of the page, before anything is stored.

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

For pages with no usable structure, set the source to AI. The page's text goes to a model through [OpenRouter](https://openrouter.ai), or another service with the same API, and comes back as a fixed list of fields. Set the key and model in `/admin/ai`. The model is called only when the page's text has changed, and the cost of each call is in the activity log. It can only link to addresses that are on the page.

Prefer rules where they work: they are free, and they cannot invent a date.

### What counts as new, changed or gone

- The first reading of a source is a baseline. Its events are listed but not announced.
- After that, a new event is marked "Novo" for a week and sent to subscribers, as one notification per reading.
- An event missing from its source for four readings in a row is withdrawn. If it comes back, it is announced again.
- A reading that fails or finds nothing never removes events.

## Privacy

There are no third-party scripts. One cookie, `prefs`, remembers filters, view and theme. Visits are counted with a hash of address and browser whose random salt changes daily, so a visitor cannot be followed from one day to the next. Posters are copied once and served from here, so the venues' sites never see your readers.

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
