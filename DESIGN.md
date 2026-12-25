---
name: Events in Aveiro
description: Upcoming events around Aveiro, read as a tide table
colors:
  background: "oklch(0.975 0.008 200)"
  card: "oklch(0.995 0.003 200)"
  foreground: "oklch(0.24 0.03 235)"
  muted-foreground: "oklch(0.47 0.025 230)"
  muted: "oklch(0.945 0.012 205)"
  border: "oklch(0.88 0.015 215)"
  input: "oklch(0.63 0.03 220)"
  primary: "oklch(0.45 0.1 225)"
  primary-foreground: "oklch(0.99 0.004 200)"
  sold: "oklch(0.5 0.02 250)"
  new: "oklch(0.5 0.15 345)"
  new-foreground: "oklch(0.99 0.005 345)"
  ok: "oklch(0.5 0.11 155)"
  warn: "oklch(0.52 0.11 70)"
  destructive: "oklch(0.52 0.18 28)"
  sand: "oklch(0.955 0.02 85)"
  ghost: "oklch(0.645 0.03 215)"
  weekend: "oklch(0.65 0.1 75)"
  background-dark: "oklch(0.27 0.028 215)"
  card-dark: "oklch(0.31 0.03 215)"
  foreground-dark: "oklch(0.95 0.01 200)"
  muted-foreground-dark: "oklch(0.8 0.02 210)"
  muted-dark: "oklch(0.345 0.03 215)"
  border-dark: "oklch(0.41 0.03 215)"
  input-dark: "oklch(0.63 0.03 215)"
  primary-dark: "oklch(0.8 0.09 210)"
  primary-foreground-dark: "oklch(0.23 0.03 220)"
  sold-dark: "oklch(0.77 0.015 250)"
  new-dark: "oklch(0.82 0.1 345)"
  new-foreground-dark: "oklch(0.23 0.04 345)"
  ok-dark: "oklch(0.8 0.12 155)"
  warn-dark: "oklch(0.84 0.12 80)"
  destructive-dark: "oklch(0.78 0.12 28)"
  sand-dark: "oklch(0.33 0.022 85)"
  ghost-dark: "oklch(0.58 0.03 215)"
  weekend-dark: "oklch(0.63 0.08 80)"
typography:
  day:
    fontFamily: '"Sofia Sans Extra Condensed Variable", "Sofia Sans Condensed Variable", sans-serif'
    fontSize: "44px"
    fontWeight: 700
    lineHeight: 0.85
  headline:
    fontFamily: '"Sofia Sans Variable", system-ui, sans-serif'
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: '"Sofia Sans Variable", system-ui, sans-serif'
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.4
  event:
    fontFamily: '"Sofia Sans Variable", system-ui, sans-serif'
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.375
  body:
    fontFamily: '"Sofia Sans Variable", system-ui, sans-serif'
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  data:
    fontFamily: '"Sofia Sans Condensed Variable", "Sofia Sans Variable", system-ui, sans-serif'
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  control:
    fontFamily: '"Sofia Sans Variable", system-ui, sans-serif'
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.43
  label:
    fontFamily: '"Sofia Sans Variable", system-ui, sans-serif'
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.33
rounded:
  sm: "3px"
  md: "5px"
  lg: "8px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    typography: "{typography.control}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "36px"
  button-outline-hover:
    backgroundColor: "{colors.muted}"
  button-ghost-hover:
    backgroundColor: "{colors.muted}"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    padding: "4px 10px"
    height: "36px"
  label-new:
    backgroundColor: "{colors.new}"
    textColor: "{colors.new-foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "1px 6px"
  label-sold-out:
    textColor: "{colors.sold}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "1px 6px"
  view-switch-selected:
    backgroundColor: "{colors.foreground}"
    textColor: "{colors.background}"
    typography: "{typography.control}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "30px"
  poster-list:
    rounded: "{rounded.sm}"
    width: "48px"
    height: "64px"
  timeline-day-weekend:
    backgroundColor: "{colors.sand}"
---

# Design System: Events in Aveiro

## Overview

**Creative North Star: "The Ria tide table"**

The interface is a tide table for going out. Dates run down the left edge in large condensed numerals, and the months ahead appear above them as a ribbon of rises and falls in activity. The reader finds a date first and an event second.

The palette comes from the Ria de Aveiro: pale lagoon water, slate-blue ink, sand for weekends, deep lagoon blue for actions and salt-pan pink for new events. The dark theme is lagoon slate, not black. Ruled lines and ground tints give it structure. Posters from ticket sites vary in shape and color, so lists keep them small and muted.

The public pages and the admin area share this system. Copy is written in English first. The public pages also have a full European Portuguese translation, including labels read only by screen readers. The poster-card grid used by ticket sites is rejected.

**Key Characteristics:**

- The date column leads every list of events.
- One family, Sofia Sans, in three widths with separate jobs.
- Rows and rules carry the structure, with no cards around content.
- Color marks a state, an action or a weekend.
- The data chart is stepped and shows only counts that exist.

## Colors

A cool, low-chroma ground with one blue for actions, one pink for new events and one warm tint for weekends. Token names match the custom properties in `src/styles.css`; a `-dark` suffix here means the value under `.dark`.

### Primary

- **Deep lagoon blue** (`primary`): filled buttons, links, checked controls, focus outlines, chart bars and the border of a filter that is in use.

### Secondary

- **Salt-pan pink** (`new`): the "New" label, and the word "New" in the list of recent changes.

### Tertiary

- **Sand** (`sand`): the ground of Saturday and Sunday rows in the timeline and the table.
- **Weekend sand** (`weekend`): the weekend strip under the ribbon's baseline. It is stronger than the row tint because the strip is only 3px tall.

### Neutral

- **Pale lagoon** (`background`): the page ground and the ground of sticky headers.
- **Control surface** (`card`): fields, filter buttons, popovers, sheets, and the admin header. The token keeps its library name; it is not a content card.
- **Slate ink** (`foreground`): text, the ribbon marker and the selected view in the view switch.
- **Muted ink** (`muted-foreground`): secondary text, which includes categories, weekdays, and unselected navigation.
- **Shallow water** (`muted`): hover and selected grounds, and loading placeholders.
- **Rule** (`border`): row and section lines.
- **Control edge** (`input`): the border of inputs, checkboxes and the view switch.
- **Ghost** (`ghost`): unfiltered totals behind the ribbon, the baseline of empty days and the scrollbar.
- **Sold-out slate** (`sold`): the "Sold out" label.
- **State colors** (`ok`, `warn`, `destructive`): source health, stale data and errors. In lists of sources and runs, each state has an icon and words as well as color.

### Named Rules

**The Weekend Sand Rule.** Saturday and Sunday rows are sand in both views. Sand has no other meaning.

**The One Filled Label Rule.** "New" is the only filled label. "Sold out" is an outlined label, and the event title beside it turns muted.

**The One Filled Button Rule.** A public page has at most one filled button. On the events page it is "Get notified", which becomes outlined once notices are on. An open sheet or popover may have one filled action of its own.

## Typography

**Display Font:** Sofia Sans Extra Condensed (with Sofia Sans Condensed, sans-serif)
**Body Font:** Sofia Sans (with system-ui, sans-serif)
**Data Font:** Sofia Sans Condensed (with Sofia Sans, system-ui, sans-serif)

The three widths separate the date, the reading text and the facts about an event. All are self-hosted variable fonts.

### Hierarchy

- **Day** (700, 44px, 0.85; 36px below 640px): day numerals in the timeline only.
- **Headline** (700, 30px): the title of a public page. Admin page titles and the event title in the detail sheet are 24px.
- **Title** (700, 20px): section headings on public pages. Month headings and admin section headings are 18px.
- **Event** (600, 17px, 1.375): event titles in the timeline.
- **Body** (400, 15px, 1.5): running text. Notices stop at 60 characters and descriptions at 65.
- **Data** (400, 15px): times, dates, categories, prices and counts. Times in the timeline are weight 500. Ribbon labels are 13px.
- **Control** (500, 14px): buttons and the view switch. Text fields are 16px below 768px and 14px above.
- **Label** (600, 12px): "New" and "Sold out" only.

### Named Rules

**The Three Widths Rule.** Extra condensed is for day numerals, condensed is for data, and regular width is for everything that is read as a sentence or a title.

**The Figures Rule.** Numbers use proportional figures everywhere, because the tabular ones of Sofia Sans Condensed look letterspaced. The admin preview and page-view tables are the exception: their digits must line up.

**The Plain Heading Rule.** A heading stands alone in sentence case. Nothing small sits above it to introduce it.

## Layout

Content sits in one centered shell, at most 1240px wide, with side padding that runs from 16px to 32px (`clamp(1rem, 2.4vw, 2rem)`).

The events page stacks a 56px header, the ribbon, the filter bar and the list. The ribbon stays at the top while scrolling, and the month heading or table header sticks below it, 84px from the top on narrow screens and 104px from 640px up.

A timeline day has a date column (44px, or 64px from 640px up) and its events stacked at the right. From 768px each event is a row of time, title and venue, category, price and poster. Below that, the time moves above the title, and the category and price move below it.

The breakpoints are 640px, 768px and 1024px. Below 768px the filters move into a bottom sheet and the tables drop their secondary columns. Below 1024px the view switch shows icons only. Touch pointers get taller filter rows.

Spacing is tight inside rows (6px and 10px), 8px between controls, and 48px between sections.

## Elevation & Depth

The page is flat. Depth comes from ground tints and 1px rules. Only surfaces that open above the page have a shadow.

### Shadow Vocabulary

- **Popover** (`0 4px 6px -1px #0000001a, 0 2px 4px -2px #0000001a`): filter menus and the notices panel, with a 1px ring of ink at 10%.
- **Sheet** (`0 10px 15px -3px #0000001a, 0 4px 6px -4px #0000001a`): the detail and filter sheets, over a 40% black overlay.

### Named Rules

**The Flat Page Rule.** Anything that scrolls with the page has no shadow. Sticky headers use the page ground and, where needed, a bottom rule.

## Shapes

Corners are slightly rounded: 3px for labels, posters and the selected segment, 5px for controls and rows, and 8px for popovers, dialogs and the top of bottom sheets. Chart columns have square bases and 1px rounded tops.

Lists and tables are divided by 1px horizontal rules. Vertical lines appear only as measuring marks in the ribbon and as the edge of a side sheet.

## Components

### Buttons

Compact and plain, with a label that says what happens.

- **Shape:** 36px tall, 5px corners, 12px side padding. The main action in a sheet is 44px tall and full width.
- **Filled:** lagoon blue with a near-white label in light and a dark label in dark. Hover lowers the fill to 80%.
- **Outlined:** a rule-colored border on the control surface. Hover and open states use shallow water. In the dark theme the border is the control edge and the ground is that same color at 30%, or 50% on hover. A filter in use has a lagoon blue border and its count in parentheses.
- **Ghost:** no border or fill until hover. Used for the theme switch, "Clear" and "Sign out".
- **Destructive:** red text on a 10% red ground, for deleting a source in the admin area.
- **States:** pressing moves the button down 1px, except for buttons that open a menu. Disabled buttons are at 50% opacity.

### Labels

"New" is filled pink and "Sold out" is outlined slate. Both have 3px corners and 12px text. Neither is interactive.

### Inputs

Fields are 36px tall with a control-edge border, 5px corners and the control surface as ground, or the control edge at 30% in the dark theme. Focus changes the border to lagoon blue. An invalid field has a red border, with the error written in words beside the form.

Checkboxes and radio buttons sit in full-width rows with the number of matching events at the right, so the whole row is the target.

### Navigation

Navigation is text in the header. Unselected links are muted; the current page is ink at weight 600. The admin area also gives the current tab a shallow-water ground.

### Ribbon

The signature component: one column per day, 72px tall in total and 88px from 640px up, with month names below.

- **Column:** height is the day's event count against the busiest day. The filtered count is lagoon blue, and the total before filtering stays behind it as a ghost.
- **Weekend:** a 3px strip just below the baseline.
- **Marker:** a 2px ink line that follows the day at the top of the list.
- **Use:** click or tap a day to jump to it. It is also a slider for the keyboard: arrows move by a day, Page Up and Page Down by 30, Enter jumps.
- **Narrow screens:** columns stay at least 6.5px wide and the ribbon scrolls sideways.

**The Event Count Rule.** Height in the ribbon means the number of events and nothing else. Weekends are marked under the baseline, never by a full-height band.

**The Stepped Ribbon Rule.** The ribbon is drawn in steps, never smoothed. A curve would show activity on days that have none.

### Event row

A day is one ruled row. An event inside it has a faint ink ground on hover (4.5%), and the whole event opens the detail sheet. The title carries the focus outline for the full row.

### Posters

In the timeline a poster is 48 by 64px, cropped, at 40% saturation, and returns to full color when the row is hovered. The table has no posters. The detail sheet shows the full poster, uncropped and in full color, up to 288px tall.

**The Empty Poster Rule.** When an event has no poster, its space stays empty so the columns line up. There is no grey box, icon or stand-in image.

### View switch

Two segments, "Timeline" and "Table", in one bordered control. The selected segment is ink with ground-colored text, so it does not compete with the filled button.

### Detail sheet

It opens from the right on wide screens (up to 448px) and from the bottom below 640px. The order is poster, title, facts as a ruled list, description, and one filled link to the ticket page fixed at the bottom. Missing facts are left out.

### Charts

Horizontal bars have the value written at the end. The history strip shows one 4px bar per reading, and a failed reading is a short red bar. Every other bar is lagoon blue.

### Motion

Motion reports a change and stays short: 200ms for ribbon heights, the marker, poster color and sheets, and 150ms for the overlay. With reduced motion, animations and transitions drop to 1ms and loading indicators stand still.

## Do's and Don'ts

### Do:

- **Do** put the date first in every list of events.
- **Do** mark weekend rows with sand in both the timeline and the table.
- **Do** keep posters at 48 by 64px and 40% saturation in lists, and show them in full only in the detail sheet.
- **Do** leave a missing poster, price or time empty.
- **Do** pair every source state with an icon and words.
- **Do** add every public string in English and in European Portuguese, and check that the longer one fits.
- **Do** define both the light and the dark value when adding a color.

### Don't:

- **Don't** use ribbon height for anything except the event count, and don't smooth it.
- **Don't** put a second filled button on a public page.
- **Don't** fill any label other than "New".
- **Don't** put events, statistics or sections in cards. Use rows and rules.
- **Don't** add a colored bar to the side of a row, notice or section. The ribbon's marker and month ticks are measuring marks and stay.
- **Don't** put small introductory labels above headings.
- **Don't** replace a missing poster with a grey box or an icon.
