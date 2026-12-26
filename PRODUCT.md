# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: one TypeScript package. Vite, React, TanStack Router and Query, Base UI and Tailwind on the front. Hono on Node with built-in SQLite behind it, in one container.

## Users

- Primary: whoever installs it, to know what is on nearby without checking each venue's site.
- Secondary: anyone in the area who opens the public page (Portuguese and English speakers, often on a phone, deciding what to do on an evening or a weekend).
- The person who installs it is also the only administrator.

## Product Purpose

Once a day it reads the programme pages of venues in an area and puts every upcoming event on one page. It works when a glance answers "what is on, when and where", and when nobody has to search for a new event.

## Positioning

Every event from several venues' own sites in one list, with the date each source was last read shown openly.

## Operating Context

Runs in Docker Compose or a Docker stack on a home server, optionally next to a Byparr instance that gets past bot checks.

## Capabilities and Constraints

- Public page: events by date or in a table; filters by category, city, venue, date and text; what each event is, when, where, price if known, and a link to the source.
- Filters, view, theme and language are remembered in a cookie.
- Browser notifications for new events are opt-in and never prompted on page load.
- Public status page: when each source was last read, whether it worked, how many events it lists and what changed.
- Atom feed and a plain HTML list, so tools such as changedetection.io can follow the site.
- Admin area behind a password: sources and their parsing rules with a live preview, run history, visit statistics, AI provider settings.
- Each source is parsed by rules or by an AI model through OpenRouter.
- English is the default language. The public pages also have a full European Portuguese translation. The admin area, the code and the documentation are in English only.
- Prices are "from" prices and may be missing. Some events have no poster or description.

## Brand Commitments

- The product is called "Ribalta" in both languages. Each installation has a name of its own.

## Evidence on Hand

- About 110 real upcoming events from sixteen built-in sources, with posters hosted by the ticket sites.
- No testimonials, logos or usage numbers exist. Do not invent any.

## Product Principles

1. The date is the first thing anyone needs. Everything else is arranged around it.
2. Show only what a source says. A missing price or time stays missing.
3. Say when the data was last read, and say so when a source is failing.
4. Notifications are asked for by the reader, never pushed on them.

## Accessibility & Inclusion

WCAG 2.2 AA as the working standard (inferred). Keyboard use, visible focus, reduced motion.
