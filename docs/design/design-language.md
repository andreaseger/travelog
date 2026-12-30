# Design language: Quiet

The interface stays out of the way, so what you look at is the trip: the places, the days, the map. Everything the app adds (bars, borders, buttons, labels) is there only when it carries information or you are about to use it.

Two rules decide most questions:

1. **More ink means more certain.** A booked thing is solid, a planned one is an outline, an idea is dotted. What is behind you is grey.
2. **Colour appears for two things only: now (blue) and a problem (red).** Stops may have colours too, if you turn that on in Settings, and the ground of the map, if you pick that as a map layer.

- **Drawings:** the design canvas ([Quiet page](https://claude.ai/artifact/L1g2DYnkF8vZUyK2mnVSoU#page-quiet)) has a board for each section below and the key screens, light and dark. It is private to the owner. Where a board and this document disagree, this document wins; the boards don't show the Ideas view, Stopovers or settings that inherit.
- **Tokens:** [`apps/web/src/design/tokens.css`](../../apps/web/src/design/tokens.css) (CSS variables, for components) and [`tokens.ts`](../../apps/web/src/design/tokens.ts) (raw values for the map, canvas drawing and tests). Change both together.
- **Why Quiet:** [ADR 0007](../adr/0007-design-language-quiet.md). It replaces Transit; decisions 60–75 in the [decisions log](../spec/decisions-log.md) describe Transit and hold only where this document repeats them.

## Colour

| Token | Light | Dark | Job |
|---|---|---|---|
| `--ground` | `#FFFFFF` | `#101010` | The page, panes, menus, dialogs |
| `--panel` | `#F4F4F4` | `#212121` | Fields, secondary buttons, the selected row, filter or day |
| `--ink` | `#111111` | `#EDEDED` | Text, icons, the primary button, anything arranged |
| `--muted` | `#5A5A5A` | `#A8A8A8` | Second-line text, local script, things that are done |
| `--line` | `#E2E2E2` | `#2C2C2C` | Hairlines between rows and panes |
| `--rule` | `#858585` | `#7A7A7A` | The line under a field, the outline of a menu, an empty checkbox |
| `--past` | `#8F8F8F` | `#6E6E6E` | Nights, markers and map lines behind you. Never text |
| `--free` | `#DCDCDC` | `#3A3A3A` | A night without a Stay, a free day. Never a line or text |
| `--now` | `#2B50FF` | `#8FA2FF` | Today, tonight, Next up, where you are. Nothing else |
| `--on-now` | `#FFFFFF` | `#101010` | On a `--now` fill |
| `--problem` | `#C4231A` | `#FF7D73` | Conflicts, errors, the step that confirms deleting |
| `--on-problem` | `#FFFFFF` | `#101010` | On a `--problem` fill |
| `--problem-tint` | `#FCEBE9` | `#2E1614` | The Conflict banner |
| `--land`, `--sea`, `--road` | `#EDEDED`, `#FAFAFA`, `#FFFFFF` | `#1F1F1F`, `#141414`, `#2C2C2C` | The map |

Text pairs pass WCAG AA in both modes, on ground and on panel. `--rule` is at least 3.3:1 on both.

Links and actions are ink, not blue: a text button is weight 600, a link in running text is underlined.

**Hover and press** are mixed, not separate colours: a panel fill mixes in 8 % ink on hover and 16 % when pressed; the primary button mixes in 18 % and 32 % ground. A hovered row is half panel, half ground.

### Coloured Stops

A personal setting (Settings › Appearance › Stops), **Monochrome** by default. It belongs to the person, not to the Trip, so two people on one Trip can differ. Share links are always monochrome.

When on, Stops take four colours in turn, by Stop number:

| Token | Light | Dark | Stops |
|---|---|---|---|
| `--stop-1` green | `#1B7F3B` | `#57C27A` | 1, 5, 9 … |
| `--stop-2` magenta | `#B0189B` | `#F58BD6` | 2, 6, 10 … |
| `--stop-3` ochre | `#8A6A00` | `#D9BC3F` | 3, 7, 11 … |
| `--stop-4` teal | `#00717A` | `#3FCBC6` | 4, 8, 12 … |

- A night without a Stay is a light tint of the colour (28 % on ground, `--stop-free`); behind you it is `--free`.
- The colour replaces ink on the Stop's night blocks, its number tile on the map and its Hops. Nothing else changes: past stays grey, now stays blue, text stays ink.
- All four are at least 5:1 on ground. Neighbours stay apart, also from `--now` and `--problem`. Teal and green look alike to some colour-blind people, so the Stop's number is always there too.
- No Stop is ever blue or red.

## Type

**Inter** for everything, **Noto Sans JP / KR / SC** for local script, chosen by the `lang` attribute. Every local name carries its `lang`. Weights are 400 and 600 only. No capitals for labels, no mono.

| Style | Desktop | Phone | Weight | Use |
|---|---|---|---|---|
| Time | 64 / 68 | 64 / 68 | 600, −0.02 em | The Next up time on the phone |
| Heading 1 | 28 / 34 | 28 / 34 | 600, −0.02 em | The page, day, or thing in the detail pane |
| Heading 2 | 18 / 24 | 20 / 26 | 600, −0.01 em | A Stop in the Route list, a section |
| Row title | 14 / 20 | 16 / 24 | 600 | Places, Visits, Stays |
| Body | 14 / 20 | 16 / 24 | 400 | Everything else; 15 px in fields on desktop |
| Small | 13 / 18 | 14 / 20 | 400 | Second lines, durations, field labels |
| Tiny | 11 / 14 | – | 400 | Only the dates under the night bar, and map credits |

- **Place names:** the name in 600, then the local script on the same line in 400 and muted (`Shitenno-ji 四天王寺`). In the detail pane and in Next up it goes on its own line. When a row is too narrow, the local script is cut before the name.
- **Local names** follow the Trip's setting for local names; a Trip without one shows none, and nothing reserves space for it.
- **Figures** are tabular (`tnum`) only where they stand in a column or change in place: times in a day, the day bar, the calendar, Next up. Elsewhere it widens hyphens and dates.
- **Numbers:** 24-hour clock (`07:30`), also in the fields where a time is typed and in every browser: `9`, `930` and `09:30` all work. `2 h 35`, `35 min`, `Tue 21 Apr`, `19 – 26 Apr`. A price in another currency has the converted one after it, muted: `¥1,280 · ≈ €165`.

## Status

Five shapes, 10 px, at the right edge of a row, in one column:

| Status | Mark | Leg on the map | Night |
|---|---|---|---|
| Booked | filled circle | solid | filled block |
| No booking needed (Legs) | circle with a tick | solid | – |
| Planned | outlined circle | dashed | outlined block |
| Idea | dotted circle | dotted | – |
| Cancelled | circle, struck through | none | – |
| **Conflict** | red triangle, instead of the mark | red | a triangle after the Stop's name |
| No Stay yet | – | – | light block (`--free`) |

- In a list the mark stands alone. Its tooltip has the word and what helps ("Booked · DEMO-OSA-3307", "Planned, not booked yet"), and it is the mark's accessible name.
- Pages about one thing, and the status picker, show mark and word, so the marks can be learned. A phone has no tooltips: a row opens the page that has the word.
- Marks of things behind you are grey.
- **A Conflict always says why in words**, beside the triangle, or in its tooltip where there is no room (the night bar).

## Icons and words

Material Symbols Sharp, weight 300 (400 when filled), 20 px (18 beside small text, 24 on the phone), in ink or muted and **never on a tile**. Filled only on map markers and in the selected phone tab.

An icon stands alone when it repeats down a list or everyone knows it, and then always has a tooltip (hover after 0.4 s, at once on keyboard focus) and an accessible name:

- `add`, beside the heading of the list it adds to · `edit` · `delete` · `more_horiz` · `close` · `tune` for filters
- `cloud_done` synced · `lock` a fixed time · `bedtime` nights (after the number)
- a checkbox at the end of a Visit's row: empty is not done, ink with a tick is done, grey on a past day like its nights; pressed again it takes that back
- the way of travel between two Visits, with a small arrow that opens the choices

Words stay for:

- what changes the Trip: Save, Cancel, Select, Remove
- what you press outdoors: Navigate, Show driver
- where you are: Route, the names in the night bar, the phone's tabs
- Must, Want, Maybe: plain text in the second line, Must in 600
- Next up, Today, tonight, and what a Conflict is

Skip and "Move to another day" are the exception in a day, so they live in the row's ··· menu.

Idea categories and their symbols are `ideaCategoryIcons` in `tokens.ts`; ways of travel are `transportIcons`.

## Layout

- **Spacing:** 4 px scale: 2, 4, 8, 12, 16, 20, 24, 32, 48. Panes have 20 px at the sides, on the phone too.
- **Separation:** first space, then a hairline. No cards in lists, no boxes in boxes, no shadows.
- **Outlines:** 1 px `--rule` around what floats (menu, popover, dialog, sheet), 1 px `--line` around map controls. **2 px ink is only the focus ring, a selected marker, a dragged row and the underline of the current tab or day.**
- **Corners:** 4 px everywhere; round for the Stay marker, clusters, you, switches and radio buttons.
- **Heights:** top bar 56, buttons 36, fields 44, rows by content with 8–12 px above and below. On the phone: main buttons 48, icon buttons and everything else you tap at least 44.
- **Panes:** list 400, map, details 400. Below 1440 px the panes are 360, below 1024 the details slide over the map. Closing the details gives the map the space. Breakpoints and foldables as before (decisions 63, 64).

### The top bar (desktop)

From left to right: **Trip name** (opens All Trips) · **Route** · **night bar** · **sync** · **menu**.

- No logo here. It is on the Trips page, on sign-in and on the app's icon.
- The night bar is the way to a Stop and from one to the next. Which Stop you are in stands at the top of the list pane: as its heading when all of it is shown, above the date on a day (a link to all of it).
- Route has a 2 px ink underline on the Route itself only. From inside a Stop it is the way back.
- The Route page's own tabs (Route, Ideas, To-dos, Notes) sit at the top of its list pane, in the same tab style.
- **Sync is always there, in the same place.** Synced is only a muted cloud with the time in its tooltip. Saving is an icon. Anything that needs you gets words: "2 waiting", "Offline · synced 08:12", "Sign in again to send 2 changes", and in red "1 change not saved".
- **Menu** (`menu`): Inbox with its count, Share this Trip, Trip settings / All Trips, Settings / Sign out. Outside a Trip only the last three.

### The night bar

One block per night, so a long Stop looks long. It takes the free width of the top bar.

- Each Stop has its number and name above the blocks, its first date below (plus the number of nights from ten on, plus "tonight" in blue).
- **The name opens the Stop. A block opens that day.** The tooltip of a block says "Wed 22 Apr · Osaka"; the block grows from 8 to 12 px and gets a ring. The clickable area is larger than the block, across its gap and up and down.
- Blocks are filled or outlined by the Stay's Booking Status, grey when past, blue for tonight (12 px high). **A night without a Stay is a light block of the same size**, so the nights can be counted at a glance; it stays light when it is past, so grey means that there was a Stay. A free day inside a Stop is drawn the same way.
- A Stop too narrow for its name shows only its number; the name is in the tooltip.
- **Stopovers have no night and so no block.**
- **Inside a Stop the bar zooms in and becomes the scope row:** ‹ 2 Busan · **3 Osaka** (all of it, with its nights and "3 open") · one entry per day (weekday and date, a bar, and one line: "Travel Day", "2 Visits", "Nara", "Free") · 4 Kyoto ›. The chosen scope is underlined. Visits can be dropped on a day. There is no second row below the top bar.
- **Names come first:** a Stop with few nights gets as much room as its name needs and wider blocks with it, the longest Stops first while there is room.
- **Not decided:** very long Trips. Until then, blocks shrink to 6 px, and then the bar scrolls sideways by itself, with the current Stop in view.

### The phone

No night bar. Tabs: Days, Route, Ideas, Inbox, More, each an icon with its word, the current one filled with an ink line above. Sync is at the top right of every screen. A Stop in the Route list has its blocks, the number of nights and the moon. In a Stop, its days are a row that scrolls sideways and leads to them in Days. **More** has what the desktop menu has, plus To-dos and Trip notes.

**Days** is a map with a sheet over it. Every day of the Trip is in a row that scrolls sideways, the chosen one underlined, today in blue. The sheet has a handle and three heights: half, full, and one line. It is ground with a hairline, no shadow. Two tabs with counts, Plan and Nearby; the handle and the tabs stay while the list scrolls. A Gap is a muted row with `add`, and never a box.

## Components

- **Buttons:** *primary*, ink fill, at most one per screen and none if nothing stands out; *secondary*, panel fill; *text*, weight 600; *icon*. Deleting is a text button or icon in ink; red (text, or a red fill in the dialog) only in the step that confirms. Busy keeps the width and says "Saving…". A disabled button says why.
- **Fields:** panel fill with a 1 px `--rule` under it, 13 px label above. Focus: ground fill and one 2 px ink ring, no second ring. Wrong: 2 px red line, triangle and a sentence that says what to enter. Disabled: dashed line.
- **Choices:** segments (2–4 options; the chosen one in ink fill; four that don't fit in one row stand two by two), filters (text; pressed ones on panel, with counts), checkbox, radio, switch.
- **Rows:** a hairline between them, icon or time on the left, title and one second line, one action on the right. Selected is panel fill, across the full width. A Visit has its done box before the ··· menu (not when skipped; a Stay has none), and done its words are muted. Where nothing can be ticked (All, a Share link) a tick stands in for the category. Waiting to sync says "waiting" with `cloud_upload`.
- **Label and value** in details: two columns with hairlines, muted label, 600 for what matters. Empty values are left out, not shown as "–". A value you need elsewhere (booking reference, address) has a copy button (`CopyButton`), and a toast says that it was copied. What comes from a place's source is credited once, muted, below the last such value.
- **Details** open beside the list and the map (a sheet on the phone), one at a time. A second click on the row or marker, the close button and Escape close them, and the focus goes back to where they were opened. Inside the details of something larger (a Stay in its Stop on the Route) an arrow leads back. Editing replaces the content below the head; Save and Cancel lead back to it. Escape never throws away a form.
- **A Document** opens over the map with the details still beside it, below 1024 px and on the phone over the whole screen. A bar with its title, zoom and close; the pages on panel, white also in the dark, because paper is. A file that is kept on the phone has a muted `download_done` before its ··· menu.
- **Menus** for actions on one thing, **sheets** for the same on the phone, **dialogs** only for what Undo can't bring back. A dialog dims the page, a menu doesn't.
- **Toasts:** ink fill, bottom centre, 6 s, with Undo. **Banners** stay while something is true, one at a time, a Conflict first.
- **Empty:** what the place is for and the next step, in two lines of text. **Loading:** panel-coloured bars after 0.3 s, no shimmer.
- **Dragging:** the row gets a 2 px ink outline, a 2 px ink line with a dot shows where it lands, times update meanwhile. The ··· menu does the same without dragging, and so does the keyboard (decision 67).
- **Next up (phone):** on the full sheet "Next up" and the time in blue, large, the name in Heading 1, the local script below, how to get there, then Navigate (primary), Show driver, the done box, ···. On the half sheet the time is in the first line and the name in Title, so the rest of the day is in sight.
- **Show driver:** ink on ground, no colour, the local name as large as it fits.

### Pictures

- **Large** at the top of what it shows, from edge to edge above the heading: 168 px high, 120 where the page is about more than looking. The credit stands on it at the bottom left, 12 px in white on a black shade, the same in the dark; the button to change it at the top right on ground.
- **Small** in the lists of Trips, Stops and days: 72 × 48, 48 × 48 for a day, 112 × 72 for a Trip on the desktop. No credit there; it is one tap away. Never in the rows of Visits or Ideas.
- **Its own colour stands in** until it is there, or without a connection. No shimmer, no placeholder drawing, and nothing at all where no Picture was picked.
- Pictures are the one place with colours of their own. Nothing else takes a colour from them, and no words of ours stand on them.

### The Route list

- A Stop: its number (18 px, muted), name, dates at the right; below, its night blocks and the number of nights with a moon; then its Stay with its mark.
- A Leg: icon of travel, times, a muted "2 h 40 · +1 option", its mark.
- A **Stopover** sits inside its Leg, between the two rides: a 10 px square at the place of the number, filled ink when it has Visits, outlined when it is only set, grey when past, then its name in 400. It never has a number.

### Settings

Two pages, named by who they are for:

- **Trip settings** (menu, and More): this Trip, shared by everyone on it. Trip, Defaults, People, Share link, Calendar, Export.
- **Settings** (menu, and More): yours, on every Trip. Appearance (theme, Stops), This device (map app, offline), Defaults for all Trips, Account (passkeys), Agents, About.

What the operator of the server sets (allowed emails, mail) stays in environment variables.

Both have the section names at the left on desktop, sections separated by hairlines with their name and one sentence in a first column, fields in the second. The black button stays unused: changes save by themselves, with a toast that says for whom. Only the Trip's dates have a (secondary) "Save dates": a new start can move everything with it.

**A setting that inherits** (All Trips → Trip → Stop) shows the value it has, never an empty field:

- *Inherited:* the value in muted 400, and below it "From Settings" or "From Trip settings" (a link there).
- *Its own:* a value that differs from the inherited one (the same value stored again counts as inherited, but stays stored): in ink, and below it a text button that names the result: "Back to 130 km".

## Map

- **The ground is grey** and without labels that compete, so the trip is the darkest thing on it: land, sea and road tokens above, for the open map and any other source. The source's credit is always visible, at the bottom left; on the phone right above the sheet. Railway lines are clearly lighter than Hops behind you.
- **Stops:** 24 px tiles with the number, ink; where you are blue; behind you ground with a `--rule` outline. A Stopover is a 10 px square on the line.
- **Legs:** 1.5 px ink, solid, dashed or dotted by status, flights as arcs, bent through Stopovers. Behind you grey. Selected 4 px, still ink.
- **Ideas and Visits:** 28 px tiles.

| Marker | Drawn as |
|---|---|
| On a day (All), later that day (one day) | ink fill, with its category or its order number |
| Next up | blue, 36 px, with its number |
| Done | grey fill with a tick |
| No day yet | ground, dashed ink outline |
| Visited on an earlier Trip, no day yet | ground, dashed `--past` outline, muted icon |
| On another day | ground, `--rule` outline, muted icon |
| Stay | round, 36 px, ink fill, `bed`, a 3 px halo in ground, its name in 600; grey when it is behind you |
| Stay, not booked yet | the same with ground fill and a 2 px ink outline |
| Several close together | round, where the first one is, with the count: dashed like an Idea without a day; ink only when one of them has a day |
| Selected | 36 px, 2 px ink ring with a gap |
| You | blue dot with a pale halo |
| As background on the Route | 6 px dot in `--past` |

- **Hops:** ink; walking as dots, transit and car solid (3 px). The next one blue, those done grey.
- **Reach:** a thin `--rule` ring, dashed, only while you change it.
- Names beside markers are ink, 13 px, 600 for the selected one. They stay clear of each other, of Stops, groups, Hops, the route line and the zoom buttons; one without room is left out, the less important first. Only the name of a Stop or Stopover may cross the line, when no other side is free. A Visit still to come gets its name before done places, cut short if need be. Places done on other days show theirs only when selected.
- The Stay stays where it is and lies above Visits and Ideas, below what is selected or pointed at: Visits it would cover stand beside it. Its name comes before theirs. Every map has its list beside it (on the phone, one tap away).

### Map layers

The first of the map's buttons (`layers`) opens a small popover: **Quiet**, **Natural**, **Outdoors** or **City**, and **Public transport**. The choice is kept on the device, holds for every map at once and is also in Settings under This device; the Android app has the same choices in a sheet from the map's button and under More. Quiet without public transport is the default. **Only these layers bring colour to the ground**; the trip on it is drawn as everywhere else.

- **Natural** (`mapGrounds` in `tokens.ts`, light and dark, like the two below): woods, grass, parks, sand and farmland, blue water with its names, an edge on major roads. What is behind you gets a stronger grey, so that it keeps 3:1 on green and blue, and the halo of names is the new land colour.
- **Outdoors**, for nature: the shade of the hills, bare rock, ice and wetlands, paths as brown dashes from zoom 12, peaks with their height, nature reserves with an edge and a name, huts, campsites and viewpoints by name.
- **City**, for towns: buildings and an edge on every street, tints for shops, industry and schools, street names from zoom 13.5, neighbourhoods and sights by name earlier. Green and water are paler.
- **Public transport:** railways between towns in violet (`railway`), 2 px with a thin casing. From zoom 10.5 to 12 they turn into thin muted lines, because in a town the subways have the colours; sidings stay thin and grey. **High-speed railways** are teal (`highSpeedRail`), up to 2.8 px, and on the map of a whole country too, where the tiles have no others (those come at zoom 8); in a town they are grey like the rest. Subway, light rail, monorail and tram lines in the colours of their signs, 3.5 px with a thin casing, over the roads and under our own lines and markers. The line's sign (M, 2) stands on it on a patch of its colour. A colour that the ground would swallow is mixed with ink, a line without one is muted. Stations get a dot and their name, muted.
- The lines are those around a Stop's Destination, so a map of a Stop or a day has them. The Route map and a Share link show railways and stations only.
- While lines load or can't be had, the popover says so quietly, and the map works on.
- Small maps that only show follow the style but have no button. Google's map stays grey and shows its own transit layer. The schematic map has no layers.

## Motion and accessibility

- 100 ms for a press, 150 ms for a fade, 200 ms for a panel, 250 ms for a dropped row. No bounce. With Reduce Motion, slides are instant.
- **Focus:** one 2 px ink ring, 2 px away (inside the edge for rows), only for the keyboard (`:focus-visible`) and in fields.
- Status and now are never told by colour alone: shapes for status, words ("Today", "tonight", "Next up") or a larger size for now.
- Every mark and icon has an accessible name; every block of the night bar has its day and Stop.
- Text can grow to 200 %. Everything works by keyboard. In bright sun, light mode is the better one; Next up is large for that reason.

## Logo

The luggage tag (decision 74), without letters. In the app it is one colour, an ink tile with a tag in ground, so it follows light and dark (`Logo` in `apps/web/src/components/`). The files in `assets/logo/`, the browser tab and the home screen icons keep the magenta band.
