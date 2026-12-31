# Ribalta

One page with every upcoming event in your area. Once a day it reads the programme pages of venues in Portugal and stores what it finds in SQLite. It understands Portuguese dates and prices, and it can follow any venue with a web page. You get a timeline or a table, with filters. Each event says in a sentence or two what it is about, and whether Wikipedia knows the people in it.

- `/` is the events page, in English or Portuguese.
- `/added` lists the same events by the day they were found, newest first.
- `/status` is public too: when each source was last read, whether that worked, and what changed.
- `/about` tells readers where the events come from, what the stars and labels mean, and what is kept about them.
- `/admin` is for you: sources and their rules, page views, timers and backups, AI settings, who is signed in, and a log of every reading, sign-in and change.
- `/feed.xml` is an Atom feed of new events.

## Run it

Save this as `compose.yaml`:

```yaml
services:
  ribalta:
    image: ghcr.io/luminoso/ribalta:latest
    container_name: ribalta
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Europe/Lisbon
    volumes:
      - config:/config
    ports:
      - 8080:8080
    restart: unless-stopped

volumes:
  config:
```

```bash
docker compose up -d
docker logs ribalta
```

The last command shows the admin password. Sign in at http://localhost:8080/admin, open Sources, switch on the venues you want and press "Read all now". The site is at http://localhost:8080.

The first reading takes a few minutes: it opens every event's own page and copies its poster. Later readings are short, apart from a weekly refresh.

The [`compose.yaml`](compose.yaml) in this repository has every setting. Copy [`.env.example`](.env.example) to `.env` next to it to change them.

To update, run `docker compose pull` and `docker compose up -d`. To stay on one version, use its number instead of `latest`, such as `ghcr.io/luminoso/ribalta:0.9`.

### The admin password

If you do not set `ADMIN_PASSWORD`, the first start makes a random password and prints it in the log:

```
Admin password: xxxxx-xxxxx-xxxxx-xxxxx
```

It is shown once, and only a hash of it is stored. To find it later in the log:

```bash
docker logs ribalta 2>&1 | grep "Admin password"
```

The log is gone when the container is recreated. Then make a new password. This works while the site runs, and signs out everyone who used the old one:

```bash
docker exec ribalta reset-password
```

To choose your own, set `ADMIN_PASSWORD` in `.env` and run `docker compose up -d`. It then replaces the generated one. The short `compose.yaml` above does not read `.env`: use the one in this repository for this and every other setting below.

### Your own instance

Ribalta is the software. Your installation gets its own name in `/admin/settings`, under "This site":

- **Name** is at the top of every page, in the browser tab and on the home screen of a phone.
- **Area** is where the events are, as in "Upcoming events in and around Aveiro". It can stay empty.
- **Run by** is optional. With "Ana" there, the bottom of every page says "Ana's instance of Ribalta".

They are part of the database, so a backup brings them along.

### Venues

Eighteen sources are built in, all of them off: venues in and around Aveiro, the agenda and the newspaper of Ílhavo, Super Bock Arena in Porto, and CAE in Figueira da Foz. Switch on the ones you want.

To add a venue, press "Add source" and give the address of its programme. Then use one of these:

- **Copy rules from** a source on the same site. Many Portuguese venues sell through BOL: search for yours on bol.pt, choose the venue, and use the address of the result page with the rules of any BOL source. For a venue on Ticketline, use the address of its page (`ticketline.pt/salas/sala/...`) with the rules of any venue there. Then change the name and city, the number in `key`, and the name in each `li:contains("...")`, spelled as Ticketline spells it.
- **Write rules**, which has an AI model write them. See "Let AI write the rules" below.
- Your own rules, explained in "Sources and rules".

### Container settings

The image is built on [LinuxServer.io](https://www.linuxserver.io)'s Alpine image and follows its conventions. It is not made or supported by them.

| Setting                       | What it does                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `-p 8080:8080`                | The site. In `compose.yaml`, `HTTP_PORT` sets the port on the host.                                                                         |
| `-v <folder>:/config`         | Everything that has to survive: the database, and backups in `/config/backups`. A Docker volume by default, or a folder with `CONFIG_PATH`. |
| `PUID=1000`, `PGID=1000`      | The user and group that own the files in `/config`. `id <user>` shows yours.                                                                |
| `TZ=Europe/Lisbon`            | The clock for timers, backup names and the admin area. Event times are always in Lisbon time.                                               |
| `UMASK=022`                   | Permissions of new files.                                                                                                                   |
| `FILE__<NAME>=/run/secrets/x` | Reads the setting `<NAME>` from a file, for Docker secrets. For example `FILE__ADMIN_PASSWORD`.                                             |

The other settings are explained in `.env.example`.

The base image also gives you scripts in `/custom-cont-init.d`, services in `/custom-services.d` and `DOCKER_MODS`. [LinuxServer.io's documentation](https://docs.linuxserver.io/general/container-customization/) covers them.

It also runs as another user with `user: 1000:1000`, and with `read_only: true`. Both need a `tmpfs` on `/run`, and read-only needs one on `/tmp` too. `PUID` and `PGID` do nothing then, so `/config` must belong to the right user already. See their pages on [non-root](https://docs.linuxserver.io/misc/non-root/) and [read-only](https://docs.linuxserver.io/misc/read-only/) containers.

With rootless Podman, a folder of your own mounted on `/config` needs `PUID=0` and `PGID=0`: root inside the container is you outside it. A volume needs nothing.

For a shell in the container, run `docker exec -it ribalta bash`.

### Timers

`/admin/settings` sets when the daily reading starts. It begins at a random moment in the minutes after that time, and waits a random while between two sources, so that it neither hits every site at once nor comes at the same moment each day. The default is between 09:00 and 09:45, with pauses of up to two minutes. Times are in the zone that `TZ` sets.

If the server was off at that time, it reads the sources when it starts again.

### Backups

A backup is made every night between 04:00 and 04:30, and the newest 5 are kept. Change that, or make one now, in `/admin/settings`. Each backup is one archive, `ribalta-<date>.tar.gz`, with everything needed to start again:

- `events.db`, the whole database with posters, settings and logs. It leaves out who is signed in.
- `settings.env`, the settings the container got from `.env`.
- `backup.json`, with the date and the version that made it.

It contains passwords and keys, so keep it private.

Backups are in `/config/backups`. That does not help when the disk fails, so mount a folder from another disk or a network share there. `compose.yaml` has a line for it.

To restore, open `/admin/settings` and press Restore next to a backup, or import a file you downloaded. What was there is backed up first. A damaged backup, or one from a newer version, changes nothing.

To move to another server:

1. Download a backup from the old one.
2. Copy `settings.env` out of the archive and use it as `.env` on the new one. Change `PUBLIC_URL` if the address is different.
3. Start the new one, sign in, and import the archive. The admin password of the new server stays as it is.

If your proxy limits uploads, raise the limit above the size of the archive. For nginx that is `client_max_body_size`.

If the site does not start at all, restore from the command line. This stops the site, restores, and starts it again. The database that was there is kept as `/config/events.db.before-restore`.

```bash
docker exec ribalta ls /config/backups
docker exec ribalta restore-backup /config/backups/<file>.tar.gz
```

When an update changes how the database is stored, the database from before stays next to it as `/config/events.db.before-v<number>`. The next such update replaces it. To go back to the version you had, stop the container, delete `events.db-wal` and `events.db-shm`, rename the copy to `events.db`, and start the older image. The copy holds the same passwords and keys as a backup.

### Health and upkeep

`/healthz` answers `ok` when the tables can be read, the data folder can be written to, and at least 50 MB of disk is free. Otherwise it answers 503, and the reason is in the container's log. The image has a health check that asks it every 30 seconds, so nothing is needed in your compose file. Docker Compose only shows the status. A Docker stack restarts an unhealthy container.

Podman ignores health checks in images of the usual format. Add one to the container yourself, or set `BUILDAH_FORMAT=docker` when you build the image.

Every night, at the time set for the backup and also when backups are off, the whole database is checked. Then past events, readings and visit counts older than a year are deleted. Activity has a line when something was deleted or is wrong. The database needs no compacting: SQLite reuses the space, and each backup is a compact copy.

### In a Docker stack

`docker stack deploy` does not read `.env`. Load it first:

```bash
set -a; . ./.env; set +a
docker stack deploy -c compose.yaml events
```

Keep one replica: SQLite allows a single writer, and the volume is local to one node.

### Notifications need HTTPS

Browsers allow push notifications only on `https://` addresses and `localhost`. Put the app behind your reverse proxy with a certificate, and pass the original `Host` header.

Then set `TRUST_PROXY=true`. Without it every visitor looks like the same one, and five wrong passwords from anybody lock everyone out of the password sign-in for 15 minutes. New notification subscriptions are then limited to 30 an hour for everyone together, and new visitors are counted up to 200 an hour.

On iPhone and iPad, notifications work only after the reader adds the page to the home screen.

If the site is open to the internet, limit `/admin` and `/api/admin` to your own network at the proxy.

Ribalta limits password guesses, notification sign-ups and what the visit counter stores. It does not limit how often somebody asks for a page, because only the proxy can turn a flood away before it costs anything. In Traefik that is the `rateLimit` middleware. Allow bursts of a few hundred requests: one visit can load a hundred posters.

### Link previews

A link to an event, such as `https://events.example.com/?event=123`, shows its title, next date, venue and poster when somebody shares it in a chat app. Other links show the name of the site and a picture of footlights, which is what "ribalta" means.

Set `PUBLIC_URL` to the address readers use, because the picture needs a full address. The app that makes the preview must be able to open the site, so there is none when the site is only on your home network or behind a login.

Most of these apps do not say which language they want, and then get English. Add `&lang=pt` to the link for a Portuguese preview.

### GoatCounter

The admin area counts visitors by itself. To count them in [GoatCounter](https://www.goatcounter.com) too, set the address of your site there, on goatcounter.com or on your own server:

```bash
GOATCOUNTER_URL=https://stats.example.com
```

Readers' browsers send the views, so `/count` at that address must be open to everyone, without a login. If your site is on `https://`, that address must be too. The admin area is never counted. GoatCounter gets the page, the site the reader came from and the size of their screen, and works out the browser, system, language and country from the request. It does not get filters or searches, and opening an event is not counted as a page.

GoatCounter's script is not loaded, so its `#toggle-goatcounter` link does nothing here. To leave yourself out, add your address under "Ignore IPs" in its settings.

## Signing in to the admin area

There are two ways in: the password, and an OpenID Connect provider such as Authelia. Use either or both.

Five wrong passwords lock an address for 15 minutes. Each further lock lasts twice as long, up to a day. Passwords are checked one at a time with a second's pause after a wrong one, so guessing from many addresses is no faster. Restarting the server clears the locks. The log has a line for each failure, which fail2ban can read:

```
failed sign-in from 203.0.113.9
```

### Authelia

Make a client secret. Authelia prints a password for this app and a digest for its own configuration:

```bash
docker run --rm authelia/authelia:latest authelia crypto hash generate pbkdf2 --variant sha512 --random --random.length 72 --random.charset rfc3986
```

Add the client to Authelia's configuration, under `identity_providers`, `oidc`, `clients`:

```yaml
- client_id: ribalta
  client_name: Ribalta
  client_secret: "$pbkdf2-sha512$..." # the digest
  redirect_uris:
    - https://events.example.com/api/admin/oidc/callback
  scopes: [openid, profile, email, groups]
  authorization_policy: two_factor
  require_pkce: true
  pkce_challenge_method: S256
```

If this is Authelia's first OpenID Connect client, it also needs `hmac_secret` and `jwks`. Its [provider page](https://www.authelia.com/configuration/identity-providers/openid-connect/provider/) explains both.

Then set these in `.env` and run `docker compose up -d --force-recreate`:

```bash
PUBLIC_URL=https://events.example.com
OIDC_ISSUER=https://auth.example.com
OIDC_CLIENT_ID=ribalta
OIDC_CLIENT_SECRET='the password from the first step'
OIDC_ADMIN_USERS=your-username    # or OIDC_ADMIN_GROUPS=admins
```

An email address works in `OIDC_ADMIN_USERS` too, if the provider says it is verified.

An account that is not listed is refused, even after Authelia lets it in. Once the button works for you, set `PASSWORD_LOGIN=false`. That also ends every session opened with the password. If you are ever locked out, set it back to `true` and recreate the container.

The container must be able to reach Authelia at the `OIDC_ISSUER` address. If its certificate comes from your own authority, mount that authority's certificate and set `NODE_EXTRA_CA_CERTS` to its path.

A session opened through Authelia lasts one day, and one opened with the password 30 days. Removing someone in Authelia does not end a session that is already open. Taking them off the list here does.

Your name at the top of the admin area opens `/admin/sessions`, which lists every browser that is signed in, with its account, device, address and sign-in time. Sign out one of them there, or all of them, including your own. Someone who is still signed in to Authelia can come straight back in, so for a lost phone, end its session there too. Changing the password ends every session opened with the old one.

## Languages

English is the default. The public pages use the first language on the browser's list that is English or Portuguese. The header has a switch, and the choice is remembered for a year, like the filters. `?lang=pt` or `?lang=en` in the address forces one, which also works for `/feed.xml`. For a reader who never used the switch, it is remembered as well. Notifications follow the reader's choice too. The admin area is in English only.

Event titles and descriptions stay as the venue wrote them.

The text is in `src/lib/i18n.tsx` and `shared/i18n.ts`, and that of the About page in `src/pages/about.tsx`.

## Watching the site

The event list is also in the page's plain HTML, so changedetection.io and similar tools can follow it without a browser. Or point them at `/feed.xml`.

## Sites that block bots

Each source is fetched directly, always through [Byparr](https://github.com/ThePhaseless/Byparr), or automatically. Automatic sends a plain request and turns to Byparr only if the site blocks it or no events are found. All eighteen built-in sources answered plain requests in December 2026.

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

| Setting         | Meaning                                                                                                                                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `item`          | CSS selector for one event card. Leave it out to read schema.org event data from the whole page.                                                                                                                                        |
| `jsonld`        | `true` reads schema.org data inside each card for anything `fields` does not set.                                                                                                                                                       |
| `endDateIsShow` | `true` for sites that put the last performance in schema.org's `endDate`, as bol.pt does. Otherwise it is the time the show ends.                                                                                                       |
| `merge`         | `true` for pages with one card per performance. Cards with the same title become one event with several dates.                                                                                                                          |
| `key`           | `{ "prefix", "regex" }`. Builds the event's permanent key from its link, so two sources that list one event share it. By default the link itself is the key.                                                                            |
| `fields`        | `title`, `subtitle`, `url`, `venue`, `city`, `category`, `date`, `image`, `summary`, `price`, `soldOut`.                                                                                                                                |
| `exclude`       | Drops cards whose `title`, `category`, `summary` or `venue` matches.                                                                                                                                                                    |
| `detail`        | `date`, `description`, `price`, `image`, `category` and `venue` from the event's own page. `date` can be a list of fields. `follow` finds links on that page to up to five more pages, which are read the same way. What they say wins. |
| `next`          | The link to the next page, for a listing that has several. Up to 40 are read. Preview shows the first one only.                                                                                                                         |
| `single`        | The same settings as `fields`, for an address that leads straight to the event when there is only one. schema.org data fills in the rest.                                                                                               |
| `empty`         | CSS selector for something found only when the page says it has no events. Such a reading counts as normal instead of failed.                                                                                                           |

A field is a CSS selector, or an object with `sel` and any of: `attr` (read an attribute), `regex` (keep the first group), `all` (keep every match of `regex`), `const` (a fixed value), `own` (ignore child elements), `until` (read what follows, up to the next match).

Dates are understood in ISO, as Unix timestamps and in Portuguese: `16 janeiro`, `13 e 14 fevereiro`, `23 - 26 de março`, `até 15 dezembro`, `sáb, 21 nov 21h30`. A date with no year gets the one that makes it upcoming.

### The same show in two sources

A theatre's own site and a ticket site often list the same show, with slightly different titles. It is shown once when all of these agree:

- the city and the venue
- a date, with its time if both sources give one
- the title: every word of the shorter one is in the longer one, as in "Andy Sheppard" and "Andy Sheppard Trio". When both give the same hour, three quarters of the words are enough, if that is at least three.

The one found first is shown. A missing price, picture or description is filled in from the other, the link goes to the one that says whether tickets are left, and "Source" names both. Both stay in the database, so if one source drops the show, the other takes over. Two shows from one source are never joined.

To check this, open a source in `/admin/sources`. "Events from this source" lists what it gave, and says which event each copy was joined with.

For this to work, sources for one venue need the same `venue` and `city` in their rules.

### Let AI write the rules

With a model chosen in `/admin/ai`, a source's page has a "Write rules" button. It works like this:

1. The page is fetched and shortened. Repeated cards are cut to a few, and one that looks different, such as a sold-out one, is kept.
2. The model gets that, the rule format, two sets of rules that work, and your note, such as "Leave out cinema".
3. Its rules are run on the full page. If they match nothing, miss titles or links, or give dates that cannot be read, the model is told what went wrong and tries again, up to three times.
4. The same happens with an event's own page, checked against two events.

You then see the preview, what the event pages gave, and anything still wrong. Nothing is saved until you press Save. After that the rules run without AI.

### AI parser

Some pages have no structure that rules can follow. Set those sources to AI. The page's text goes to a model and comes back as structured output: the request carries a strict JSON schema, and the answer is checked against it again before anything is stored.

The address can also be an RSS or Atom feed, such as a local newspaper's. Then the model picks the events out of the news:

- Each article is sent once, so a day with nothing new costs nothing.
- An event stays until it is over, also after its article has left the feed. If it is cancelled, nothing removes it.
- The model gets the list of upcoming events, and leaves out what is already there.

For any other page, the model is called only when the text changes. The activity log shows what each call cost. The model can link only to addresses that are on the page.

Use rules where they work. They are free and cannot invent a date.

### AI providers

Choose one in `/admin/ai`. Each keeps its own key and model.

- [OpenRouter](https://openrouter.ai). The model list comes from OpenRouter and shows only models with structured output. With a key saved, it is limited to what that key may use, by the privacy and provider settings of its account. Requests go only to hosts that support it.
- Any service with OpenAI's API, such as OpenAI itself or Ollama (`http://<host>:11434/v1`). These do not say which models support structured output. If an answer has the wrong shape, it is refused and the reading fails with an error.

"Test" asks the chosen model one small question in the same format the app uses, before you save. It costs a tiny fraction of a cent.

To add another kind, write an entry in `server/providers.ts`.

### What each event is about

The short text under a title comes from the venue. If the listing only says "Um filme de Marco Martins.", the start of the full description follows it.

With an AI key and model set, the model writes that sentence instead, in English and Portuguese, using only the venue's text. Each event is sent once, and again only if its text changes. To turn this off, clear "Describe every event" in `/admin/ai`. If the key stops working, Activity says so, and the venue's own text is used until it works again.

The line with a star says how well known someone in the event is, going by Wikipedia:

| Label                 | Condition                                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| On Wikipedia          | There is a page.                                                                                               |
| Well known            | The page exists in 10 languages or more, or its Portuguese and English versions get 500 or more views a month. |
| Internationally known | Both.                                                                                                          |

It measures fame, not quality. A new local band has no page, and neither do some popular comedians. A name counts only when Wikipedia's description fits the kind of event, which is how a musician is told apart from a researcher with the same name. Namesakes in the same trade can still be mixed up. Open the event to see who was matched and follow the link.

The first round takes about an hour, because Wikipedia allows 10 requests a minute. Setting `WIKI_CONTACT` raises that to 200. Answers are kept for 90 days.

### What counts as new, changed or gone

- The first reading of a source is a baseline. Its events are listed but not announced.
- After that, a new event is marked "New" for a week. Subscribers get one notification per reading, however many events it found.
- A session added to a show that was already listed is marked "New session" for a week, on that date only. This also covers sites that give the extra session a listing of its own, if the title and venue are the same. When a date disappears as another one appears, the show has moved and nothing is marked.
- An event's own page is read again after a week, or when the dates on the listing change. Where the listing gives no dates, as at the venues on Ticketline, an added session can take a week to show up.
- An event missing from its source for four readings in a row is withdrawn. If it comes back, it is announced again.
- A reading that fails or finds nothing never removes events.
- Switching a source between rules and AI, or changing its `key`, starts a new baseline. The next reading replaces that source's events and announces none of them.

## Privacy

There are no third-party scripts. One cookie, `prefs`, remembers what the reader chose: filters, view, theme and language. Visits are counted with a hash of address and browser whose random salt changes daily, so a visitor cannot be followed from one day to the next. Posters are copied once and served from here, so the venues' sites never see your readers.

Names from the event titles are looked up on Wikipedia by the server. With AI on, the venues' text goes to the model's provider. Nothing about your readers is sent to either.

If you set `GOATCOUNTER_URL`, page views also go to that address, and the About page says so. See "GoatCounter" above.

## Development

Needs Node 22.19 or later.

```bash
npm install
npx playwright install chromium   # the browser for the tests
npm run dev        # site on :5173, API on :8080
npm run check      # builds it, then formatting, types, lint and tests
npm run look -- /  # photographs a page with made-up events, into .look/
npm run scrape     # one reading from the command line; add -- <source-id> for one source
```

The server is TypeScript that Node runs directly, in `server/`. The site is React, in `src/`. Types they share are in `shared/`. To run your own build in Docker, use `docker compose -f compose.yaml -f compose.build.yaml up -d --build`.

The checks open every page in a browser, on a phone and on a desktop, light and dark. A page fails when it has an error, is wider than the screen, or breaks an accessibility rule that a program can test. GitHub Actions runs the same on every push and pull request, and also starts the image and signs in to it.

### Automatic updates

Nobody has to remember to update the dependencies:

- **Monday:** Dependabot looks for new versions and opens pull requests, which are tested like any other. A new version has to be a week old first. Security fixes do not wait.
- **Tuesday:** `update.yml` merges the minor and patch updates that passed. Then it builds the image with the newest Node and Alpine packages and compares it with the last release. It stops when `main` has work of a person that is not released, or when the last release is a pre-release. If anything changed, it releases a patch version with the list in the changelog. If nothing did, there is no release.

Three things wait for you:

- Major versions and updates that fail their tests stay open as pull requests.
- So do updates to the GitHub Actions themselves, once a month, because GitHub does not let a workflow change workflows.
- Nothing is released while `main` has work of your own that you have not released yet. The run says so.

To update at once, open Actions on GitHub, choose Update and press "Run workflow".

### Releasing a version

1. Describe it in `CHANGELOG.md` under a new heading, such as `## [1.2.0] - 2027-01-31`, and commit that.
2. Run `npm version 1.2.0`. It updates `package.json`, commits and makes the tag `v1.2.0`.
3. Run `git push --follow-tags`.

The tag starts the release: the tests run again, and only if they pass is the image published to `ghcr.io/luminoso/ribalta` for Intel and ARM computers. It gets the tags `1.2.0`, `1.2` and `latest`. Then a GitHub release is made from the changelog. A version such as `1.3.0-beta.1` is marked as a pre-release and does not become `latest`.

## Licence

[GNU AGPL, version 3](LICENSE). You may use, change and share Ribalta, also commercially. If you give a changed version to others, or let them use it over a network, you must offer them its source code under the same licence. The credit to Luminoso at the bottom of the pages must stay, as [NOTICE](NOTICE) explains.
