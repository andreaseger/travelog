# Grilling decisions log

Working notes from the spec interview, recorded as each answer comes in. They get folded into the product spec once we agree on the whole picture. The terms used are defined in `/GLOSSARY.md`.

## Round 1 (2026-12-17)

| # | Topic | Decision |
|---|-------|----------|
| 1 | Deadline | No real trip in the next 6+ months. The 2025 Korea/Japan trip (Mar 26 – May 16, 12 Stops, 51 nights) is imported from Wanderlog as test data. |
| 2 | Users | The Owner can invite 1–2 Co-editors and create a read-only Share link. No live co-editing; the last save wins. |
| 3 | Exposure | Public, with login built in from day one (OIDC/passkeys). MCP uses OAuth on top of that login. Still open: which identity provider (IdP). |
| 4 | Vocabulary | Trip / Stop / Leg / Stay / Idea / Day Plan / Visit (see the glossary). |
| 5 | Where Ideas belong | A trip-wide pool. Each Idea is assigned to a Destination, nearest by default and movable. |
| 6 | Stays | 0..n Stays per Stop, with the UI designed for 1. An overnight Leg covers its night. Nights without a bed are flagged. Check-in and check-out times feed into Day Plans. |
| 7 | Travel days | A Day containing a Leg is marked as a **Travel Day** automatically. Its Day Plan starts out with check-out, the Leg and check-in; other things are added around them if there's time. |
| 8 | Resizing a Stop | When dragging, choose between "shift everything later" and "shorten the next Stop". Warn about booked Legs and Stays that the change makes wrong (Conflicts) and turn them into **To-dos**. |
| 8b | To-dos | Generated automatically from gaps (a Stop without a Stay, a missing Leg) and from Conflicts, plus manual ones. |
| 9 | Home and time zones | A Trip starts and ends at Home. Times are stored as local time plus the place's time zone, and both ends of a Leg are shown. |
| 10 | Options and status | A Leg has 1..n Leg Options, one of them selected. Legs and Stays have a Booking Status: idea / planned / booked / cancelled. |
| 11 | Phone | Opens on the **Today** screen. Planning views are secondary on the phone. |
| 12 | Offline | Read-only: the whole Trip's data, attachments (tickets, PDFs), and a large-type "show driver" card with names and addresses in Korean/Japanese. **No in-app offline map tiles**: navigation goes through the phone's own map apps via deep links. |
| 13 | Navigation | Google Maps is the navigation target. A **real pain point**: on the 2025 trip, the user copied places from Wanderlog into Google Maps lists per day or area by hand. They want to know whether we can create Google Maps lists; if not, simple pins/deep links are the starting point. Depends on the integrations research. |
| 14 | Manual To-dos | Due dates, including dates relative to the trip ("60 days before"). A To-do can be linked to a Stop, Leg, Stay or Idea. Ideas without a location are allowed. A packing list is a **follow-up** (the user currently uses lighterpack.com, so integrate it or rebuild it). |
| 15 | Capture | The installed app appears in the phone's share menu and drops links into the Inbox. They are later turned into Ideas, by hand or by the MCP agent. |
| 16 | Costs | Light: price and currency on Legs, Stays and Visits, and a trip total in EUR. No splitting between people. |
| 17 | After the trip | Trips are archived, and Visits get a done/skipped tick. No journal, photos or world map for now. |
| 18 | Export | An ICS calendar feed only. (JSON export not chosen; still worth having for backups, to revisit.) |
| 19 | Destination | Ideas belong to a **Destination**. Several Stops can share one Destination (Seoul ×2). A **Day Trip** is a Destination without its own Stop (Nara from Osaka). |
| 20 | Day Plan timing | An ordered list. Times are estimated from travel time plus how long each Visit takes. **Anchors** are fixed times, and the app warns when a Day Plan breaks an Anchor or opening hours. |

## Round 2 (2026-12-17)

| # | Topic | Decision |
|---|-------|----------|
| 21 | Reuse across Trips | Destinations and Ideas belong to one Trip. Ideas can be copied from an older Trip when needed (e.g. Tokyo 2027 imports from Tokyo 2025). |
| 22 | Idea fields | Name, location, notes and links, plus **category** (food, sight, nature, …), **priority** (must / nice / maybe), **duration** and **opening hours**. No photos or "best time" for now. |
| 23 | Scheduling | An Idea stays on its board with a "Day N" badge, and the board can be filtered to unscheduled Ideas. It can have several Visits. Removing a Visit leaves the Idea on the board. |
| 24 | Leg types | Flight, train, bus and ferry, each with its own fields (carrier, number, from/to station or airport, times with time zone, seat, booking reference, ticket attachment). Rental cars, own car and rail passes are **not** in scope for now. |
| 25 | Travel time between Visits | A distance-based estimate per mode (walk / transit / taxi) that can be overridden by hand. Real routing can be added later, after the research. |
| 26 | Optimisation | No automatic reordering. The idea board's map clusters Ideas by area. An agent can propose Day Plans via MCP. |
| 27 | MCP | In the MVP. Read access plus create/update for Legs, Stays, Ideas, Inbox items and Day Plans. Delete is off by default, tokens can be limited to read-only, and changes are recorded as made by the agent. |
| 28 | Getting bookings in | Through an MCP agent (Claude reads the confirmation and writes structured Legs and Stays) plus manual entry. A dedicated inbound email address is a follow-up that will use the same import path. |
| 29 | Login | Built-in passkeys (with an email magic link as backup). No external identity provider. MCP uses OAuth on top of the app's own login. |
| 30 | Hop | **Hop** is the name for travel between two consecutive Day Plan entries: a mode, an estimated duration and a note. A Day Trip's train counts as a Hop. |
| 31 | Hiking | Follow-up. The MVP only allows a GPX attachment and a link on an Idea of category "hike". Discovery and Garmin export come later. |
| 32 | Imports | **No import features in the app.** A one-off throwaway script loads the 2025 Korea/Japan Wanderlog trip as seed and demo data. Google Maps list import is not in scope. |

## Round 3 (2026-12-17)

| # | Topic | Decision |
|---|-------|----------|
| 33 | Notes | A Markdown notes page on the Trip and on each Destination, plus notes on individual items. All available offline. |
| 34 | Push notifications | Later. Calendar alerts from the ICS feed cover flights and trains for now. |
| 35 | Offline edits | Three actions **work offline and sync later**: marking a Visit or To-do done/skipped, saving to the Inbox, and **reordering today's Visits**. Everything else needs a connection. This means the phone needs a local queue of pending edits and a rule for resolving clashes. |
| 36 | Finding Leg Options | The agent fills them in via MCP, using Rome2Rio or web search. Manual entry also works. There is no transport search inside the app. |
| 37 | Share link | Shows the route, dates, Day Plans and the map. Hides booking references, ticket files, costs, seats and room details. The link can be revoked. |
| 38 | Defaults | English UI, metric, 24-hour clock, trip totals in EUR with the local currency next to prices, place names in both English and local script. |
| 39 | Clashes | In practice this is one person on two devices. **The rule: never lose information that was added.** Changes merge per item and per field; only when the same field was changed on both does the last write win. |
| 40 | Google Maps export | Another app **cannot** create Google Maps saved lists. Offer two things: an "open in Google Maps" link on every Visit and Idea (the real Google place, so reviews and directions work), and a **KML export → Google My Maps** with one layer per Day or Destination, which shows in the Google Maps app under Saved → Maps. Per-day directions links are not wanted. |

## Round 4 (2026-12-17, after the integrations research)

| # | Topic | Decision |
|---|-------|----------|
| 41 | In-app map | MapLibre with OpenFreeMap tiles (no key, no limit). Place data comes from OSM or Kakao, **never Google content shown on our map**, because Google's terms forbid it. Self-hosted Protomaps is possible later. |
| 42 | Adding an Idea | Three ways: a search box (Photon/OSM plus Kakao Local for Korea, with local-script names), pasting or sharing a Google Maps, Naver or Kakao link, and dropping a pin on the map. Each Idea quietly stores a Google place ID (free lookup) so its "open in Google Maps" link opens the real Google place. |
| 43 | Navigating in Korea | Google links only, no Naver or Kakao links. |
| 44 | Extras | None in the MVP. Weather, climate and flight status are later. Time zone lookup and exchange rates are built in because the trip times and the EUR total need them. |
| 41′ | **Revised:** map and place search | **All-Google** ([ADR 0002](../adr/0002-google-maps-platform-for-map-and-places.md)): Google map in the app plus Google place search. Only the place ID is stored permanently, coordinates are refreshed within 30 days, and names, opening hours and other details are fetched live. Everything the user types belongs to us. Map and search sit behind a small interface of our own. Replaces 41 and 42; Kakao and Photon are dropped. Mapbox was rejected (500 free search sessions, results can't be stored, weak in Korea). |
| 42′ | Adding an Idea | Google search box, pasting or sharing a Google Maps link, or dropping a pin on the map. |
| — | ADRs | [0001](../adr/0001-destination-separate-from-stop.md) Destination is separate from Stop; [0002](../adr/0002-google-maps-platform-for-map-and-places.md) Google for the map and places. [0003](../adr/0003-typescript-stack-bun-hono-drizzle.md) TypeScript stack (added in round 6). Decision 3 (the MCP agent instead of in-app transport search) was not recorded as an ADR. |
| 25′ | **Revised:** Hop times | Google Routes API (walk / transit / taxi), fetched when a Day Plan changes and kept for 30 days. Falls back to the distance-based estimate where Google has no route for a mode (walking or driving in Korea). Manual override still works. |

## Round 5 (2026-12-17)

| # | Topic | Decision |
|---|-------|----------|
| 45 | Country-specific features | **General product first.** Korea-specific features (Naver/Kakao) and China (the next big trip) are follow-ups. Recorded so it isn't forgotten: Google services are blocked in mainland China, and Google's China map is offset from GPS (GCJ-02). The China follow-up will probably need a second map and search provider, or a roaming eSIM that reaches Google, so the map/search interface from ADR 0002 has to be a real seam. |
| 46 | Segments and stopovers | A Leg Option is an **ordered list of Segments** (e.g. flight PUS→KIX, then the Nankai train). Between two Segments there can be a **Stopover**: a Destination with its own board, like a Day Trip (Himeji between Osaka and Onomichi). The Travel Day's Day Plan runs check-out → Segment → Visits at the Stopover (with a luggage note) → Segment → check-in. |
| 47 | Map and place interfaces | We **keep Google** (easy Google place search, as the user wanted) behind **two separate interfaces of our own**: a map renderer and a place provider. Ideas store `{provider, providerPlaceId}` and WGS-84 coordinates. An open-source map wouldn't solve China either, because OSM's place data there is thin too; China gets its own place provider (Amap) as a country pack. See ADR 0002. |

## Round 6 (2026-12-17, tech stack)

| # | Topic | Decision |
|---|-------|----------|
| 48 | Language | **TypeScript everywhere** (browser, server, shared domain package). Laravel Go (beta), Laravel PHP and Go were considered and rejected. See [ADR 0003](../adr/0003-typescript-stack-bun-hono-drizzle.md). |
| 49 | Runtime | **Bun**, for a faster development loop and built-in SQLite. Hono and Drizzle also run on Node, so switching later is cheap. |
| 50 | Server | **Hono**: plain REST (no GraphQL) with zod validation and a typed client (`hc`) for the web app. No full-stack React framework (Next.js, TanStack Start), because server-side rendering doesn't help an offline app behind a login. |
| 51 | Database | **SQLite through Drizzle v1.** The TypeScript schema is the only source of truth: `push` in development, generated SQL migrations in production. Chosen over Kysely + sqlite3def/Atlas. |
| 52 | Frontend | React single-page app with TanStack Router and Query, vite-plugin-pwa, and `@vis.gl/react-google-maps`. |
| 53 | Toolchain | **Vite+** for dev and build of the web app, Oxlint, Oxfmt and Vitest (web app only). Bun stays the runtime, package manager and server test runner (`bun test`). mise manages tool versions. |
| 54 | Login and MCP | better-auth (passkeys, magic link, OAuth 2.1 provider) and the official TypeScript MCP SDK, both mounted in Hono. |
| 55 | Deployment | One container from `oven/bun`, built with podman. One replica with the `Recreate` strategy, a persistent volume, and Litestream backups for the database. Attachments get their own backup. |

## Round 7 (2026-12-17)

| # | Topic | Decision |
|---|-------|----------|
| 56 | Google caching and offline | **No special handling.** The server refreshes stored coordinates every couple of weeks (limit: 30 days). The phone's offline copy is refreshed on every sync, and the phone is offline for a few days at most. Updates ADR 0002; removed from the spec's open questions. |
| 57 | Offline attachments | The phone keeps attachments for the **next 7 days, up to 50 MB per Trip**, with the nearest dates first. Every other attachment shows a Download button, and an attachment or a whole Stop can be pinned to Keep offline. The days and size limit are settings. |
| 58 | Day Plan start time | A Trip default of **09:00**, which any Day can override. A Travel Day starts from its check-out or first Segment instead. |
| 59 | Sending email | **Plain SMTP** for the magic link, configured through environment variables, so any existing mail provider works. Resend and dropping the magic link were considered. |

## Round 8 (2026-12-17, design language)

| # | Topic | Decision |
|---|-------|----------|
| 60 | Design direction | **Transit** (station-signage style), chosen from five directions (Harbour, Transit, Planner, Trail, Quiet). Overpass and Overpass Mono, Noto Sans for local script, flat square surfaces, sign blue for actions, sign yellow only for what is happening now, one line colour per Stop. "Travelog" is a working title; the name and logo come later. Working board: the "Travelog design language" canvas (claude.ai artifact). |
| 61 | Idea categories | A short **general** starter list, not tied to one country: Food, Café, Bar, Temple, Museum, Park, Hike, **Diving** (scuba and freediving), **Beach**, Viewpoint, Shopping, Activity, Photo spot, Stay. Each has a Material Symbols pictogram. The list is easy to extend later; country-specific ones (noodles, onsen…) are not built in. |
| 62 | Colour and type | The Transit colour tokens (incl. the 12 Stop line colours and status styles) and the type system (Overpass, Overpass Mono, Noto Sans JP/KR/SC, the nine-step scale, local-script rules) are **approved** as drawn on the design canvas. |
| 63 | Layout | Spacing on a 4 px scale; separation by hairlines and 2 px ink outlines, never shadows. The same panes everywhere: list, map, detail. Closing the detail pane gives the map the space. Breakpoints: phone < 600, tablet 600–1023 (list and map), desktop 1024–1439 and wide ≥ 1440 (list, map and detail). |
| 64 | Foldables | Book-style foldables (e.g. Galaxy Z Fold 8) are supported: the cover screen uses the phone layout (it must work at about 660 px tall), the inner 4:3 screen uses the tablet layout with a navigation rail, and the pane split follows the fold via the CSS viewport-segment variables. Folding keeps the day, selection and scroll position. |
| 65 | Looking ahead | A **day pager** under the phone's top bar (Today, Tomorrow, the next weekday, a calendar for all days), plus swiping. The Map tab shows today by default and has the same day switcher. |
| 66 | Moving a Visit | Desktop: drag a row onto a day in the day strip, or use the row menu "Move to…". Phone: the row menu (or long-press and let go without dragging) opens a move sheet with the days and "Back to unscheduled Ideas"; dragging a row onto the day pager also works. A toast confirms with Undo. Times on both days are recalculated; Anchors stay fixed. |
| 67 | Reordering a day | Drag any Visit row to reorder, on desktop (handle) and phone (handle or long-press). The old slot stays as a dashed gap, a 4 px sign-blue line marks the drop, and arrival times preview live while dragging; changed times are marked for 3 s after the drop. Anchors never move. Keyboard: Space lifts and drops, arrows move, Esc cancels; Move up / Move down are in the row menu. |
| 68 | Components | Button kinds: primary (sign blue fill, one per view), secondary (ink outline), quiet (blue text), danger (red outline). Inputs 44 px with a label above. Dialogs only for choices with consequences; menus for everything else. Toasts for what just happened (with Undo), banners for what is still true (offline, syncing, Conflicts). Drawn on the design canvas, Transit page. |
| 69 | Map style | Google cloud map style in greys (pale water and parks), light and dark. Only Travelog's lines and markers carry colour. Hops on the day map in the Stop's line colour: walk = dots, transit = solid 6 px, taxi/car = solid 4 px. Legs on the Route map in ink: booked solid, planned dashed, idea dotted, flights as arcs. Marker states: Stay, Visit, Next up (only yellow), done, selected, Idea, cluster, you-are-here. Google's own place icons are hidden by default; a layer switch makes them tappable to add as Ideas. Attribution always visible; every map has a list next to it. |
| 70 | Sync and offline states | Top-bar sync pill: synced (time), syncing, offline with waiting edits, failed with retry. Offline edits are marked "waiting" until the server has them. Actions that need a connection are disabled with the reason and an alternative. When the same field changed on two devices, the newer version wins and the other stays in History, with a visible note. Conflicts get a review list with a Fix action. Travel times show where they came from; "≈" marks estimates. |
| 71 | Motion and accessibility | Durations 100 / 150 / 200 / 250 ms, no bounce, only things you moved move; Reduce Motion makes slides instant. All text pairs pass WCAG AA (measured on the canvas). Never colour alone, 44 px targets, visible focus, a list for every map, screen-reader names for rows and markers, lang tags on local script, reflow up to 200 % text, everything keyboard-reachable. |
| 72 | Key screens | Drawn only from the agreed parts, on the canvas (Transit page, key screens row): desktop Route view (metro list, schematic map, Leg detail comparing Options with a To-do), desktop Destination board (Idea list with search and filters, planned vs not-planned markers, Idea detail with "Add to a day"), and phone Travel Day (Next up ticket card with car/seat/platform in mono), Show driver (ink full screen, local script first) and Inbox (Destination hint, toast with Undo). |
| 73 | Chip sizes | Two chip sizes: 28 px beside headings and in detail panes, 22 px inside rows, lists and tables (the 28 px chips looked too heavy in the desktop Route list). In a row the chip is the last item and lines up with the row's right content edge, so chips in a list form one column; a highlighted row extends its background outwards rather than insetting its content. |
| 74 | Logo | Luggage tag, chosen from five concepts (Itinerary, Leg, Next stop, Around the world, Luggage tag) on the canvas Logo page: a white tag on its string with a Magenta line band, on an ink tile. No letters, so it survives a rename. Files in `assets/logo/` (master, maskable, one colour) and `apps/web/public/` (favicon, PWA and Apple icons). |
| 75 | Outline weights | The blanket 2 px ink outline (63) was too loud, most of all in dark mode, where ink is near-white and a form became a stack of white frames. Strong 2 px ink stays for primary, pressed and selected controls, focus, the metro line, markers, status chips and floating objects (ticket card, menus, dialogs, sheets). Fields, secondary controls, cards in lists, section and pane edges and dashed empty states get a quiet 1 px `line strong` outline (`#7D8590` light, `#636C79` dark: at least 3:1 on ground, panel and the info tint), raised to ink on hover. |
| 76 | The Trip's dates are fixed | The Trip's start and end change only when the user (or an agent, through the Trip) edits them; no Stop action moves them, since the flights out and back are usually booked first. Resizing shifts later Stops into the free nights before the end and refuses a Stop past it; adding a Stop offers only days within the Trip. Moving the start can move everything with it (on by default): Stops, unbooked Stays and Segments, and Day Plans move by the same days, the end too unless another is picked; booked Stays and Legs stay put and become Conflicts, like a resize. |
| 77 | Place sources and storage | The app asks only our server for places; the server asks OpenStreetMap (Photon, Nominatim) first and Google for the gaps or on request, and keeps the details it fetched (renewed in the background after 90 days) and travel times (a year). Knowingly departs from Google's storage terms for this private instance ([ADR 0005](../adr/0005-open-data-first-details-kept-on-the-server.md)). |
| 78 | Out now | The phone's Map tab becomes **Out now**: only the Destination of the day (and its Day Trips), the day's Visits first, then everything else there nearest first (from your position, else from the next Visit or the Stay), with category filters. One tap puts something on the day; a picked place offers every day of the Stop, Navigate and Show driver. "New find" records a place where you stand. Adding, moving and removing Visits works offline. |
| 79 | Navigation | Travelog plans and does not navigate: Navigate opens the phone's own map app at the place. Google Maps by default; under More, per device: Apple Maps, Amap (for China), or on Android whatever map app is installed (`geo:`). |
| 80 | Two levels: Route and Stop | The Destination board and the Days pages become one **Stop view**, with All or a day as its scope in the address. It was unclear how to get from the Route into a Stop, and on a day you couldn't search for a place without going to the board first. One field now searches your Ideas and new places and puts a pick straight on the day. The first click on the Route selects a Stop, the next one opens it. The map always shows the whole Stop, so changing days doesn't move it. Ideas still belong to the Destination ([ADR 0001](../adr/0001-destination-separate-from-stop.md)). Old addresses redirect; days outside every Stop keep `/days/:date`. |
| 81 | Conflicts with a fix, Day Trips on a date, no booking needed | A Conflict says what puts it right: Visits with the same problem are one entry, with the likely fix first, and every fix is one write that Undo takes back (from the history, so fields changed since keep their newer value). A **Day Trip** may go to a Destination that has its own Stop elsewhere: stored per date (`day_trip`), not as an acknowledged error, because it was a normal thing on a real trip. **No booking needed** is a Booking Status of Leg Options only, not a flag: it excludes "booked", so every rule about booked things already leaves it alone. Not for Stays. Leg notes show in the Leg details and on the Travel Day. |
| 82 | Ideas live on the map | An Idea belongs to the **Trip** and its spot, not to a Destination ([ADR 0006](../adr/0006-ideas-belong-to-the-trip-and-the-map.md)). A Stop shows what is in the city (20 km), near it (its **reach**, 130 km by default, adjustable because fast trains go farther) and on the way to the next Stop. Day Trips and Stopovers follow from the Visits. A Stopover may lie in the opposite direction (Hiroshima on Onomichi → Kyoto, from the 2025 trip). This replaces the dated Day Trips of decision 81 and Destinations without a Stop as containers. An **Ideas view** next to the Route lists them by area, so a Trip can start with places and no Stops. |
| 83 | Stopovers on the Route, and Rides | A Leg with a Stopover consists of **Rides**. **Where a Stopover comes from:** the Visits of the Travel Day (derived, not stored), the Leg itself (`leg_stopover`: name, spot, position), or a selected Segment's Stopover Destination. Within 20 km they are one. This adds to ADR 0006, because "I want to go to Hiroshima" comes before the plan of that day. **What a Leg Option is for:** the whole Leg, or a run of Rides from one Stopover to another (`from_stopover_id`, `to_stopover_id`; empty means the Leg's own end). The choice is stored where it starts: on the Leg, or on the Stopover it leaves from. No Ride is covered twice. **What was selected or booked before a Stopover appeared goes on counting for the whole Leg**, with one To-do at most, until you choose for one Ride; the wider choice then shrinks to the Rides before it, or else those after it. An option's menu says which Ride it is for. Choosing at a derived Stopover stores it, so it stays when its Visits go. **Go direct** is one write that Undo takes back: Stopover away, its Visits off the day, the first Ride's choice kept for the Leg, the others kept as unselected options. It is refused while a Ride to or from the Stopover is booked on its own. **To-dos** are per Ride; a past Leg gets no new ones. **Order of a Travel Day:** Visits never placed by hand follow the day: city left, Ride, Stopover, Ride, check-in, city reached. A booking straight through that leaves from 13:00 comes after the Stopover, an earlier one before it. **Estimates:** a Ride without times, and transit Hops beyond 50 km, count with express trains instead of city transit. Only Legs between two Stops can have Stopovers, not those from or to Home. |
