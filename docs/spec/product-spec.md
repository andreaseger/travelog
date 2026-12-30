# Travelog: product spec

Status: built, for the first release (written 2026-12-17, kept up to date since). Tech stack: [ADR 0003](../adr/0003-typescript-stack-bun-hono-drizzle.md).
Vocabulary: [`/GLOSSARY.md`](../../GLOSSARY.md). Why each choice was made: [`decisions-log.md`](decisions-log.md) and [`docs/adr/`](../adr/). Research: [`docs/research/`](../research/).

## 1. What it is

A self-hosted planner for **long, multi-city trips**, built for one traveller (plus one or two Co-editors). You plan at two zoom levels and use it from your phone during the trip:

1. **Route:** the Stops in order, the Legs between them, how many nights in each, and where you sleep.
2. **Stop:** the Ideas for the city, pinned on a map, and the Day Plan of each of its days, from the Stay and back with travel times between Visits. One view, on all of the Stop or on one day (decision 80).

On the trip, the phone opens on **Days**, on the current date, works offline for reading, and saves new finds to the **Inbox** in one tap from the phone's share menu.

### Problems it solves (from the Wanderlog teardown)

- Wanderlog loads a whole 51-night trip at once: about 3 MB of data, and 20–25 seconds before the page settles. → Load one Stop at a time, and keep a small offline copy.
- There is no city level: cities appear only as day headings, and idea lists had to be split per country by hand. → Destination and Stop are real entities.
- Trains exist only as free-text notes. → Every kind of Leg is structured, made of Segments.
- On the phone there is no "where am I today" and no easy hand-off to navigation. → The phone opens on today's Day Plan, plus "open in Google Maps" on every Visit.
- Copying places into Google Maps lists by hand was tedious. → KML export to Google My Maps, plus a Google Maps link on every place.

### Who it's for

- **Owner:** you. Plans on a desktop or tablet and travels with a phone.
- **Co-editor:** a travel partner who can edit. No live cursors; edits merge so nothing gets lost.
- **Share link viewer:** family and friends, read-only, with private details hidden.
- **Agent:** Claude or another AI agent working through MCP. It reads the trip, enters bookings from confirmation emails, and proposes Leg Options and Day Plans.

## 2. Domain model (summary)

```
Idea (location? · category · duration · opening hours · notes · links)  ← one list for all Trips, ADR 0010

Trip ── starts/ends at Home
 ├─ what it says about an Idea (priority · kept with a Destination? · hidden? · own notes and duration?)  ← ADR 0010
 ├─ Destination (city/area; notes, reach, currency, travel mode)  ← ADR 0001
 ├─ Stop (Destination, arrive date, depart date)     ← ordered; Seoul can appear twice
 │   └─ Stay (0..n; check-in/out time, address, booking status, price)
 ├─ Leg (from Stop → to Stop)
 │   └─ Leg Option (1..n, one selected; booking status, price)
 │       └─ Segment (1..n: flight | train | bus | ferry; carrier, number, from/to hub, local times+tz, seat, ref, ticket)
 │           └─ Stopover between Segments → a Destination
 ├─ Day (calendar date, derived) ── Day Plan
 │   └─ entries: Visit (→ Idea) | Segment block | check-in/out block | note
 │        with Hops between them (mode, duration, source: Google or estimate or manual)
 │        Anchors = entries with a fixed time
 ├─ To-do (generated from gaps/Conflicts, or manual; due date may be relative)
 ├─ Inbox item (link/note waiting to become an Idea)
 ├─ Document (link to a file in Paperless) → Stay | Leg Option | Idea | the Trip       ← ADR 0008
 └─ Notes (Trip-level markdown)
```

Rules worth spelling out:

- **Days are derived** from the Trip's dates, so they never drift. A Day knows its Stop or Stops from the arrival and departure dates. A **Travel Day** is a Day on which a selected Leg Option has a Segment.
- **An Idea can be scheduled more than once.** It stays an Idea and says on which days it is. Removing a Visit never deletes it, nor does deleting a Stop or Destination.
- **An Idea belongs to its spot on the map, and all Trips share it** ([ADR 0010](../adr/0010-ideas-are-shared-by-all-trips.md), with the rules of [ADR 0006](../adr/0006-ideas-belong-to-the-trip-and-the-map.md)). A Trip shows the ones near its Stops and those it added itself; it can hide one, with its Visits. Its notes and duration are the shared ones unless the Trip has its own. It says "visited on Kansai 2025" once a Trip that had it on a day is over. In the city means within 20 km of the Destination; near means within its reach, 130 km unless changed (for all Trips, the Trip or the Destination). "Keep with Kyoto" counts an Idea as in Kyoto wherever it is.
- **Day Trips and Stopovers** follow from the Visits. A day with Visits outside the city says "Day trip · Mutianyu"; on a Travel Day, Visits away from both cities say "Stopover · Himeji", also in the opposite direction. A Stopover can also be set on the Leg before anything is planned there; it and Visits within 20 km of it are one Stopover. An area is named after a known city only if an Idea lies within 10 km of it, otherwise after its most important Idea (Shirakawa-go, not Nanto). The airport or station of the day's Leg is neither. A Visit beyond the reach is a Conflict until you say it is a day trip.
- **Times:** every time is stored as local time plus an IANA time zone, taken from the place's coordinates. Segments show both ends ("dep 19:25 VIE · arr 14:15+1 ICN"). A Leg that crosses into another time says so: "clocks +8 h" in its row, "Clocks go forward 8 h" in its details.
- **Booking Status:** idea → planned → booked (→ cancelled), on Leg Options and Stays. A Leg Option can also be **No booking needed** (the ticket is bought on the spot): it counts as settled, asks for no booking and causes no Conflict.
- **Costs:** a price and currency on Stays, Leg Options and Visits. A new price starts in the currency set for its place (a Leg Option's is that of the Stop it leaves); any price can use another, and changing the setting never changes a price. Totals are in the Trip's currency for totals, converted at the exchange rate for that date. A price in another currency has about how much that is next to it ("¥1,280 · ≈ €8"), also while typing and offline, at the latest known rate; without a rate nothing is shown.
- **Settings inherit** (decision 84): all Trips → Trip → Stop. A level counts as having its own value only when it differs from the one above; it says where a value comes from, and can go back to the one above.

| Setting | All Trips | Trip | Stop |
| --- | --- | --- | --- |
| Day trip distance (reach) | x | x | x |
| Currency for new prices | x | x | x |
| Travel mode (how Hops are taken) | x | x | x |
| Currency for totals | x | x | |
| Local names (languages to show) | x | x | |
| When days start (a single day can differ) | x | x | |
| Home | x | x | |

- **Local names** appear only if their language is switched on for the Trip; the names are kept regardless. One place can have its own text or be hidden. Show driver, address cards and copied addresses always use the local name.
- **Pictures** (decision 113): a Trip, a Destination, a day and an Idea can have one from Unsplash, picked by hand. A day without one shows that of its first Visit with one, a Trip that of its first Stop. Without the server's key there is nothing to pick from.
- **Suggestion:** for the first country on the route whose names or currency aren't set, the Trip asks once ("Show Japanese names and use yen in Osaka?"). Nothing changes without a yes, and a no is remembered.

## 3. Level 1: Route

**Purpose:** decide where to go, how long to stay, and how to get between places, and see at a glance what is still missing.

**Layout:** a timeline of Stops on the left, a route map on the right (Stops as numbered tiles, Legs as lines, Ideas as small dots), and the details of the selected Stop or Leg beside it. Forms (New Stop, a Stay, a booking) take the place of the details.

**Top bar** (desktop, on every page of a Trip): the Trip name (opens the list of Trips), Route, the **night bar**, the sync state and a menu (Inbox, Share this Trip, Trip settings, All Trips, Settings, Sign out). The night bar shows the whole Trip with one block per night: a Stop's name opens the Stop, a block opens that day, tonight is blue. Inside a Stop it zooms in and is that Stop's scope row (section 4). The phone has tabs instead (section 6).

**The list of Trips** shows each Trip with its dates and the same night blocks; Trips that are over stand below, under "Past".

**Timeline:**
- Each Stop is a row with its number, name and dates, one block per night with the number of nights, and its Stay with the Booking Status as a mark (its word in the tooltip). A block is filled when the night is booked, outlined when planned, light when there is no Stay yet.
- Each Leg sits between rows: the selected Leg Option's modes as icons plus its Segments' times, and "+2 options" when alternatives exist. A Leg Option can be tagged with a mode (flight, train, bus, ferry, car) before anything is booked; the tag wins over its Segments' modes. With no Leg Option selected, the row shows its Leg Options' modes muted ("train or bus").
- Every pair of neighbours has a Leg as soon as the Stop is added (Home → first Stop, each Stop → the next, last Stop → Home). It starts empty, with "Add a Leg Option" in its row. When Stops are inserted, reordered or deleted, the new pairs get an empty Leg and an empty Leg whose Stops are no longer neighbours goes (recorded in the history); a Leg that holds a Leg Option or notes stays.
- Home is at both ends.
- Drag a Stop's bottom edge to add or remove nights, or use the − and + buttons. When releasing, choose **shift later Stops** or **shorten the next Stop**. Booked Legs and Stays never move. Any that no longer fit become **Conflicts** (shown in red, each with a generated To-do).
- **The Trip's start and end change only when you edit them** (decision 76), never through a Stop: shifting later Stops uses the free nights before the end and is refused if a Stop would end after it ("Hong Kong would end on 5 Oct, after the Trip ends on 4 Oct: shorten a later Stop or move the Trip end"); a shorter Stop leaves nights without a Stop at the end.
- Visits, notes and day settings (start and end, title) move with their Stop. When two titles land on one day, both stay, joined ("Castle / Temples"). Nothing is deleted when a Stop gets shorter: a Visit left on a day outside its Stop or the Trip stays where it is and becomes a Conflict, to be moved by hand.
- Reorder Stops by dragging. Insert a Stop between two others. A Leg whose Stops are no longer next to each other is off the route: it no longer counts (no Travel Day, calendar event or cost) and gets a To-do, or a Conflict if it is booked.
- Stops stay within the Trip's dates: a Stop outside them, or a change of the Trip's dates that would leave Stops out, is refused. The New Stop calendar doesn't offer days outside the Trip. A Stop with a booked Stay or Leg can't be deleted until they are cancelled.
- The Trip's dates open from the header line above the timeline (and in Trip settings). A new start offers **Move everything with it**, on by default: every Stop, Stay, Segment and Day Plan moves by the same number of days, and the end too unless you pick another. Booked Stays and Legs keep their dates and become Conflicts, as when a Stop is resized. Changing only the end never moves Stops.
- Problems are shown in the timeline itself: a night without a Stop or a bed, Stops that overlap, two Stops with no Leg between them, a Stay that doesn't cover its Stop's nights, a Segment arriving after the next one departs.

**Leg detail panel:** the Leg Options side by side, with mode, duration, price, Segments and Booking Status, and a "select" button. Add an option by hand (picking a mode is enough: its title defaults to the mode's name, and its new Segments take the mode), or let the agent fill them in (see §9).

**Stopovers on the Route:** a Leg with a Stopover shows it between its two Stops as a small square station without a number ("Stopover · Sun 20 Apr · 3 Visits · no night", or "nothing planned yet"), and the map's line bends through it. The Leg then consists of **Rides**, each with its own Leg Options, Booking Status and To-dos. The Leg details offer "Go via …" for areas with Ideas within reach or on the way, and a search for any place; "Open the day"; and "Go direct instead", which removes the Stopover and takes its Visits off that day (they stay Ideas), with Undo. The rules are in decision 83. A Share link shows Stopovers too; Day Trips stay off the Route map.

**Leg notes** (Markdown: links, timetables, where to buy the ticket) are shown and edited in the Leg details, and shown to read on the Travel Day, also offline.

**Side panel:** To-dos due soon, the trip total, and the Trip notes.

**Opening a Stop:** click a Stop in the timeline or on the map to select it; click the selected one again (or double-click) to open its Stop view. The details panel has an "Open Osaka" button, and the night bar opens a Stop or a day with one click. Going back to the Route keeps that Stop selected.

### Ideas view

The second tab of the Route level (Route, Ideas, To-dos, Notes; on the phone each has a tab of its own or is under More), and where a Trip without Stops opens. It holds the Ideas **near your Stops** or those **everywhere**, by a switch at the top; without Stops always everywhere, so planning can start with places. The list follows the map ("7 of 16 on this part of the map · Show all").

- **By area, open decisions first:** "Not near a Stop" (on the way "Datong → Pingyao", or on its own with the distance to the nearest Stop), "Near a Stop" ("59 km from Beijing"), "In your Stops" (folded with counts), and Ideas without a place.
- **Make it a Stop** opens the New Stop form filled in with the area's city and time zone, at its place in the route. It is a button while the Trip has no Stops, and in the area's ··· menu after that. **Plan from Beijing** opens that Stop.
- **Search and add** as in the Stop view, tied to no city: it prefers what the map shows and looks everywhere while the map shows more than a country or so. Filters as in the Stop view.
- **Map:** all Ideas with their pictograms, grouped when dense. On the other tabs they are small dots below the Stops. A click opens the Idea's details.
- A Destination without a Stop keeps its notes, To-dos and Delete here.
- **Hidden on this Trip** is a fold at the end, each with "Show".

### All Ideas

A page beside the Trips, `/ideas` (in the Android app from the list of Trips and under More): every Idea on one map and in a list that follows it, by area, whichever Trip it came from.

- **Add** a place, a map link or only a name, without a Trip.
- **All, Not visited, Visited** filters both. A visited Idea has a grey marker and says on which Trip.
- **Details:** what all Trips share, the Trips it is on with its days there, Edit, and Delete everywhere, which names the Trips it goes from.
- **Same place?** lists pairs that may be one place saved twice. "Same place" makes them one, for good; "Not the same" isn't asked again.

## 4. Level 2: the Stop view

**Purpose:** collect what you might do in a city, long before choosing days, and turn it into days, without changing pages.

**Address:** `/trips/:trip/stops/:stop`, with `?day=YYYY-MM-DD` for one day. A Stop opens on all of it, or on today while you are there (on the phone always on all of it). A Travel Day belongs to both its Stops; the address says which one you are in.

**Layout:** the scope (All and the days) in the top bar, where the Route has its night bar, the list on the left, the map of the whole Stop on the right, details in a third pane. On the phone a Stop is always all of it, with a button to the map and details in a sheet; a day there opens in Days (section 6).

- **Scope row:** the whole Stop by its name ("3 Osaka", "2 open": Ideas without a day), then each day of the Stop with its number of Visits, Travel Days marked. Arrows at its ends lead to the previous and next Stop. Dropping a Visit on a day moves it there. A day's title is in its tooltip, because the row has no space for it.
- **One search and add field**, always there. It finds your own Ideas first, in the city, then near it, then in the rest of the Trip, each saying where it is; then new places, which are saved where they are. On a day the main action is "+ Fri 10", which creates the Idea if it is new and schedules it in one go; "Idea only" is the second. On All it is "+ Day", then the day. An Idea that is on a day already says which. Arrows and Enter work; Enter takes the main action. A name with no fitting place becomes an Idea without one, kept with this Destination, and the full form (pin on the map, category, notes, pasted map link) is one step away.
- **Suggest Ideas** (decision 103), below the search field on All, and where a day or a Destination has no Ideas yet: a page with what Wikivoyage lists for the city. One kind at a time (See, Do, Buy, Eat, Drink, Sleep), a big city by district, with a search over everything and a map. "+" adds one, with Undo; what is already an Idea has a tick. A row opens the whole text, hours, price and way there. Without a clear page for the city the page asks which one nearby is meant.
- **All:** the Ideas without a day (by priority, each with "+ Day"), then each day in short with its title and its Visits, then the Stays, notes, To-dos and Delete Destination.
- **Groups of Ideas:** "Ideas in Osaka", then **Near Osaka** by area with the distance (close small ones open, another Stop's own city folded under its name), then **On the way to Kyoto** when that is no flight. On a Travel Day the other Stop's Ideas are offered too. Those planned from another Stop fold away ("Planned in Kyoto").
- **Reach:** "Within 130 km" opens quick choices (city only, 50, 100, 200, 300) and a free value; the map draws the ring meanwhile. It is saved for the Destination, says where its value comes from, and can go back to the Trip's.
- **A day:** its Day Plan (section 5), and below it the Ideas without a day, each with "+ Fri 10".
- **Filters** fold behind one button: priority, category, Ideas without a place ("try sannakji").
- **Idea details:** name (your own wording, or the place's), where it is, category, priority (must / want / maybe), estimated duration, opening hours (the usual week, today's by the clock there, where they are from and when they were checked), your notes and links, its days, "Keep with Osaka", and "open in Google Maps".
- **Map:** opens on the city, not on all of the reach. On a day its Visits are numbered and joined, those of other days faded, Ideas without a day outlined; too close together they become one square with a count. On All, everything with a day is filled. Clicking a marker opens its details. The view stays put from day to day, unless a day leaves the city (a Day Trip, a Travel Day). Hovering a row highlights its marker, and the reverse.
- **Several Stops at one Destination** share its Ideas, and each shows only its own days. The header says which one this is ("second of 2 Stops here"). Ideas planned only on another one are folded under "Planned on your first Stop here" and can be added again.
- **Stay details:** the marker, the Stay's row and the Day Plan's first and last rows open them: Booking Status (changed right there), check-in and check-out, booking reference and address to copy, price and price per night, phone and website from the place, **notes** (Markdown: the way in, the door code), its Conflict with the fix, Edit, the map app, Show driver and Delete with Undo. "+" adds a Stay in the same pane. The address keeps the open Stay (`?stay=`). The same details open on the Route inside the Stop's, and in the phone's Days.
- **Documents** (with Paperless set up, [ADR 0008](../adr/0008-documents-live-in-paperless.md)): a section in the details of a Stay, a Leg Option and an Idea, and for the whole Trip under its notes. A row says "PDF · 2 pages · 3 Dec" and opens the file over the map (on the phone over the whole screen). "+" searches Paperless, with what may belong here first and why, or uploads a file, which Paperless then reads; dropping a file on the section uploads it too. Only the user whose Paperless it is can search; everyone else on the Trip uploads.
- **Destination notes:** a Markdown page per Destination (transit card, tipping, local tips).
- **To-dos** linked to this Destination or the Ideas in the city ("book teamLab: opens 60 days before").
- **Inbox** items become Ideas from the Inbox page: the list on the left, the selected item with its note and link beside it (a sheet on the phone), and "Make it an Idea". New documents in Paperless with the travel tag wait there too, for the user whose Paperless it is, each with where it probably belongs: link it there, somewhere else or to the whole Trip, or say that it isn't for this Trip.

## 5. Day Plans

**Purpose:** turn Ideas into a realistic order for each day. A Day Plan is what the Stop view shows on one of its days. A day outside every Stop (at Home, a gap in the route) keeps a page of its own, `/days/:date`. On the phone every day is in Days, `/trips/:trip/days?date=YYYY-MM-DD` (section 6).

- **Each Day Plan starts and ends at the Stay automatically.** On a Travel Day it starts out as: check-out → (luggage note) → Ride → Stopover Visits → Ride → check-in. Visits near the city left come before the first Ride, Visits near the city reached after check-in; an order set by hand stays. A Ride without times takes an estimate from the distance.
- **Title:** a day can have one, up to 120 characters, below its date, on the phone at the top of its Plan (decision 108). "Add a title" is in the day's ··· menu; pressing the title edits it, and emptying it takes it off. It works offline. Without one nothing is shown. It also tells days apart where one is picked: "Move to…", "+ Day", and "All days" on the phone, which lists a Stop's days in rows once one of them has a title.
- **Drag Ideas** from the list below into the plan. **Reorder by dragging** any row (desktop and phone), with arrival times updating live while you drag.
- **A Hop** sits between each pair of entries and shows its mode (walk / transit / taxi / car) and duration. A mode set on the Hop wins; otherwise it follows the **travel mode** of the Destination where it starts (decision 105): up to 1.5 km is walked whatever the mode, "walk" goes up to 3 km and "taxi" up to 50 km, and what is longer goes by transit. Durations come from the Google Routes API and are kept for 30 days; where Google has no route, a distance-based estimate is used; you can override by hand.
- **Times:** each entry shows an estimated arrival time, computed from the day's start time (a Trip default of 09:00, which any Day can override; a Travel Day starts from its check-out or first Segment), the Hops and each Visit's duration. **Anchors** (a reservation at 19:00, a timed entry, a Segment's departure) are fixed. Warnings appear when an estimate misses an Anchor or the day runs past a set end time.
- **Opening hours:** a planned Visit says so beside it when the place is closed that day, when its Anchor is outside the hours, or when the duration set on it goes past closing. Without an Anchor only a day that is closed counts. Only what is certain is a warning; it is no Conflict and no To-do (decision 104). Days to put a place on say when it is closed.
- **Total for the day:** walking time and distance, transit time, and price.
- **Export:** "open in Google Maps" per Visit, and the whole Trip as **KML for Google My Maps** (one layer per Day or per Destination).
- **Move a Visit to another day:** drag it onto a day in the scope row, or use "Move to…" (on the phone: long-press). A toast offers Undo; times on both days are recalculated and Anchors stay fixed.
- No automatic reordering. The agent can propose a Day Plan through MCP.

## 6. On the trip: phone

The phone side exists twice for now: as the installable web app and as a **native Android app** ([ADR 0009](../adr/0009-native-android-app.md)), which is to replace it. This section describes the web app; what the native app lacks so far is listed in the ADR.

**Days** (the home screen, decision 107) is one screen for every day of the Trip, today or weeks ahead. The web app and the Android app have the same one:
- The title says which day it is ("Today · Osaka", "Sat 26 Dec · Osaka"), with all days and the day's menu beside it. Below it a row with every day of the Trip. It opens on today while the Trip is under way.
- **The map** has the day's Visits, numbered and joined, and what is around. The view stays put unless the day is somewhere else. On a Travel Day to come it opens where you arrive.
- **A sheet over the map** with three heights: half (as it opens), full, and one line that leaves the screen to the map. It has two lists, **Plan** (with the day's title above it) and **Nearby**, each with its count, and "+" to find or add a place. Height and list stay when you change the day; a day without a plan opens on Nearby.
- **Plan, today:** first **Next up**, the next entry with its estimated time, the Hop to get there, and **Navigate**, which opens the map app chosen for this device; large on the full sheet, one line on the lowest. Then the rest of the day. What is over folds away under "Earlier today". On a Travel Day the next Segment takes the place of Next up (ticket, seat, booking reference, platform note).
- **Plan, any other day:** Day number and tonight's Stay, then all of it. On a day to come, a **Gap** says how long it is ("1 h 04 free · see what's near", "Free from 18:00 · …"); tapping it shows what is near the Visit before it, and what you add there goes right after that Visit.
- **Rows:** the box marks a Visit **done**, and not done again; "Skip", "Move to another day", times and the way there are in the ··· menu; drag to reorder.
- **Nearby:** the other Ideas in the day's Stops, within their reach and at its Stopovers, nearest first and done places last, with filters by category. Today distances count from you, else from the next Visit, the Stay, the middle of the city; on another day from the nearest of its Visits, else the Stay, else the middle of the city. Each place says how it opens that day ("Open until 17:00", "Closed today") or that its hours are unknown, by the clock of the Trip and also offline. One tap puts it on the day.
- **A place** opens as a card in the sheet: Navigate, Show driver, done or skipped, its days, "What's near here", Edit.
- **Show driver:** a full screen with the name in local script as large as it fits, and the address.
- **Tabs:** Days, Route, Ideas, Inbox and More. **Ideas** has those near your Stops, or everywhere, by area, as a list or on a map: what no Stop reaches first, then near a Stop, then in the Stops. More leads to the rest: To-dos, Trip notes, sharing, Trip settings, Settings, all Trips, Sign out.
- **On the cover screen of a Galaxy Z Flip** (native app only) a widget shows what is next today, and the next train or flight once it is close (decision 99).

**Inbox:** the installed app appears in the phone's share menu. Sharing a link or text saves it to the Inbox with the current Destination as a hint. On the desktop or by the agent, it is later turned into an Idea; a Destination is optional.

**Offline:**
- Read-only access to the whole Trip: every level and all notes.
- **Documents have an offline budget.** The phone keeps the files needed in the next 7 days (Stays, Legs, Visits, and those of the whole Trip), up to 50 MB per Trip, the nearest dates first. Any other opens on demand and can be kept with "Keep on this phone". Signing out deletes them all.
- The offline copy is refreshed on every sync. The phone is not expected to be offline for more than a few days in a row.
- Three actions are queued while offline: marking done or skipped, saving to the Inbox, and reordering today's Visits. They sync when the phone reconnects.
- The sync state is always in the same place at the top right: a muted cloud when all is synced (the time in its tooltip), words when something waits or failed ("Offline · synced 08:12", "2 waiting").
- Maps are **not** available offline in the app; navigation is Google Maps' job.

## 7. To-dos

- **Generated:** a Stop without a Stay; a night of the Trip without a Stop; Stops that overlap; two Stops with no Leg between them; a Leg Option not selected or not booked; a Leg off the route; a Conflict after a change; a Stay that doesn't cover its Stop's nights. These clear themselves once the gap is fixed.
- **Order:** Conflicts, then what is still to arrange, then the To-dos written by hand.
- **Fixes in the row:** every generated To-do has the likely fix as a button, or leads to where it can be fixed. Visits on a day that doesn't fit them are one Conflict per day and reason, with "Take all off this day" (the Ideas stay), "Move to …", "It's a day trip from …" (accepts these Visits, whatever the reach), each one by one, and "Open the day". A Stay's Conflict can move the ends of its Stop, saying what the neighbour loses. Each fix is one write with Undo.
- **Manual:** a title, optional notes, an optional link to a Stop, Leg, Stay, Destination or Idea, and an optional due date. A due date can be fixed or relative ("60 days before Day 34", "14 days before Trip start").
- They are shown on the Route side panel, on the linked item, and as a "due soon" count.

## 8. Sharing and access

- **Login:** built-in passkeys, with an email magic link as a fallback, sent through plain SMTP (settings via environment variables, any existing mail provider). The app can be exposed publicly (for example through Tailscale Funnel or an ingress).
- **Settings** (`/settings`): yours (theme, Stops monochrome or coloured, map app and map layers on this device, name, passkeys, devices signed in), the defaults for all Trips, whether Paperless is connected, how to connect an agent and its Agent tokens, and the app's version and credits. **Trip settings:** the Trip's name and dates, its own defaults, people, Share link, calendar and export. Changes save by themselves and a toast says for whom ("Saved for all Trips"); only the Trip's dates have a Save button, because a new start can move everything. Passkeys can be added, renamed and removed; the sign-in link by email always works, so nobody locks themselves out. The defaults belong to the instance: anyone `ALLOWED_EMAILS` lets in may change them, a Co-editor who was only invited to a Trip may not. Trip settings are open to Co-editors, except who has access, which is the Owner's.
- **Roles:** Owner and Co-editor. Edits merge field by field, and only a clash on the very same field is resolved by "last write wins". A plain history of changes ("changed by Agent", "changed by Ana · phone") makes merges easy to trace.
- **Share link:** read-only and revocable. It shows the route, dates, Day Plans with their titles, Pictures, and the map; it hides booking references, Documents, costs, seats and room details. The route looks as in the planner, but every night is a filled block and Stays have no mark, because the link doesn't tell whether a Stay is booked.
- **ICS feed:** a secret calendar URL per Trip containing the Segments, Stay check-ins and check-outs and the planned Visits, each in the time zone it happens in, so the phone and watch calendars pick them up. A Stay's notes are left out, as they may hold a door code; a Share link leaves them out too. Documents are in neither, nor in an export. A switch in the Trip settings leaves the Visits out. They have the times their Day Plan works out, don't mark you as busy, and leave out an Idea's notes; skipped ones are not in it. A day with a title is also an all-day event that doesn't mark you as busy, under the same switch.

## 9. MCP server (MVP)

- Uses OAuth on top of the app's own login. Each token is limited to **read-only** or **read + write**. **Delete is off by default** and can be switched on per token.
- **Agent tokens** for agents without a browser (Claude Code or Codex on a server): made, listed with when each was last used, and revoked in Settings → Agents, with the same three levels and an optional expiry. They work on `/mcp` only.
- **Read tools:** list Trips; get a Trip's overview; its settings, with where each value comes from; get a Stop, Destination, Day Plan (one, or up to 31 days at once, in short), To-dos or Inbox; the Trip's history, a page at a time; search cities and places near a Destination (each place with its distance, so a namesake far away shows); list the Documents linked in a Trip and read the text of one (no search in Paperless).
- **Write tools:** create, update and delete a Trip (moving everything with it, as the app does); create Destinations (from a city or a place found) and Stops, change a Stop's dates or nights, reorder and delete Stops, the Legs following the route; create or update Legs, Leg Options (for the whole Leg or one Ride) and Segments; set a Stopover on a Leg or go direct; Stays; Ideas, one at a time, from a place or a map link, or many at once with their Visits; hiding one on a Trip; All Ideas, without a Trip: add, change, make two the same, delete everywhere; Visits, notes and Day Plan order, several at once; a day's title, start, end and notes; moving or removing several Visits at once; accepting a far Visit as a day trip; the settings of a Trip and of a Stop (not the defaults for all Trips); To-dos; Inbox items (including turning one into an Idea); linking a document from Paperless by its number, only for the user whose Paperless it is; undoing a write.
- Writes are idempotent (the client supplies a key; a retry while the first call still runs waits for it, the same key with other arguments is refused), and every change is recorded as made by the agent. Writes that change much return one undo id; undoing an added Idea or Visit deletes it, so it needs the permission to delete, and is refused once someone else changed it.
- The tools tell clients what they do: read only, only adding, or changing and removing; and which ask a service outside Travelog (place search, Paperless). Arguments are checked strictly: a misspelt one is refused, not ignored.
- Main uses:
  - **Bookings in:** the agent reads a confirmation email or PDF and writes Segments and Stays with Booking Status "booked".
  - **Leg Options:** the agent uses Rome2Rio and web search ("options Busan→Osaka on that day") and writes them in.
  - **Inbox triage:** the agent turns shared links into Ideas.
  - **Planning help:** "suggest Day Plans for the Tokyo Stop using must-do Ideas".

## 10. Integrations

| Need | Choice | Notes |
|---|---|---|
| Map in the app | Behind our own map interface: Google Maps JavaScript API with a key, else OpenStreetMap (OpenFreeMap tiles, MapLibre) | [ADR 0005](../adr/0005-open-data-first-details-kept-on-the-server.md). A China map can be added. |
| Place search and details | Our own place-provider interface: OpenStreetMap (Photon, Nominatim) first, Google Places API (New) for the gaps | [ADR 0005](../adr/0005-open-data-first-details-kept-on-the-server.md). Ideas store `provider:id` plus WGS-84 coordinates. The server keeps fetched details and renews them in the background after 90 days. |
| Public transport lines on the map | OpenStreetMap's route relations through the Overpass API, merged on our server | Kept per city, renewed after 90 days ([ADR 0005](../adr/0005-open-data-first-details-kept-on-the-server.md), decision 92). |
| Travel times (Hops) | Valhalla on OpenStreetMap for walking and driving, Google Routes API for transit | Fallback: distance estimate. Kept for a year. |
| Navigating | The phone's own map app: Google Maps links (`maps/dir/?api=1`), Apple Maps, Amap or Android's `geo:` | Picked per device in Settings (decision 79). |
| Export | KML → Google My Maps | One layer per Day or per Destination. Another app can't create Google Maps saved lists. |
| Time zones | Offline lookup from coordinates | IANA zone per place. |
| Exchange rates | ECB rates (Frankfurter) | For totals, and about how much a price in another currency is. |
| Pictures | Unsplash API, asked by our server; the images come straight from Unsplash | Optional; a free demo key is enough ([ADR 0011](../adr/0011-pictures-from-unsplash.md)). |
| Calendar | ICS feed | |
| Documents | Paperless-ngx 3.x through its API | Optional; set up as in [docs/paperless.md](../paperless.md). Files stay there ([ADR 0008](../adr/0008-documents-live-in-paperless.md)). |
| Email (magic link) | Plain SMTP | Settings via environment variables; works with any existing mail provider. |
| Leg Options and bookings | Via the agent (Rome2Rio connector, confirmation emails) | No transport search inside the app: Amadeus Self-Service shut down in 2026 and Google Flights has no API. |

## 11. Scope

**MVP:** everything in §2–§10.

**Follow-ups, roughly in priority order:**
1. An inbound email address for confirmations (Cloudflare Email Workers or an IMAP poll), using the same import path as MCP, with schema.org JSON-LD and KItinerary as parsers.
2. **Country packs:** China (Google is blocked, map offset → an alternative map and search provider) and Korea (Naver/Kakao links, walking routes).
3. Push notifications (To-do reminders, "leave now" for an Anchor).
4. Hiking: finding routes (OSM hiking routes), GPX with elevation, and Garmin export through manual GPX import (Garmin's Courses API is business-only).
5. Packing lists (replacing or integrating LighterPack).
6. Weather and climate (Open-Meteo); live flight status (AeroDataBox).
7. Rental cars and road trips, and rail passes covering several Legs.
8. JSON export and backup (otherwise covered by database backups).
9. After the trip: journal and photos (Immich), and a "where I've been" map.

**Not doing:** transport search inside the app, creating Google Maps lists, offline map tiles, automatic route optimisation, live co-editing, and an import feature (a one-off seed script brings in trips for testing).

## 12. Non-functional requirements

- **Fast on long trips:** opening a Stop or a Day must not load the whole Trip's details. Aim for under 1 second to an interactive Day Plan on a mid-range phone over 4G. The offline copy of a 51-night Trip, without the files of Documents, should stay under about 2 MB.
- **Installable app that works offline**, following §6.
- **Layouts:** desktop and tablet for planning (with touch drag-and-drop on a tablet), the phone for the trip.
- **Hosting:** self-hosted on k8s (home server or cloud) as one container with one replica; see ADR 0003.
- **Defaults:** English, metric, 24-hour clock, EUR, place names in English; local names once their language is switched on.
- **Privacy:** Google sees only search and route requests. Booking data stays on your server.

## 13. Open questions

The tech stack is decided in [ADR 0003](../adr/0003-typescript-stack-bun-hono-drizzle.md) (TypeScript, Bun, Hono, Drizzle on SQLite, React built with Vite+). Still open for the build:

- How offline edits are queued and merged (decision 39 sets the rule: never lose anything that was added). The stack points to paused TanStack Query mutations saved on the phone, with the merge rules in the shared domain package; the details are not designed yet.
