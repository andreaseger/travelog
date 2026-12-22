# Design language: Transit

Travelog looks like station signage: flat surfaces, square corners, strong ink outlines only where they mean something, one blue for actions and one yellow for "now". Each Stop on the trip has its own line colour, the way a metro line does, so a colour or a two-digit code tells you where something belongs without reading.

- **Drawings:** the design canvas ([Transit page](https://claude.ai/artifact/L1g2DYnkF8vZUyK2mnVSoU)) has a board for each section below, plus key screens. It is private to the owner.
- **Tokens:** [`apps/web/src/design/tokens.css`](../../apps/web/src/design/tokens.css) (CSS variables, for components) and [`tokens.ts`](../../apps/web/src/design/tokens.ts) (raw values for the map style, canvas drawing and tests). Change both together.
- **Why Transit:** [ADR 0004](../adr/0004-design-language-transit.md). Decisions 60–72 in the [decisions log](../spec/decisions-log.md) record each step.

"Travelog" is a working title. The name comes later and won't change anything here; the logo (below) has no letters in it, so it doesn't depend on the name.

## Logo

A white luggage tag on its string, with a band in a Stop line colour (Magenta `#D000CA`), on an ink tile. It says travel first, and the labelled tag says everything is in order. There are no letters in it, so it survives a rename; until there is a name, the wordmark is plain Overpass 800 next to the mark.

| File | Use |
|---|---|
| [`assets/logo/logo.svg`](../../assets/logo/logo.svg) | Master: full-bleed ink square. The OS applies its own rounded or round mask. |
| [`assets/logo/logo-maskable.svg`](../../assets/logo/logo-maskable.svg) | Android adaptive icon: the art sits inside the central 80 % circle, so any mask keeps it whole. |
| [`assets/logo/logo-mono.svg`](../../assets/logo/logo-mono.svg) | One colour on transparent: themed icons, notification badges, pinned tabs. Hole, band and text lines are cut out. |
| `apps/web/public/favicon.svg`, `favicon.ico` (16, 32, 48) | Browser tab. Simplified: no string and no text lines, the tag fills the tile. |
| `apps/web/public/apple-touch-icon.png` (180), `pwa-192.png`, `pwa-512.png`, `pwa-maskable-512.png`, `pwa-monochrome-512.png` | PWA manifest and iOS home screen, rendered from the SVGs above. |

Rules:
- The tile is always ink, in light and dark mode alike.
- The tag stays white with the magenta band. Don't recolour it per trip.
- In the top bar, the mark is a 30 px square tile, with no rounding.
- Keep the 38° tilt and the string; only the favicon drops the string.

## Colour

Colours have roles, and a role is only used for its job.

| Role | Light | Dark | Job |
|---|---|---|---|
| ground | `#FFFFFF` | `#0B0D10` | Page background |
| panel | `#F2F4F6` | `#171B21` | Cards, sheets, side panels |
| ink | `#0F1216` | `#F2F4F7` | Text, strong 2 px outlines, label tabs |
| muted | `#4E5662` | `#A3ACB8` | Secondary text, durations, hints |
| line | `#D8DDE3` | `#2A3039` | Hairlines between rows |
| line strong | `#7D8590` | `#636C79` | Quiet 1 px outlines: fields, secondary controls, cards, pane edges. 3.7:1 on ground and 3.4 / 3.3:1 on panel, so a field's edge meets WCAG 1.4.11 in both modes |
| sign blue | `#0050AA` | `#62A8FF` | Actions and links: primary buttons, selection |
| sign yellow | `#FFC20E` | `#FFC20E` | **Only** Now and Next up: the current Visit, the next Segment |
| focus | `#0050AA` | `#FFC20E` | 3 px focus ring, 2 px away from the element |

**Booking Status** always pairs a word with a fill, outline or dash, never colour alone:

| Status | Light | Dark | Drawn as |
|---|---|---|---|
| Idea | ink | ink | dashed outline |
| Planned | `#9A4F00` | `#FFB547` | solid outline |
| Booked | `#00703A` | `#3DDC84` | fill, with a tick |
| No booking needed | `#00703A` | `#3DDC84` | outline, with a tick (Legs only) |
| Cancelled | muted | muted | outline, struck through |
| Conflict | `#C8102E` | `#FF5C6C` | fill, with a warning sign |

Banner tints: info `#E5EEF8` / `#0E2238`, Conflict `#FDE4E7` / `#3A1418`. The dark tints were added at handover and pass AA with their text colour.

**Stop line colours.** Twelve colours spaced evenly in OKLCH, assigned in this order and repeated after Stop 12. Each passes 4.6:1 with white text and 4.2:1 against the dark ground. A Stop shows its colour as a two-digit code (`04`) with white text, so two similar colours are still told apart by number.

| # | Name | Hex | # | Name | Hex |
|---|---|---|---|---|---|
| 01 | Green | `#018823` | 07 | Indigo | `#5A60FF` |
| 02 | Violet | `#9B40FF` | 08 | Vermilion | `#CF4802` |
| 03 | Amber | `#A96503` | 09 | Teal | `#048474` |
| 04 | Cyan | `#058196` | 10 | Rose | `#E5016B` |
| 05 | Magenta | `#D000CA` | 11 | Blue | `#0178CE` |
| 06 | Olive | `#727B01` | 12 | Red | `#EB0027` |

Rules: one primary (blue) button per view. Yellow is never decoration. Stop colours appear only on things that belong to that Stop: its code, its Visit pictograms, its Hops on the map.

## Type

- **Overpass** (400–900) for everything. It descends from the US highway sign typeface.
- **Overpass Mono** (400–700) for anything you compare down a column: times, codes, money.
- **Noto Sans JP / KR / SC** (400, 700) for place names in local script, chosen by the `lang` attribute on the element. Every local name must carry its `lang` tag. Traditional Chinese and other scripts are added when a trip needs them.

| Style | Desktop | Phone | Weight | Use |
|---|---|---|---|---|
| Display | 56 / 60 | 40 / 44 | 900 | Trip title, empty states |
| Heading 1 | 32 / 36 | 26 / 32 | 800 | Stop and Day titles |
| Heading 2 | 22 / 28 | 20 / 26 | 800 | Sections, the Next up place |
| Heading 3 | 17 / 24 | 17 / 24 | 700 | Card and row titles |
| Body | 15 / 22 | 16 / 24 | 400 | Notes and descriptions |
| Small | 13 / 18 | 14 / 20 | 400–600 | Meta, durations, hints |
| Label tab | 12 / 16 | 12 / 16 | 800 caps | Section labels, Next up |
| Mono large | 24 / 28 | 28 / 32 | Mono 700 | Next up time, departure |
| Mono | 14 / 20 | 15 / 20 | Mono 400–600 | Times, codes, money in lists |

Body text is larger on the phone because it is read while walking.

- **Place names:** English name, then the local script on the same line one weight lighter (`Sensō-ji 浅草寺`). When space is tight, put the local script and romanisation on a second line.
- **Numbers:** 24-hour clock with two digits (`07:30`). Durations as `2 h 35`, or `35 min` under an hour. Local currency first, then EUR (`₩59,800 · €41`). Days as `Day 21 · Tue 21 Apr`.

## Icons and pictograms

Material Symbols Sharp, weight 500. Pictograms (an Idea or Visit's category on a coloured tile) use the filled style. Names are in `ideaCategoryIcons` and `transportIcons` in `tokens.ts`.

Idea categories: Food, Café, Bar, Temple, Museum, Park, Hike, Diving (scuba and freediving), Beach, Viewpoint, Shopping, Activity, Photo spot, Stay. Users can add more later; a new category needs a name and a Material Symbol.

## Layout

- **Spacing:** a 4 px scale: 2, 4, 8, 12, 16, 24, 32, 48, 64.
- **Strokes:** three weights, so a screen full of fields stays calm, in dark mode too. No shadows anywhere; separation comes from outlines and a scrim.
  - **Strong**, 2 px ink (`--outline`): primary buttons, pressed and selected states, focus rings, the metro line and its stations, map markers, status chips, and things that must read as objects: the ticket card, menus, dialogs, sheets and the City list floating over a form.
  - **Quiet**, 1 px line strong (`--outline-quiet`, `--line-strong`): text fields, selects and the calendar, secondary and icon buttons, filter chips, segmented switches, cards in lists, section and pane edges, dashed empty states. Hover raises a quiet outline to ink; pressing or selecting fills it with ink.
  - **Hairline**, 1 px line (`--hairline`, `--line`): between rows.
- **Corners:** 2 px for chips, tabs and codes; 4 px for buttons, inputs and markers; 6 px for panels and sheets. Round only for station dots.
- **Touch targets:** 44 px minimum everywhere. Rows are 56 px on the phone and 40 px on the desktop.
- **Layers:** page, sticky bars, map controls, sheets (over a 40 % ink scrim on the phone), dialogs, toasts.

| Width (CSS px) | Layout |
|---|---|
| < 600, phone | One pane and a bottom tab bar (Today, Route, Out now, Inbox, More). Out now is the map tab with a bottom sheet over it, and details open as a full-height sheet. A day pager under the top bar offers Today, Tomorrow, the day after and all days, and swiping also changes the day. |
| 600–1023, tablet | List (360) and map side by side. Details slide over the map from the right. |
| 1024–1439, desktop | List 360, map (at least 400), detail 360. With nothing selected the detail pane closes and the map takes the space. |
| ≥ 1440, wide | The same three panes at 400, flexible, 400. |

The desktop top bar has: the app mark, a breadcrumb (Trip › Destination › Day), a **Route** button (the way back out of a Stop), a strip showing the route (a click opens that Stop), the sync pill, search and share.

**Foldables** (designed for book-style phones such as the Galaxy Z Fold 8): the cover screen (about 416 × 660) gets the phone layout. The inner screen (about 880 × 660) gets the tablet layout. When the browser reports two screen segments, the split between panes follows the fold, using the CSS viewport-segment variables. Folding or unfolding keeps the same day, selection and scroll position. These sizes are estimates; check them on a real device.

## Components

- **Buttons:**
  - Primary: sign blue fill, at most one per view.
  - Secondary: quiet outline, ink on hover.
  - Quiet: blue text.
  - Danger: quiet-weight red outline.
  - Disabled buttons say why, and offer an alternative when there is one.
- **Inputs:** 44 px high, with the label above.
- **Chips:**
  - Two sizes. 28 px (12 px caps, 16 px icon) next to headings and in detail panes; 22 px (11 px caps, 14 px icon) inside rows, lists and tables, on desktop and phone.
  - In a row, the status chip is the last item and its right edge lines up with the row's content edge, so the chips in a list form one column. A highlighted row stretches its background outwards instead of moving its content inwards.
  - Status chips: see the colour section.
  - Filter chips can show a count.
  - Priority chips: Must do is filled ink, Want has an ink outline, Maybe has a dashed muted outline.
- **Rows:**
  - Time in mono.
  - Pictogram tile in the Stop's colour.
  - Title and a muted meta line.
  - A trailing action or badge.
  - Done rows go muted and get an ink tick.
- **Overlays:**
  - Menus for most choices. Dialogs only for choices with consequences.
  - Toasts say what just happened and offer Undo.
  - Banners stay up while something is still true: offline, syncing, Conflicts.
- **Moving a Visit to another day:**
  - Desktop: drag it onto the day pager or into another day's column.
  - Phone: the row menu, or long-press then let go without dragging.
- **Reordering a day:**
  - Drag any Visit row (by its handle, or long-press on the phone). The old slot stays as a dashed gap, and a 4 px sign-blue line marks where it will land.
  - Arrival times update while you drag, and changed times stay marked for 3 s after the drop. Anchors never move.
  - Keyboard: Space lifts and drops, arrows move, Esc cancels. The row menu also has Move up and Move down.
- **Next up card:**
  - Yellow top edge and a "Next up" label tab, with times in mono large.
  - For a Segment: ticket details (car, seat, platform) in mono, plus Show ticket and a button for directions to the station.
- **Show driver:**
  - Full ink screen. The local-script name very large, the address below it, and a polite line for the driver.
  - The English name stays small at the bottom.

## Map

- **Base map:** a Google cloud map style in greys, with pale water and parks, in light and dark (`mapStyle` in `tokens.ts`). Only Travelog's own lines and markers carry colour.
- **Day map:** Hops are drawn in the Stop's line colour: walking as dots, transit as a 6 px solid line, taxi or car as a 4 px solid line.
- **Route map:** Legs are drawn in ink. Legs that are booked or need no booking are solid, planned ones dashed and ideas dotted; flights are arcs. A selected Leg turns sign blue.
- **Markers:**
  - Stay; Visit (Stop-colour tile with its order number); Next up (the only yellow one); done (grey).
  - Selected (double ring); Idea (dashed outline; a small grey dot where it is only background, as on the Route); cluster (dashed square with a count, for Ideas too close to tell apart); you-are-here.
- **Places and attribution:** Google's own place icons are hidden by default. A layer switch makes them tappable so they can be added as Ideas. Google's attribution is always visible.
- **List view:** every map has a list next to it that holds the same information.

## Sync, offline and Conflicts

- **Sync pill in the top bar:** synced (with a time), syncing, offline with waiting edits, or failed with a Retry.
- **Offline edits:** they work, and are marked "waiting" until the server has them.
- **Actions that need a connection:** disabled, with the reason given.
- **The same field changed on two devices:** the newer version wins and the other stays in History, with a visible note.
- **Conflicts:** a review list with a Fix action for each.
- **Travel times:** show where they came from, and `≈` marks an estimate.

## Motion and accessibility

- **Durations:** 100 ms for a press, 150 ms for a fade, 200 ms for a panel, 250 ms for a dropped row settling into place.
- **Easing:** enter uses `cubic-bezier(0.2, 0, 0, 1)` and exit uses `cubic-bezier(0.3, 0, 1, 1)`. No bounce or overshoot.
- **What moves:** only the thing you moved, along the path your finger or cursor took.
- **Reduce Motion:** slides become instant, fades stay under 100 ms, the map jumps instead of flying, and skeletons stop pulsing.
- **Accessibility:**
  - Every text pair passes WCAG AA.
  - Colour is never the only signal.
  - 44 px targets and a visible focus ring.
  - Screen-reader names for rows and markers, and `lang` tags on local script.
  - Layouts reflow up to 200 % text size.
  - Everything can be reached by keyboard.
