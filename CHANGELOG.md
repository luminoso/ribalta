# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.16.3] - 2026-12-31

### Changed

- The list of events is put together once and kept until something changes, instead of for every visitor. The front page now costs the server about a tenth of what it did.

## [0.16.2] - 2026-12-31

### Fixed

- One address can no longer fill the database by pretending to be many visitors. A network adds at most 200 new visitors an hour, and a day has at most 10,000.

### Changed

- The server puts the front page together about seven times faster, and the feed three times, so a flood of requests costs it less.

## [0.16.1] - 2026-12-31

After this update the first reading takes longer, because it opens most events' own pages once.

### Fixed

- A show that moves to another hour on the same day is corrected at the next reading, when the venue's list says the hour. Before, it took up to a week, and sources without rules for the event's page kept the old hour. Where only the event's own page has the hour, it still takes up to a week.
- A date that does not exist, such as `2027-00-00`, no longer takes the front page and the feed away.
- A venue's page or poster that is far too large is given up while it downloads. Before, it could use up the memory and stop the site. Text made to be slow to read no longer holds everything up either.
- When a session ends while an admin is typing, what they typed is still there after they sign in again. With Authelia, signing in then opens a new tab.
- A disk that fills up no longer stops the site when a reading or a backup cannot be saved. When the site cannot start for that reason, the log says so.
- Importing a backup from another server no longer leaves that server's password behind.
- The list and "Added" open again in older browsers, such as Safari 16. If a page cannot be shown, it says so in the reader's language.
- Back works at the first press after closing an event.
- `?lang=pt` in a link lasts after a filter is changed.
- "Added" says when it is loading and when there is nothing.
- An error while a source is open no longer closes its page.
- With the keyboard, the ribbon of days shows when it is selected, and the filter menus have names for screen readers. Scrolling respects the setting for less motion, no page is wider than a small phone, and the red buttons are easier to read in the dark theme.

### Changed

- Pages are put together faster when there are many events: about a third of the time with 1,000.

## [0.16.0] - 2026-12-31

### Added

- The name at the top of the admin area opens a list of the browsers that are signed in: account, device, address and since when. You can sign out one of them, or all at once.

### Changed

- Everyone has to sign in to the admin area again after this update.
- "Sign out" ends the session on the server too, so a copy of its cookie stops working.
- Backups leave out who is signed in, and importing one no longer changes that.

## [0.15.1] - 2026-12-31

### Changed

- When a reading skips an event that has no date, Activity says why, with a link to the event's page. Often it is a tour that Ticketline still lists at a venue where it has no dates left.
- undici, which fetches the pages, is now version 8. Without Docker, this needs Node 22.19 or later.

## [0.15.0] - 2026-12-31

### Added

- When an update changes how the database is stored, the one from before is kept next to it. The README says how to go back.

### Fixed

- The language button can be pressed by voice: its name now starts with the letters it shows.
- Signing out says so when it fails, instead of doing nothing.
- The label over the days at the top stays on its day when the days are scrolled sideways.
- The notifications button no longer opens an empty box when the browser refuses to say whether they are on.

## [0.14.1] - 2026-12-27

### Changed

- The About page links to the developer, luminoso.page. On the developer's own site it says that they host it too.

## [0.14.0] - 2026-12-27

### Added

- An About page in both languages: where the events come from, what the stars and labels mean, and what is kept about readers.
- GoatCounter. Set `GOATCOUNTER_URL` to the address of your site there, and views of the public pages are counted in it too. Its script is not loaded.

## [0.13.0] - 2026-12-26

### Added

- Two sources for Ílhavo: the town hall's agenda and the newspaper O Ilhavense, which needs an AI model. Existing installations get them too, switched off.
- The AI parser reads RSS and Atom feeds. Each article is read once, and its events stay until they are over.
- Rules can read a listing with several pages (`next`), and take the venue from the event's page (`detail.venue`).

### Changed

- A show in two sources is recognised when a word in the venue is cut short, or when most of the title and the hour are the same. Its link goes to the source that says whether tickets are left.

## [0.12.0] - 2026-12-26

### Added

- A shared link has a preview (Open Graph). A link to an event shows its title, next date, venue and poster, and other links show the site. Set `PUBLIC_URL` for the picture to work.

### Changed

- A new icon: five footlights.

## [0.11.0] - 2026-12-26

### Added

- A session added to a show that was already listed is marked "New session" for a week, for example when the first one sold out. "New only" shows these too.
- Point at "New" or "New session" to see what it means and since when. On a phone, open the event: the same text is there.

## [0.10.1] - 2026-12-26

### Security

- Links and redirects on a venue's page can no longer make the server open private addresses, such as a camera or router on the same network. A source you add at a private address still works if its events and posters are at that same address, and it is not set to Byparr.
- `OIDC_ADMIN_USERS`: an entry with `@` is compared only with the email address the provider has verified. A username that looked like the address was accepted before. If your provider uses addresses as usernames and does not send `email_verified`, list the people in a group and use `OIDC_ADMIN_GROUPS`.
- One network can add 30 subscriptions to notifications in an hour, and the site holds 2,000. There was no limit.
- `parse5` and `css-what`, which read the pages, are newer than `cheerio` asks for. This closes four known problems. Six in `domutils` stay open until `cheerio` has a new release.

### Fixed

- Saving a source could switch it off again, if its page had been opened just before it was switched on.
- When an event moved to another day and its page could not be read, its time was missing for a week. The page is now read again the next day.
- The daily reading was skipped when another one was in progress at that moment. It now starts five minutes later.
- An event with past dates was placed and announced by its first date. The next one is used.
- A schema.org `endDate` was shown as a second performance. It is now the time the show ends. Rules for sites that put the last performance there need `"endDateIsShow": true`, which rules for bol.pt get by themselves.
- Pages that are not in UTF-8 lost their accents.
- `npm run scrape` stopped with an error while it was looking up what the events are about. It now finishes that first.
- Requests that are refused for their size or origin get 413 or 403. They got 500, and filled the log.
- Backups include `TZ`, `PUID`, `PGID` and `UMASK`.

## [0.10.0] - 2026-12-26

### Changed

- The health check is part of the image. You can remove `healthcheck` from your compose file.

### Added

- Five venues on Ticketline: TEMA in Oliveira de Azeméis, Cineteatro Messias in Mealhada, Quartel das Artes in Oliveira do Bairro, Estaleiro Teatral de Aveiro and Teatro Aveirense. Existing installations get them too, switched off.
- A show that two sources list is shown once.
- A source's page in the admin area lists the events it gave, and says which are joined with another source or no longer listed.
- Dependencies, Node and Alpine are updated every week, and released as a patch version when something changed.
- Rules can follow links from an event's page (`detail.follow`), read dates from several places, and keep every match of a pattern (`all`).

## [0.9.1] - 2026-12-26

### Fixed

- Poster addresses end in the file's extension, such as `/posters/88.jpg`. Without it, CrowdSec took the posters for pages and banned visitors for opening more than 40 of them at once. Old addresses still work.
- Posters load with `npm run dev`.

## [0.9.0] - 2026-12-26

### Added

- Every night the database is checked, and past events, readings and visit counts older than a year are deleted. Activity shows what was deleted and any problem.

### Changed

- `/healthz` reads real tables, and checks that the data folder can be written to and has 50 MB free. It answered `ok` even when none of that was true.

## [0.8.0] - 2026-12-26

First public version.

### Added

- Published as a Docker image, `ghcr.io/luminoso/ribalta`, for Intel and ARM computers.
- A link to the source code on every page.
- "Copy rules from" another source when adding one.

### Changed

- The licence is AGPL-3.0, with a credit that must stay. It was MIT, and never published under it.
- A new installation has no town set and no source switched on. Pick your venues in `/admin/sources`. Existing installations keep theirs.
- `compose.yaml` downloads the image. `compose.build.yaml` builds it.

### Removed

- `import-state`, a one-time import from an earlier tool.

## [0.7.0] - 2026-12-25

### Added

- Each installation has its own name, area and owner, set in `/admin/settings`. The bottom of every page says whose instance of Ribalta it is.

### Changed

- The project is now called Ribalta. The container, its service, the image and the volume are `ribalta`. Copy the old `eventos-lumi_config` volume to `ribalta_config` to keep your data. Old backups still work.
- `AREA_NAME` is gone. The area is a setting now.

## [0.6.1] - 2026-12-25

### Added

- The list of sources shows which ones are read with rules and which with AI, and warns when AI has no model.

## [0.6.0] - 2026-12-25

### Added

- Three sources further away: Super Bock Arena in Porto, and the "Teatro" and "Outros Eventos" pages of CAE in Figueira da Foz. They are off in a new installation.
- `merge`, a rule for pages with one card per performance: cards with the same title become one event with several dates.
- An event's category can be read from its own page.

- A Test button for the AI settings. It asks one small question before you save.

### Changed

- Activity is one list with a type for each line: readings, sources, sign-ins, AI, backups and settings.
- With an OpenRouter key saved, the model list shows only the models that key may use.
- The project is now called Eventos Lumi. The container, its service, the image and the volume are `eventos-lumi`. Copy the old `local-events_config` volume to `eventos-lumi_config` to keep your data. Old backups still work.

### Fixed

- OpenRouter's "latest" models, such as `~deepseek/deepseek-flash-latest`, were missing from the model list.
- When the AI key stops working, Activity says so. Events still get their text and star from the venue's words and Wikipedia.
- A show with several dates was reported as moved each time one of them had passed.

## [0.5.0] - 2026-12-25

### Added

- The image follows LinuxServer.io's conventions: `PUID`, `PGID`, `TZ`, `UMASK`, `FILE__` secrets, custom scripts and Docker mods.
- Without `ADMIN_PASSWORD`, the first start makes a password and prints it in the log. `reset-password` makes a new one.
- `restore-backup`, a command for when the site does not start.

### Changed

- All data is in `/config`, with backups in `/config/backups`. It was `/data` and `/backups`. To keep your data, copy the old `data` volume to the new `config` volume before the first start.
- The container and its service are called `local-events`.

## [0.4.0] - 2026-12-25

### Added

- Backups can be downloaded and restored in `/admin/settings`, and a downloaded one can be imported on another server.

### Changed

- A backup is one `.tar.gz` archive with the database and the settings from `.env`. It was two files.
- The newest 5 backups are kept instead of 14.

## [0.3.0] - 2026-12-25

### Added

- A sentence or two under each event about what it is. The text is the venue's own, or written by the AI in both languages when a model is set.
- How well known an event's people are, from Wikipedia, and a "Well known only" filter.
- A page of recently added events, `/added`.
- Posters open in full size. Those from BOL are now 740 pixels wide instead of 185.
- Rules for a source can be written by AI, checked on the real page before you see them.
- AI providers: OpenRouter, or any service with OpenAI's API, such as Ollama.
- A log of sign-ins and changes in the admin area, under Activity.
- Two venues on BOL: Campus de Santiago and Campus Univ. Santiago.
- Rules can say how to read an address that leads straight to a single event (`single`), and how a page says it has none (`empty`).
- Daily backups to `/backups`, with a command to restore one.
- Sign-in through Authelia or another OpenID Connect provider. `PASSWORD_LOGIN=false` turns the password off.

### Changed

- The daily reading starts at a random moment in a window you set in `/admin/settings`, with random pauses between sources. This replaces `SCHEDULE`, which is now ignored.
- A browser that lists several languages gets the first one the site has.
- Five wrong passwords lock an address, down from ten, and each further lock lasts twice as long. An IPv6 network counts as one address.
- Everyone has to sign in to the admin area again after this update.

## [0.2.1] - 2026-12-25

### Fixed

- Switching a source between rules and AI, or changing its `key` rule, no longer announces all its events again or lists them twice.

## [0.2.0] - 2026-12-25

### Added

- English on the public pages, the feed and notifications. English is now the default.
- A language switch in the header. Browsers set to Portuguese start in Portuguese.

### Changed

- `/estado` is now `/status`, and the filters in the address have English names. Old links with filters open the page without them.
- Categories are stored under English names. Existing databases are converted on start.

## [0.1.0] - 2026-12-25

### Added

- Public page with every upcoming event, as a timeline or a table, with filters and a ribbon that shows events per day.
- A cookie that remembers the reader's filters and theme.
- Opt-in browser notifications for new events that match the reader's filters.
- Public status page, Atom feed, and the event list in plain HTML for tools without JavaScript.
- Admin area: overview with page views, sources with editable rules and live preview, activity log, AI parser settings.
- Six sources around Aveiro, read once a day, with Byparr as a fallback for blocked pages.
- Posters copied once and served by the app.
- AI parser through OpenRouter for pages that rules cannot follow.
- Import of first-seen dates from the earlier agent's state note.
