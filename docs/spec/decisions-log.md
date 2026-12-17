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
