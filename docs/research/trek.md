# TREK: prior-art research

- Repo: https://github.com/liketrek/TREK (**AGPL-3.0**, ~16.4k stars, ~1.4k forks). Demo: https://demo.liketrek.com. Previously named "NOMAD" (#19).
- Read at commit `b97d3b4` (**v5.3.0**, 2026-12-10). Last push 2026-12-15. The repo was created 2026-03-19, so it went from 0 to v5 in about 9 months.
- Activity: ~1,100 issues in total, 25 open. One maintainer (`mauriceboe`, ~5,000 commits) and one strong second contributor (`jubnl`, ~700). In D#3403 the maintainer says no feature release before Feb 2027 because of burnout ("mostly on my own"). Only fix releases are planned (12-28, 01-31).
- Size: **184 DB entities** and about **1.4M lines of TypeScript** outside tests. Most features are addons that an admin switches on or off.
- Method: shallow clone; read the entities (`server/src/db/entities`), the shared Zod contracts, the bundled wiki (115 pages) and the Helm chart; searched issues and discussions. Did not run the code.

## TL;DR

TREK is the "everything" self-hosted travel app: day plans with a place pool, bookings, stays, costs with
splitting, packing, to-dos, a journal and photo book, hiking/ski/paddle tours, road trips, Atlas, a vacation calendar,
plugins, an AI assistant and a 453-tool MCP server, plus native iOS/Android shells and a genuinely
offline-capable PWA. Its trip is **a flat list of numbered days plus a trip-wide place pool**. There is
**no Destination/Stop layer, no Leg between cities, and no Leg Options**. Transport is a reservation
that sits on a day. It covers much of our feature list, more polished than we would build, but its
spine is the Wanderlog/AdventureLog "days + pool" model, not our route-first model.

## Feature set

| Area | What exists |
| --- | --- |
| Trips | Title, description, start/end date **or** a date-less "N days" trip (1–999), currency, cover, tags, archive, copy. Moving dates asks "keep bookings on their dates" vs "shift everything"; shortening lists what will be removed before saving. |
| Days | Rows `day_number` + optional `date`, title, notes, per-day default travel mode. Day card shows weather, stay pills (green check-in / grey / red check-out; dashed = pending), rental-car pill. |
| Places | **Trip-scoped pool** (`places.trip_id`). Filter All / **Unplanned** / Planned, by category, tag, rating, and **country/region** (auto reverse-geocoded `place_regions`). Duplicate warning ("'Louvre' is already in this trip"). Per-weekday opening hours, `duration_minutes` (default 60), phone/email/website, Markdown notes, files, linked costs. |
| Itinerary | `day_assignments` = place on a day (order, start/end time, per-visit note, `stay_minutes`, per-leg travel mode, "leave out of route", participants). Multi-day spans via `end_day`. Merged timeline: by time where set, by position otherwise. Dragging a timed item out of order asks "Remove time?". Undo everywhere. |
| Transport / bookings | One `reservations` table with **18 types** (flight, train, bus, car, taxi, bicycle, cruise, ferry, cable_car, transit, hotel, restaurant, event, tour, activity, parking, …). Status **pending / confirmed / cancelled**, confirmation code, travellers, files, costs. Flights/trains/cruises have **multi-leg endpoints** (`reservation_endpoints`: role, sequence, code, lat/lng, **tz, local date, local time**) with stopovers, seat, platform, per-leg booking code. 4,045 bundled airports. Phase labels on multi-day bookings (DEPARTURE / IN TRANSIT / ARRIVAL). |
| Lodging | `day_accommodations`: place + **start day → end day**, check-in window (`check_in`, `check_in_end`), check-out, confirmation. It always comes with a linked `hotel` reservation. Several stays per day allowed (a transfer day). The hotel is auto-seated as the first stop of its check-in day. |
| Booking import | EML / PDF / PKPass / HTML / photos through **KDE KItinerary** or an AI model, with a review step. **Mail ingest addresses** per user/trip (`mail_ingest_*`). AirTrail sync. |
| Maps | Leaflet (any XYZ), MapLibre GL + **OpenFreeMap** (default since 5.3, no token), Mapbox GL (token). Clustering, photo markers, route lines, whole-trip overview. |
| Geocoding / search | Own **TREK Places API** (Overture Maps, ~74M places, hosted by the project at `places.liketrek.com` on sponsor infra) + OSM/Nominatim. Google Places / Amap optional with a key (only for photos/ratings, or when both free sources come back empty). On by default; switched off or self-hosted via env. |
| Routing / travel times | Browser-side **Valhalla** (TREK services) or **OSRM** (public FOSSGIS, ~1 req/s, or your own). Driving / walking / cycling per day, overridable per leg; time + distance shown on the connector between stops. **Public transit via Transitous** (open MOTIS), with Google as fallback. Route segments break at a transport booking. |
| Optimise | Nearest-neighbour + 2-opt on **straight-line** distance, anchored on the day's hotel; locked and timed stops stay put. |
| Google/Apple Maps export | "Open day in Google Maps" = `google.com/maps/dir/lat,lng/lat,lng/…` (coordinates, not names). "Open in CoMaps" (only 2-stop routes become a real route). One place → seven nav apps. **KML for Google My Maps** ("Google Maps cannot take a list of places from another app, but My Maps can"). GPX export per trip. |
| Import | **Google Maps and Naver Maps shared lists**, Google Maps directions links (stops become places), GPX / KML / KMZ. **No Wanderlog import** (no issue for it either). |
| Weather | Open-Meteo 16-day forecast, climate estimate ("Ø") beyond that. No key. |
| Costs | Integer cents, equal/custom splits, multiple payers, settle-up, CSV. FX per expense frozen at entry (Frankfurter). Costs link to places and reservations. |
| Packing | Categories, templates, assignees, private items, **bags with weights** and quantities (lighterpack-like). |
| To-dos | Name, category, due date (absolute), priority, assignee, reminders. Trip-level only, no links to entities; no relative dates. |
| Files | On trip / place / day assignment / reservation / expense via `file_links`; 50 MB each, trash and restore; local or S3. |
| Collaboration | Real-time WebSocket sync; members, guests without login, a permission matrix (17 actions × roles), invite links, **public share link** with toggles (map, bookings, packing, costs, chat, "travel only", hide images, expiry). Chat, polls, notes, "What's Next" card. |
| Notifications | In-app inbox; email, webhook, **ntfy**, Web Push, per event × channel matrix. |
| PWA / offline | Workbox precache of every page; per-user **IndexedDB (Dexie)** trip bundles incl. PDFs; **tile prefetch** for the trip bbox up to z16 (~180 MB cap); offline place search (3,000 POIs per trip); **offline writes queued with `X-Idempotency-Key`**, with a keep-mine / keep-theirs choice on conflict; "force offline". Native iOS/Android apps are WebView shells that load from your server. **No Web Share Target** (can't receive links from the phone share menu). |
| Auth | Password, **OIDC** (one provider, discovery + PKCE, `OIDC_ONLY`, admin from a claim), **passkeys**, TOTP; session list; rate limits; secrets encrypted at rest. |
| API / MCP | Internal `/api` (unversioned, cookie). A small **versioned read-only Public API** with per-key read scopes. **MCP**: Streamable HTTP at `/mcp`, OAuth 2.1 + PKCE + DCR (and CIMD), machine clients (client_credentials), 453 tools / 30 resources / 4 prompts, **35 scopes in 17 groups** on the consent screen, audit log, tools gated by addons. |
| Calendar | ICS feed per trip (`trips.feed_token`) and across all trips. |
| Hiking etc. | Tours addon: hike/walk/run/bike/paddle/ski/horse via Valhalla with SAC grades, elevation, 3D terrain, multi-day stages, GPX compare. Road trip addon (EV, hazards). Out of our scope. |

## Domain model (core tables only)

All core tables use integer PKs; dates and times are stored as **text**; there are no PostGIS types.

```
Trip(title, start_date?, end_date?, currency, costs_mode, feed_token, is_archived)
 ├─< Day(day_number UNIQUE per trip, date?, title, notes, default_transport_mode)
 ├─< Place(name, lat/lng?, address, category→Category(global), tags, duration_minutes,
 │         opening_hours, reservation_status/_datetime, transport_mode, google_place_id, osm_id)
 │     └─1 PlaceRegion(country_code, region_code, region_name)   ← auto, used only as a filter
 ├─< DayAssignment(day→Day, place→Place, order_index int, assignment_time, assignment_end_time,
 │                 end_day, stay_minutes, leg_transport_mode, incoming_leg_transport_mode,
 │                 route_excluded, notes, reservation_status)          ← our "Visit"
 ├─< DayNote(day, text, time?, icon, colour, sort_order float)
 ├─< DayAccommodation(place→Place, start_day→Day, end_day→Day, check_in, check_in_end,
 │                    check_out, confirmation)                          ← our "Stay" (+ a hotel Reservation)
 ├─< Reservation(type, status, title, day?, end_day?, place?, assignment?, reservation_time,
 │               reservation_end_time, confirmation_number, metadata JSON, day_plan_position float,
 │               external_source/id/hash, needs_review, ingest_state)
 │     ├─< ReservationEndpoint(role, sequence, name, code, lat/lng, timezone, local_date, local_time)
 │     ├─< ReservationDayPosition(day, position float)   ← per-day slot for multi-day bookings
 │     └─< ReservationTraveler
 ├─< BudgetItem / PackingItem(+Bag) / TodoItem / TripFile(+FileLink)
 └─< TripMember / ShareToken(share_* flags, expires_at) / InviteToken
```

### Mapping onto our vocabulary

| Ours | TREK | Fit / mismatch |
| --- | --- | --- |
| Trip | `trips` | Good. No trip timezone; no **Home** (start/end at home is not modelled). |
| **Destination** | — (closest: auto `place_regions` filter; a plugin can label days with "the leg of the trip") | **Missing.** The pool is trip-wide; the only grouping is the admin region from reverse geocoding (prefecture/province, not "Nara" vs "Osaka"). |
| **Stop** | — | **Missing.** No arrival/departure-dated stay at a Destination. Days are just numbers with dates; "where am I" is inferred from the stay pill. |
| Day Trip | — | Missing (falls out naturally once Destinations exist). |
| **Leg** | `reservations` with a transport type, attached to a day | Partial. A booking, not a route edge: it has no from-Stop/to-Stop, so "two Stops with no Leg between them" can't be detected. Issue #3398 asks for exactly this ("flight landing at PVG followed by a train from Hongqiao, no warning"). |
| **Leg Option** | — (Collab polls as a workaround) | **Missing.** One booking per transport. #3398 floats "Option A / Option B tracks". |
| Booking Status | `reservations.status` pending / confirmed / cancelled; `places.reservation_status` | Close. No **idea / planned** split before a booking exists; an unbooked Leg is just absent. |
| Stay | `day_accommodations` + linked `hotel` reservation | Good fit: day range, check-in window, several per day, "Pending" shown dashed. No "night without a bed" flag; an overnight Leg does not count as a bed. |
| Idea | `places` without an assignment ("Unplanned" filter) | Good fit for a trip-wide pool. Has category, duration, opening hours; **priority is missing** (only a rating). Places need not have coordinates (shown with a crossed-out pin). |
| Inbox | — | Missing. No share target; list/link import creates places directly. |
| Day Plan | `days` + merged timeline of assignments, notes, reservations | Good fit. Ordering uses **three different position fields** (`order_index` int, `sort_order` float, `day_plan_position` float, plus `reservation_day_positions`) merged by time where set. |
| Travel Day | — (implicit: a transport reservation on the day; "DEPARTURE/ARRIVAL" phases) | Partial. The hotel is auto-seated as the first stop on its check-in day, but the "check-out → Leg → check-in" skeleton isn't generated. |
| Visit | `day_assignments` | Good fit (per-visit time, note, stay minutes, multi-day span). **No done/skipped state** (city walks have check-off; the place pool doesn't). |
| Anchor | `assignment_time` set on an assignment; reservation times | Implicit: a "timed stop is anchored" for the optimiser and for ordering. No estimated times between Anchors and no warning when a plan breaks one or opening hours. Times are bare `HH:MM` with no tz. |
| Today | "What's Next" card (Collab addon), start page = active trip, phone dashboard widgets | Partial. Not a dedicated on-trip screen. |
| To-do | `todo_items` | Manual only; no generated To-dos from gaps or Conflicts; absolute due date only; no link to Stop/Leg/Stay/Idea. |
| Conflict | Date-change dialog lists stays/bookings that will be removed or kept | Only at edit time, as a modal. No persistent Conflict state. |
| Owner / Co-editor / Share link | `trips.user_id` / `trip_members` / `share_tokens` | Good fit, with more than we need (guests, permission matrix, live sync). |

## Tech stack and deployment

- **Backend**: Node 24, **NestJS 11**, MikroORM (migrations are the only schema source) + Kysely-typed repositories, `ws` for real time. Zod contracts in `shared/` used by both sides.
- **DB**: **SQLite** (better-sqlite3, WAL) by default; **PostgreSQL 14–19** via `TREK_DB_URL`, with a shipped SQLite→PG move command. CI runs on both.
- **Frontend**: React 19 + Vite, Zustand, Tailwind, Dexie, Workbox; Leaflet / MapLibre / Mapbox.
- **Packaging**: one image (`mauriceboe/trek`), port 3000, volumes `data` and `uploads`, `ENCRYPTION_KEY` required. Proxy must pass WebSockets on `/ws` and the `Mcp-Session-Id` header on `/mcp` (SSE, buffering off).
- **k8s**: official **Helm chart** (`chart.liketrek.com`), `updateStrategy: Recreate`, **one replica by design**, even on Postgres (real-time and scheduler state live in memory). S3-compatible storage per content category. Fine for a homelab; not horizontally scalable. Podman works the same as Docker.
- **Outbound by default**: place search, address search and Valhalla routing go to the project's hosted services (`places.liketrek.com`, sponsor infra in Frankfurt) unless env vars switch them off or point them at your own copy. Routing requests come from the **browser**.

## Known pain points

- **The model is drifting apart**: #3398 (open) states that Places, Days and Bookings "drift out of sync". Flights and trains aren't bound to station stops, changing a mode doesn't ripple times, and there is no travel-time-vs-gap check. This is the problem our Stop/Leg spine addresses.
- **Upgrade fragility**: #3421 "4.x → 5.3.0 stops with *Refusing to boot*"; earlier #1221 and #628. Heavy migration machinery (legacy baseline, pre-migrate snapshot, `reseat-booked-nights`).
- **Mobile/offline edge cases**: the iOS app blank offline (#3318), Android private DNS (#3329), stale SW behind Cloudflare (#3397), native SSO pinned to `APP_URL` (#3385).
- **Routing cache regressions** (#3228, re-opened three times); the public OSRM limit is ~1 req/s.
- **Mail/AI import misclassification**: hotel mail parsed as a flight (#3271); a booking can't be changed into a transport.
- **MCP OAuth**: consent can't be revoked or narrowed (#3404, D#3405).
- **Small gaps that matter to us**: per-visit duration ignored in the PDF (#3387); opening hours can't be split into several blocks (#3392); early perf issue with 60+ places (#218, closed).
- **Scope and bus factor**: Studio photo books, Vacay, ski routers and plugins in one codebase; one maintainer stepping back for the holidays.

## Worth borrowing

1. **Stay as a day range with a check-in window** (`check_in`, `check_in_end`, `check_out`) shown as green / grey / red pills per day, **dashed when not confirmed**. A cheap, clear status cue for our Booking Status.
2. **Transport endpoints table** (`reservation_endpoints`: role, sequence, code, lat/lng, **IANA tz + local date + local time**). This matches decision 9 exactly and handles stopovers and multi-train fares. Use it for Leg Option segments.
3. **Merged day timeline rule**: order by time where set, otherwise by position; dragging a timed item out of order asks "Remove time?". Locked/timed items are fixed for any reordering. That maps onto our Anchors.
4. **Per-leg travel mode on the connector** between two items, with time and distance, defaulting from the day. "Leave out of route" for places reached on foot from a nearby stop. Segments break at a transport booking.
5. **Hotel auto-seated as the first stop of its check-in day**, plus "optimise from accommodation". Close to our Travel Day skeleton.
6. **Date-change dialog**: "keep bookings on their dates" vs "shift everything", listing what will be removed, in red. This is our decision 8 in another form; copy the UI.
7. **Google Maps hand-off**: they concluded too that Google Maps can't receive lists. **KML for Google My Maps** is the realistic bulk path (answers decision 13). Per day, a `maps/dir/` URL. Note they use coordinates, which loses place names in Google; prefer names or `place_id`s where we have them.
8. **Google Maps / Naver Maps shared-list import** and "Google directions link → places". Very relevant for Korea/Japan (Naver).
9. **Booking import via KDE KItinerary** (EML, PDF, PKPass) with a review step before saving, plus per-trip **ingest email addresses**. A non-LLM extractor to put in front of, or beside, our MCP path (decision 28).
10. **Offline design**: no API responses in the SW cache (shared-device leak); per-user IndexedDB bundles incl. PDFs; `X-Idempotency-Key` on queued writes; keep-mine / keep-theirs. Even for read-only offline (decision 12), the idempotency key and bundle shape are worth copying.
11. **MCP**: OAuth 2.1 + PKCE + DCR, **scopes ticked on the consent screen**, machine clients for unattended agents, audit log, and the AI assistant's "every change waits as a card to apply, undo for 15 min". But build consent **revoke and narrow** from day one (their #3404).
12. **Read-only versioned public API with per-key read scopes**, separate from the internal API.
13. **Free provider defaults**: MapLibre + OpenFreeMap, Open-Meteo, Frankfurter FX, Transitous for public transit (check its coverage of Korea and Japan), Overture-based POIs. Google only as an optional key.
14. **Share link toggles** (map / bookings / costs, "travel only", hide images, expiry) and **blur booking codes** in the UI.
15. **Packing with bags and weights** as a later lighterpack replacement (decision 14 follow-up).

## Where our concept differs

| Our concept | TREK | Implication |
| --- | --- | --- |
| Route first: Home → Stops (dated, at Destinations) → Legs → back Home | Flat days + trip-wide pool; transport and stays hang off days | The spine is different. Adding Stop/Destination/Leg to TREK means changing Days, Places, Reservations, the offline bundle, MCP tools and the UI together. |
| Legs with 1..n **Leg Options**, one selected | One reservation per transport | New concept; no equivalent. |
| Ideas belong to a **Destination**, shared by every Stop there; Day Trips | Pool filtered by admin region | Needs a real Destination entity. |
| Generated **To-dos** from gaps and Conflicts; relative due dates | Manual to-dos; a dialog at edit time | Different engine. |
| Estimated times between Anchors, opening-hours warnings | Times only where typed; straight-line optimiser | We compute the timeline; TREK stores it. |
| Phone opens on **Today** | Dashboard / start page; What's Next inside Collab | We need a dedicated screen. |
| **Inbox** via the phone share menu | No share target | Ours is new. |
| Small, focused, k8s, last-save-wins | Real-time WS, permission matrix, plugins, 184 tables, single replica | We'd carry a lot of weight we don't need. |

## Verdict

**Don't fork; borrow heavily.** TREK is mature and covers ~60% of our features (stays, multi-leg
transport with tz endpoints, offline, OIDC/passkeys, MCP, Google/Naver list import, KML for My Maps), but its
core is "days + place pool" with no Stop/Destination/Leg/Leg Option layer. Retrofitting our route-first
spine would touch most of 1.4M lines across 184 tables, maintained by essentially one person, under AGPL. As a
**benchmark and UI reference** (and possibly as a provider of its Places API and KItinerary import approach) it is the best one we've found.
