---
version: 1
slug: "src-pages-index-tsx"
primary_target: "src/pages/index.tsx"
related_targets: ["src/pages/status.tsx"]
---

# Public events page

- Scope: `/` (events), `/status` (public status) and `/admin` share one system. This brief is for `/`.
- Mode: operate. Audience: people near Aveiro choosing what to do on a date, often on a phone.
- Job: see what is on, when and where; narrow it; open the source; opt in to notices of new events.
- Proof: real scraped events with source links and the time of the last update.
- Constraints: English first, European Portuguese as a full translation; neutral, and not the reference frontend's theme; posters are garish and mixed ratio; WCAG 2.2 AA.
- Decided by: the Fable model, as the owner asked, in place of a decision page. First thing to revisit with the owner.

## Direction contract

- **THESIS:** The page is a tide table for going out: the date column rules everything, and the coming months can be read as rises and falls of activity. It refuses the poster-card grid every ticket site ships.
- **OWN-WORLD:** Pale lagoon ground, slate-blue ink, sand-tinted weekend rows, deep lagoon blue for actions, salt-pan pink for "New". Sofia Sans in three widths: extra condensed day numerals, regular titles, condensed tabular data. Dark theme is lagoon slate, not black.
- **STORY:** The visitor sees which weeks are busy, jumps to a date, reads what is on that day, filters to what they like, and opens the ticket page. They trust it because it says when each source was read.
- **FIRST VIEWPORT:** 56px header (name, Status, last update, theme, "Get notified"); 96px ribbon of one column per day at full content width with month labels; one-line filter bar with the Timeline/Table switch and result count; sticky month header; day rows with a 44px numeral at the left and events stacked at the right. Primary action: the ribbon and the rows; "Get notified" is the one filled button.
- **FORM:** Tide table of the Ria de Aveiro, position 7 of 7. seed:24fd069ec9723198. Signature interaction: the ribbon is a slider over the year, stepped columns with the unfiltered total ghosted behind the filtered count, and a marker that follows the scroll.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
