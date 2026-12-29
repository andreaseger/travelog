# TODO

Working list. The first release is PR #1 (`dev` → `main`). New issues go under **Inbox**; they get sorted into the sections below. Done items move to **Done** with the commit or merge that fixed them.

## Inbox

<!-- New issues go here, one line each. -->

- [ ] When the server refuses the format of a field (a 400 from `zValidator`), a form shows "[object Object]": `error` is an object there, and `apps/web/src/data/route.ts` takes it for text.

## In progress

## Next

- [ ] **Ideas for all Trips** (ADR 0010, decision 110). Before it goes live: rehearse the migration on a fresh copy of the database really used. After: go through "Same place?" under All Ideas, and try All Ideas, its map and Hide in the Android app on the phone.
- [ ] **Planning in the Android app** (ADR 0009, decision 100). The measure: in week 2 of a trip, with only the phone, plan weeks 4 and 5. A new Trip, places and Ideas, Stops, Day Plans, To-dos, opening Documents and Trip notes are done and need a try on the phone. Next, in this order:
  1. **Next:** Stays (add, edit, Booking Status, times, address, reference, price, notes); Legs (choose, add and edit Leg Options and Segments, book them, Stopovers last).
  2. **Later:** keep Documents for offline, upload and link; route map, costs, local names and currency of a Trip, Amap and `geo:`, sending waiting changes in the background. Then take the PWA away.
  - New planning screens may need a connection; what was typed must not get lost without one.
  - Stay on the web: sharing, calendar and export, passkeys and devices, defaults for all Trips, deleting a Trip.
- [ ] **Cover screen widget, try on the Z Flip 6** (decision 99): is it listed under Settings → Cover screen → Widgets, does it fill the screen, the map page, where Navigate opens, minutes counting down, Days half open. Then: could it know where you are (Nearby)?
- [ ] Android app on a **Z Fold**: two panes on the inner screen, as decision 64 has it for the web. Live notifications for trains and flights.
- [ ] **Days, try on the phone** (decision 107): the sheet's three heights by hand, half open on the flip cover, two panes on a fold.
- [ ] Ideas from OpenStreetMap open in Google Maps as a bare pin (Google's links take a spot or a name, not both); Apple Maps, Amap and `geo:` links carry the name.
- [ ] **Correct what Google gave us in mainland China before `fromGoogle`**: Ideas and Destinations with a `google:` ref saved until then have shifted coordinates (400–700 m off). They open right in Google Maps through their place id, but are off on our map and in Amap and Apple Maps. Run `fromGoogle` once over the rows whose coordinates are older than the release, never twice; the place cache too.
- [ ] `geo:` links in mainland China: they pass GPS coordinates, and whether Google Maps on Android shifts them is not known. Try on a phone; then the same for KML placemarks in Google My Maps.
- [ ] Follow-up: **host the search data ourselves** in the cluster (Overture, only countries of interest; Japan and South Korea: 4.35M places, 260 MB before an index). One more source behind the same place search.
- [ ] **Try Documents with the real Paperless** (`docs/paperless.md`): so far only tried with an empty one in a container and made-up files.
- [ ] Documents: **share a PDF or photo to Travelog** from the phone. The share target takes links and text only (GET); files need a POST that the service worker catches, keeps and hands to the app, where you pick what it belongs to.
- [ ] Documents: a title changed in Paperless stays old in Travelog; refresh it when the file is opened. Thumbnails, if titles aren't enough.
- [ ] Low priority: **correct the opening hours of a place** by hand when the source's are out of date. They replace the source's everywhere (warnings, Nearby, day pickers) and stay when the place is looked up again. Until then the right ones go in its notes, and the warning stays.
- [ ] **UX pass with lessons from the TREK trial**: collect what annoyed and what to take over, then plan it.

- [ ] **From the release review (23 Dec)**, none of it urgent:
  - Compress what the server sends (a large Trip's Ideas are 336 KB), here or in the proxy.
  - The calendar feed and KML load the route again for every day: 0.5 s on a large Trip.
  - A flight that lands on an earlier date (over the date line) gives a false "Stops overlap" To-do and no Travel Day.
  - Limit how long a Trip can be (a mistyped year), and links to http and https.
  - Delete the stored answers for repeated writes after about 30 days.
  - "Today" on the server is the UTC date: To-dos can be a day off around midnight.
  - Accessibility: no `<main>` on the Trip pages, no `<h1>` on the Route.
  - The first visit stores 6.4 MB on the device.
  - Refuse to start on a database from a newer version.
  - A full content security policy (only framing is blocked so far).

- [ ] Once Day titles are deployed: move the bold first lines of day notes written before into titles, through the MCP (`update_day_settings`).
- [ ] **After the first release**: check the release run, the image, the git tag and the version in `/api/health`.
- [ ] **Not tried yet**: the calendar feed in Google and Apple Calendar, Safari and Firefox, a deployment on Kubernetes.

## Open questions

- [ ] **Very long Trips in the night bar**: how they should look. Until then the blocks shrink and the bar scrolls sideways.
- [ ] **Date fields in the Segment form** follow the browser's language (`01/03/2027` for 3 January in an English one), like the time fields did. Use our own?
- [ ] **New Stop quick picks** open with the panel and cover the top of the calendar until you type or press Escape. Keep, or open only on click/typing?

- [ ] **Idea categories for an import from TREK**: there is none for landmarks and historic sites (Forbidden City, city walls, old towns), neighbourhoods to wander (hutongs, Sham Shui Po) or nature that isn't a hike (rice terraces, karst scenery). MCP agents are told to use activity, photoSpot, park or viewpoint. Add `sight`, `neighbourhood`, `nature` (icons, labels, the phone app)?

- [ ] **Share link shows Booking Status** per Leg (booked solid, planned dashed on the map). Not on the spec's hidden list; fine?

## Known issues

From the logs, reviews and our own notes. "Idea" lines are a first thought, not a decision.

### Route and Day Plans

- [ ] A day's notes are shown neither in the web app nor in the Android app; only agents read and write them. Idea: show them on the day, below its title.
- [ ] To-dos and Inbox hints linked to a deleted Destination keep pointing at it (Inbox shows "No Destination hint").
- [ ] The delete Stop dialog says "The Stop's 0 Stays" when there are none.

- [ ] Inserting a Stop between two others doesn't push the later Stops back (it fills the gap, if there is one).
- [ ] A flight spanning two midnights marks the day in between as a Travel Day but shows nothing on it.
- [ ] Moving a Leg to another pair with `update_leg` leaves the old pair without a Leg until the Route next changes.
- [ ] If adding a Stop fails after the form extended the Trip, the Trip stays extended.
- [ ] Opening hours: a place whose week changes with the season during a Trip shows the most common week; the days that differ only show on those days. A bar's Thursday reads "until 24:00" when Friday has a rule of its own and OpenStreetMap leaves out that Thursday goes on until 02:00.

### Web and offline

- [ ] Leg pane: an option with several Segments lists each Segment's line; the phone booking form is tall.

- [ ] New Stop preview pin can't be dragged to adjust the spot; Google suggestions show no pin until picked.

- [ ] Legs from or to Home can't have a Stopover (a day in Helsinki on the flight out).
- [ ] Stops can't be resized by dragging.
- [ ] A queued day reorder dropped as stale after signing in again goes without a note.
- [ ] Browsers without Web Locks share one queue key, so two tabs can overwrite each other there.
- [ ] The hot-reload dev server has no service worker, so offline can't be tried there.

### Look

- [ ] Leg Option mode chips wrap to two rows (four, then Car) in the desktop Leg detail.
- [ ] A Leg Option's mode tag wins over its Segments' modes (tagged flight + ferry Segments shows a plane). Should Segments win once they exist?

- [ ] Long Visit names wrap to three lines on desktop.
- [ ] Some local names keep a suffix (경주시, 重庆市); Bangkok gets its full official Thai name.

- [ ] Public transport on the map: some lines have no colour in OpenStreetMap and stay grey (Osaka Loop Line); lines overlap in Hong Kong (trams) and Tokyo.

### Agents (MCP)

- [ ] `search_places` has no local names (each would be one more lookup); `create_idea_from_place` adds them, `create_ideas` takes them from the agent.
- [ ] Undo takes back an added Idea or Visit, but not an added Trip, Destination, Stop, Stay or To-do (deleted with their tools), nor changes to a Destination, To-do or Inbox item.
- [ ] Granted before the agent could create and delete Trips: a grant with "Also allow deleting" now covers deleting whole Trips too. The consent page says so for new grants.
- [ ] A retry of a write that is still running waits for it only within one server process (fine for the single container).
- [ ] 64 tools (67 with Documents). Could merge: `get_day_plan` into `get_day_plans`, `add_visit`/`add_note` into `add_to_day_plan`, `move_visit`/`remove_visit` into their batch tools, `create_idea` into `create_ideas`.
- [ ] Not tried with claude.ai (needs Tailscale Funnel) or Claude Code (`claude mcp add`, then `/mcp` to sign in).
- [ ] Agent tokens: try the documented setups for real (Claude Code `--header`, Codex `bearer_token_env_var`, T3 Code) against the deployment; the Codex commands in the guide are from its docs, not tried here.
- [ ] Connected OAuth clients aren't listed in Settings, so a grant can only be ended from the client's side (or by waiting out its 90-day refresh token). Idea: list them next to the Agent tokens, with Disconnect.
- [ ] The device authorization grant (RFC 8628) once MCP clients speak it; better-auth's plugin issues sessions, not MCP tokens with scopes, so it would need its own token step.

### Tests

- [ ] E2E "a new Trip from the list gets its first Stop" (phone) failed about 1 in 32 runs before the calendar change: the open Home list could cover "Create Trip". Watch whether it still happens.
- [ ] Still flaky under load: the same phone test timed out (33 s) once in two agents' full runs; the phone sign-out test in `offline.spec.ts` failed once. Both pass alone.

### Google (on hold)

The Google project is closed since 23 Dec; the app runs on open data. Only if there are keys again:

- [ ] Try the Stay hotel search, the Google map's opening view and city picks with real keys. A picked city's local name can keep a suffix (平遥县).
- [ ] The first load of a long Trip can use up the day's Routes quota (~250–300 elements when every day was loaded; the app now loads only the days around today ahead).

### Operations

- [ ] Schema changes get their own migration from now on (the tailnet dev database has real data). Don't regenerate `init`.

- [ ] Remove merged agent worktrees and branches (ask first).

## Done

- **High-speed railways** (decisions 112, 113): teal with public transport on, also on the map of a whole country, and a button in Settings that fetches new lines, on the web and in the Android app (`feat/high-speed-rail`).
- **More map styles** (decision 111): Outdoors and City, on the web and in the Android app; railways are violet with public transport on (`feat/map-styles-rail-overlay`).
- **Lighter end-to-end tests**: 48 browser runs instead of 142; each test runs on one screen size unless its steps differ, without the service worker (except offline) and traces; what needs no browser moved to server, unit and screen tests, the last a new kind in `apps/web/ui` (`bun run test:ui`) (`chore/review-e2e-tests`).
- Google Maps links (web, Android, KML) land on the place in mainland China: shifted to GCJ-02 there, not in Hong Kong, Macau or Taiwan (`rules/china.ts`); coordinates from Google (pasted links, its places) are shifted back when they come in.
- **Day titles** (decision 108): a day can have a title, on the web, in the Android app and through the MCP; it moves with its Stop and is on Share links, in the calendar and in KML (`feat/add-day-titles`).
- **Place search under load** (ADR 0005): an agent's burst of searches goes to Photon one a second and is tried again when refused; the same search is kept for an hour; `PHOTON_URL` for a server of our own; no raw error pages in messages (`fix/photon-503-search-handling`).
- **Days on the phone** (decision 107): Today and Out now are one screen for every day, with its map, plan and what is near, on the web and in the Android app; free time in a day leads to what is near it; Ideas is a tab (`feat/mobile-day-plan-view`).
- **Opening hours that help** (decision 104): a Visit on a closed day or outside the hours says so, on the web and in the Android app; days to choose from say "closed"; Out now has today's hours by the clock of the Trip, also offline; what isn't known says so (`feat/opening-hours`).
- MCP fills a Trip from nothing: `create_trip`, `update_trip` (with `moveEverything`; replaces `update_trip_settings`), `delete_trip`; `search_cities` and `create_destination` (a place ref alone is looked up); `create_stop` (in date order when no position is sent), `update_stop`, `resize_stop`, `set_stop_dates`, `reorder_stops`, `delete_stop` (those that change neighbours answer with the Legs as they are now); `search_places` near a Destination with the distance and city of each result, `create_idea_from_place`, place refs checked and located; all-or-none `create_ideas` (with Visits) and `add_to_day_plan`; one `undoId` per write that changes much, `undo` also of added Ideas and Visits (with the grant to delete, refused once someone changed them), of the Trip's dates, and refused when it would leave anything outside the Trip; `list_changes` in pages; `get_day_plans` for a range, in short. Hints say which tools only read, only add or ask outside services; arguments are strict; a retry while the first call runs waits for it, a key reused for other arguments is refused; errors never show SQL; instructions under 2048 characters. The MCP server reports Travelog's version (`mcp-tool-gaps`).
- **Agents without a browser** (decision 102): Agent tokens in Settings → Agents for `/mcp` (named, read / change / delete, expiry, last used, revoke); clients with a loopback or app redirect (Claude Code, Codex, Cursor, T3 Code) register without `application_type`; registration allows 30 a minute (`mcp-headless-connect`).
- **Suggest Ideas from Wikivoyage** (decision 103, ADR 0005), on the web and in the Android app: a city's listings by kind and district, added with one tap, with local name, hours and credit; what is already an Idea has a tick (`feat/wikivoyage-ideas`).
- **Before the first release**: the offline copy survives several starts without a connection; someone else signing in, or a Trip that is gone, clears it; headers against framing; an empty Today says what to do; running a release again keeps its version; the README on mail, volumes, backups and going back.
- **The Stop's name on a day, Visits in the calendar, clocks on a Leg** (decisions 95, 96); ticked Visits on past days are grey.
- **Documents from Paperless** (decision 94, ADR 0008): link, upload and read booking confirmations and tickets on a Stay, a Leg Option, an Idea and the Trip; new ones in the Inbox with where they belong; kept on the phone for the next 7 days; "Show ticket" on a Travel Day (`feat/paperless-documents`).
- **Details for a Stay** (decision 93): status, dates, booking reference and address to copy, price per night, contact and notes in the details pane, from the map, the lists, the Route and the phone's Today and Out now; Stay notes left the calendar feed (`feat/stay-panel`).
- **Map layers, nights and the Stay** (decisions 90–92): a layers button with natural colours and public transport lines from OpenStreetMap, per device; nights without a Stay as light blocks; a larger Stay marker, filled when booked (`feat/map-layers`).
- **Quiet, open questions settled** (decision 88): a checkbox marks a Visit done, "Make it a Stop" in the area's menu once there is a route, the logo in one colour inside the app; no current Stop next to Route in the top bar (decision 89) (`fix/quiet-decisions`).
- **Quiet, last fixes**: names on the maps clear of groups and the route line, open Visits named first; an own value only where it differs; phone header of Trip settings; the Share link's Route in the planner's rows; 24-hour time fields; the account's email as text; a Leg's Rides on its own page (`fix/quiet-follow-ups`).
- **Quiet restyle** (decisions 85–87, ADR 0007): the whole app in ink, hairlines and Inter; night bar in the top bar, forms in the details pane, Settings with theme and coloured Stops, Trips with their nights, Inbox with details (`feat/quiet-restyle`).
- Settings that inherit, and your own (decision 84): defaults for all Trips → Trip → Stop with where each value comes from; local names per language; totals in any currency and "≈ €" next to other prices; passkeys and signed-in devices under Settings (`feat/inherited-and-user-settings`)
- Stopovers on the Route (decision 83): stations and Rides in the list, the map line bends through them, "Go via …" / "Go direct instead", a way to travel and To-dos per Ride; a Travel Day in the order it is travelled; a lone Idea names its own area (`feat/route-stopovers`)
- Ideas live on the map (decision 82, ADR 0006): one list per Trip; a Stop shows the city, what is near it (adjustable reach) and what is on the way; Day Trips and Stopovers follow from the Visits; the Ideas view next to the Route is where a Trip without Stops starts.
- Stop view (decision 80): Board and Days are one view per Stop, with search and add on every day; a second click on the Route opens it.
- Conflicts you can fix from the list (decision 81): grouped by day and reason, each with its likely fix, others, a link to the day, and Undo.
- Legs without a booking: "No booking needed" on a Leg Option, the mode straight from the To-do, and the Leg's notes in its details and on the Travel Day.
- "Out now" on the phone (decision 78): the current Destination by distance, one tap to plan or move, New find, hand-off to the map app picked under More (decision 79). Adding and removing Visits works offline.
- Works without Google: open map (OpenFreeMap, MapLibre), walking and driving times from Valhalla; a refused key falls back by itself. Transit times are estimates without Google.
- Place search asks OpenStreetMap first and Google for the gaps ("Search Google instead" asks it directly); the server keeps every fetched detail, the phone too (ADR 0005, decision 77). Travel times kept for a year; an hour's pause after a Google quota error.
- `apps/server/scripts/seed-trek.ts` loads Trips from TREK exports.
- Leg pane simplified: one card per Leg Option with a mode tile; the title follows the mode until you set one (`title_custom`); "Add booking" (times, reference, seat, carrier) saves in one call (`PUT /leg-options/:id/booking`); everything else on the Leg's "All details" page. Bug fixed: "Train" with a ferry icon.
- The Trip's dates are fixed (decision 76): resizing and adding Stops never move them; the dates open from the Route header, and moving the start can move everything with it (booked items stay and become Conflicts).
- Destination board: day chips to each Day Plan, Stays with Add and Edit (also on the phone). Stay form: dates folded, 14:00/10:00 defaults, hotel search near the Destination.
- Route strip names its stations (labels alternate above and below, three-letter codes when crowded; today's Stop marked Now; stations open the Stop). Maps open on their content, the Board map on its Destination, never on 0,0. The Google map path is only tested without a key (schematic map); check it in a browser.
- Reviews (server, web/offline, domain) and their 28 fixes: merges `Merge the … fixes` on `dev`.
- Versioning `YYYY.M.PATCH`, release from `main` only, image tags and labels.
- City suggestions from GeoNames for New Stop and Home, with Google as a fallback (only when the list has no good match).
- One focus ring around text fields.
- No demo-trip examples in form placeholders.
- Range calendar for date pairs (New Stop, Stay, New Trip, Trip settings).
- Legs created automatically between neighbouring Stops and Home.
- New Stops default to 2 nights.
- Delete a Destination (board page, with its last Stop, MCP `delete_destination`).
- Google city suggestions find Chinese counties (Pingyao) and named areas (Cinque Terre).
- Route crash after the Leg modes change: offline cache version bumped; CLAUDE.md says when to bump it.
- Lighter borders: 1 px grey for fields, secondary buttons and cards; 2 px ink for primary, selected, focus and the metro line.
- New Stop: one Destination field (this Trip's Destinations first, then cities, then Google) with a preview pin.
- One tap on a mode adds a Leg Option (Leg detail).
- Mode of transport on Leg Options (flight, train, bus, ferry, car), shown on the Route, Share link and maps.
- Google keys guide; e2e never uses Google keys.
- Dev server on Tailscale with hot reload (`travelog-dev`, `travelog-dev-web` user services).
