# AdventureLog — prior-art research

- Repo: https://github.com/seanmorley15/AdventureLog (GPL-3.0, ~4k stars, ~290 forks, very active)
- Read at commit `e17bc9a` (2026-11-24, release **v0.14.0 "Abisko"**). Docs: https://adventurelog.app
- MCP add-on: https://github.com/seanmorley15/AdventureLogMCP (Python, separate container)
- Method: shallow clone, read Django models, services, docs and changelog, searched GH issues. Did not run the code.

## TL;DR

AdventureLog is a mature **travel log + trip planner**. Its center is a *personal place library*
(Locations with Visits), with world-travel tracking (countries/regions/cities). Trip planning
("Collection" of type `trip`) was rebuilt in v0.14 as a **day-by-day plan with an Ideas bucket**,
drag and drop, multi-day spans for lodging and transport, and a printable Trip Book PDF.
It has **no notion of a multi-city route / "stop"**, **no routing or travel times** (only
straight-line "connect stops"), **no Google/Apple Maps route export**, and **no real offline PWA**.
Its MCP server and API design (If-Match, client IDs, idempotent creates) are worth copying.

## Feature set

| Area | What exists |
| --- | --- |
| Collections | `folder` (unordered group: bucket list, restaurants) or `trip` (day-by-day plan). Dates optional: a trip can be "N days" with a start date set later. Archive, duplicate. |
| Locations ("adventures" before v0.7) | Global, user-owned place library: name, category (user-defined, emoji icon), tags, rating, price, link, description, point, city/region/country (reverse-geocoded in the background). M2M to collections. Photos and attachments. |
| Visits | Multiple dated visits per location (start/end datetime, tz, notes, photos). "Visited" means it has a past visit; otherwise it is "planned". |
| Itinerary | Days 1..N, each with ordered placements; **Ideas** bucket (unplaced); **Trip-wide** bucket (global notes/checklists); optional flag; start/end time per placement; spans over several days ("Day 2 → 4"); insert, duplicate, move or delete a day; shift whole trip dates (DST-aware); jump to today; deep link to a day; "Log visit / Log day" while on the trip. |
| Transportation | car, motorcycle, plane, train, bus, boat, bike, walking, other. From/to text, codes (IATA/station), origin/destination points, start/end tz, flight number, price, optional GPX track. |
| Lodging | type (hotel, hostel, bnb, apartment, campground, …), check-in/out datetimes, tz, reservation number, price, point, address. |
| Notes / Checklists | Markdown note with optional date; checklist with items. Both belong to one collection. |
| Trails & activities | Trails (link or Wanderer), activities from GPX/FIT/TCX/KML/KMZ or Strava/Endurain, with full metrics. Can attach to a day. |
| Maps | MapLibre GL; OpenFreeMap (bright/liberty/dark), Carto, Esri satellite; 2D/3D globe; visited/planned filters; click to add; photo pins; embeddable map. |
| World travel | Countries, regions, cities (bundled dataset v5.2.0); mark visited, auto-marked from locations; stats and milestones. |
| Recommendations | Nearby places by category via OSM Overpass or Google Places; add to a day or to Ideas. |
| Calendar | All trips with stops/transport/lodging; **ICS download**. |
| Sharing | Members with editor/viewer roles, invites, **guest links** (token, role, expiry, revoke), visibility private/signed_in/unlisted/public, published **travel stories** with per-field redaction, comments (threaded, @mentions, per-day), activity feed. |
| Exports | Collection **ZIP archive** (portable between servers, de-duplicates locations on import); full-account backup/restore; **PDF Trip Book** (cover, overview map, bookings and costs, one page per day) and Field Guide; share image. GPX writer for activities. |
| Auth | Password, MFA, API keys (`al_…`, full access, no scopes yet), django-allauth social login: GitHub, Authentik, Authelia, Pocket ID, generic OIDC; can force social-only. Mobile-app OIDC handoff (`adventurelog://auth/callback`). |
| API | DRF under `/api/`, OpenAPI at `/api/schema/`, Swagger at `/api/docs/`. One error shape `{detail, code, fields}`. **If-Match conditional writes and client-chosen UUIDs** ("make offline and multi-device editing safe"). |
| MCP | Separate container `adventurelog-mcp` (Streamable HTTP on :8017; per-user API key as Bearer header; stdio also supported). Tools: search, CRUD for locations/collections/lodging/transport/notes/checklists, day-plan read/place/reorder/set times/rename/length, world-travel marks. Idempotent creates, `version` for optimistic concurrency, **delete tools off unless `MCP_ALLOW_DESTRUCTIVE=true`**. |
| i18n | svelte-i18n, Weblate. |
| Mobile | Responsive web plus a web manifest (`start_url: /dashboard`, standalone). A native mobile app is implied by the auth docs, but no public repo was found. |

### Integrations (external APIs)

- **Geocoding / place search**: OSM Nominatim (default, cached 24h) or **Google Maps** (key; Places search, photos, never cached per ToS).
- **Recommendations**: OSM Overpass or Google Places.
- **Wikipedia** (descriptions/images), **sunrise-sunset.org** (per-day sun times).
- **Map tiles**: OpenFreeMap, Carto, Esri/ArcGIS in the browser; OSM raster for PDF maps (configurable `PDF_MAP_TILE_URL`).
- **Immich** (link or copy photos), **Strava**, **Endurain** (activities), **Wanderer** (trails).
- No flight-status, booking-email parsing, routing (OSRM/Valhalla/Google Directions), or currency-rate APIs.

## Domain model (backend `adventures/models/*`, `worldtravel/models.py`)

All main entities use UUID PKs, `user` FK (owner), `created_at`/`updated_at`. Geo fields are PostGIS
`PointField(srid=4326)`. Money is `django-money` `MoneyField` (amount + currency).

```
User ─┬─< Location ─< Visit ─< Activity (GPX/metrics)
      │     │  ├─ category → Category (per-user, emoji icon)
      │     │  ├─ city/region/country → worldtravel
      │     │  └─ M2M collections ──────────┐
      │     └─< Trail (Wanderer/link)        │
      └─< Collection (type folder|trip) <────┘
            ├─< Transportation   (FK collection, nullable)
            ├─< Lodging          (FK collection, nullable)
            ├─< Note             (FK collection, nullable)
            ├─< Checklist ─< ChecklistItem
            ├─< CollectionItineraryDay (index 1..N, date?, name, description)
            ├─< CollectionItineraryItem  (GenericFK → Location|Lodging|Transportation|Note|Checklist…)
            ├─< CollectionMember (editor|viewer) / CollectionInvite / CollectionGuestLink
            └─< CollectionComment (day?, placement?, parent?) / CollectionActivity (audit verbs)
ContentImage / ContentAttachment: GenericFK onto any of the above (source: upload|google|wikipedia|url|immich)
```

**Collection**: `name, description, type, start_date?, end_date?, timezone, is_archived,
visibility, share_secret, story_groups(JSON), comment_access, shared_with(M2M), primary_image`.
`end_date` is derived from the day count when day-based.

**Location**: `name, location(text address), category, tags[], description, rating, price,
link, coordinates, city/region/country, is_public, collections(M2M)`. A location exists **outside**
any trip and can belong to many collections (shared library model).

**Visit**: `location, start_date, end_date (datetimes), timezone, notes`; images/attachments.

**Transportation**: `type, name, date, end_date, start_timezone, end_timezone, flight_number,
from_location, to_location, start_code, end_code, origin/destination (points), price, link,
rating, collection?`. It is a flat record and does **not** reference Location rows for its endpoints.

**Lodging**: `name, type, check_in, check_out, timezone, reservation_number, price,
coordinates, location(text), collection?`. Not linked to a city/stop.

**Itinerary ordering** (the interesting part):
- `CollectionItineraryDay(collection, index, date?, name, description)`: unique index per
  collection, so days are first-class rows and can be named, inserted or moved.
- `CollectionItineraryItem(collection, content_type+object_id, day?, date?, is_global, order,
  span_end_index?, is_optional, start_time?, end_time?, timezone?, logged_visit?)`.
  Four **partial unique constraints** define four "buckets", each with dense `order`:
  day-keyed (`day`), legacy date-keyed (`date`), **Ideas** (no day, no date, not global),
  **Trip-wide** (`is_global`). Spans use `span_end_index` (start day → end day).
- Start/end datetimes of a placement are read from the target object
  (`start_date` / `check_in` / `date`), so the object's own dates and its placement must be kept
  in sync. The `services/day_plan/` package (registry → ordering → spans → placement) does this
  and also runs inside data migrations.
- Ordering is a plain integer that is re-compacted per bucket (`compact_bucket`). There are no
  fractional indexes and no CRDTs; concurrency is handled with If-Match/version.

**World travel**: `Country(iso2, name, subregion, capital, point)`, `Region(id str, country,
territory?)`, `City(id str, region)`, `VisitedRegion/VisitedCity(user, …)`; the dataset is
downloaded on first boot (`SKIP_WORLD_DATA` skips it).

## Tech stack and deployment

- **Backend**: Django + DRF, GeoDjango/**PostGIS 16**, django-allauth, django-money; drf-spectacular
  OpenAPI; in-process background job queue (worker in the same container, `@job_task`), built-in
  scheduled tasks; memcached (bundled) or Redis cache; gunicorn; import-linter layering rules.
- **Frontend**: **SvelteKit (Svelte 5)** with adapter-node (SSR), Tailwind 4 + daisyUI 5,
  **MapLibre GL** via svelte-maplibre, svelte-dnd-action, LayerChart; Vitest + Playwright.
- **Packaging**: one **all-in-one image** `ghcr.io/seanmorley15/adventurelog` (nginx + gunicorn +
  node SSR + worker + memcached under supervisord) plus a `postgis/postgis:16-3.5` DB. An "advanced"
  compose file splits frontend and backend. ~2 GB RAM on first boot (world-data import).
- **k8s**: Kustomize base (`k8s/base`): Secret, 2 PVCs (db, media), PostGIS StatefulSet, app
  Deployment `replicas: 1`. Media sits on a local volume by default; **S3 storage** is optional.
  It is single-replica in practice because the worker and cache run in the pod. It works on k8s but
  is not cloud-native (no separate worker Deployment, no HPA story).
- Many proxy-specific docs (Caddy, Traefik, NPM, Synology, Unraid, Proxmox LXC). Cookie-domain
  bugs come up repeatedly (#1413, #1435, #1119).

## Known pain points and limitations

From issues (open unless noted) and from the code:

- **No real routing or travel times.** Distance is as the crow flies (#1135 "Distance by car using
  Google Maps API"). "Connect stops" draws straight lines. Route planning as a first-class object is
  requested (#1033 "Planning Routes", with a comment that routes should link locations and
  transport modality). Travel-line visualization and an AirTrail integration are requested (#1037).
- **No multi-city trip structure.** A trip is a flat list of days. There is no "stop/base" grouping,
  and lodging is not tied to a stop. Related requests: #953 (bookmark restaurants inside
  Locations), #323 (closed; multiple locations in one adventure).
- **Offline/PWA is weak.** There is a manifest, but the service worker sits at
  `src/service-worker/indes.ts` (typo). SvelteKit only auto-registers `service-worker.(js|ts)` or
  `service-worker/index.*`, so **it appears never to be registered**. Even if it were, it is
  network-first with an opportunistic GET cache and has no data sync. The suggested offline answer is
  "print the Trip Book PDF". The If-Match and client-ID API groundwork exists, but no client uses it
  offline.
- **Mobile UX friction**: plan navigation on a small screen (#1425: wants a pinned Ideas/Trip-wide,
  a "Today" button, resizable map, dates instead of "Day n"); hidden attachment buttons on narrow
  screens (#832); hamburger behavior (#659).
- **Timezone and calendar edge cases**: timed stops shown as all-day (#1431); midnight-UTC transport
  (closed #1327); trip vs. event tz (#1458). Changing dates deleted items (closed #1328). Per-object
  tz fields everywhere make this hard.
- **Import gaps**: no Google Maps lists/Takeout import (#916), no Polarsteps (#765), no KML/pin
  import/export for locations (#773, #703 CoMaps), no booking-email parsing (#563), no
  Dawarich/Reitti (#742, #854).
- **Missing booking fields**: booking status (#1445), booking reference on transport (#933);
  lodging has `reservation_number`, transport does not.
- **Performance**: large GPX tracks broke collection load (closed #1164); paging bug >25
  collections (#1423); API-key auth took ~300 ms per request until v0.14.
- **Integrations brittle**: Immich offline makes the UI hang (#980); Endurain auth changes (#1412).
- **Data model legacy**: "adventure" → "location" rename, date-keyed → day-keyed trips, `is_public`
  mirrored from `visibility`. Each change needed migration code that runs the day-plan engine inside
  migrations. This is a warning against storing derived dates in two places.
- **API keys are all-or-nothing** (no read-only scope), which the MCP docs call out.

## Borrow vs. differ (for travelog)

### Worth borrowing

1. **Ideas bucket + day placements as a separate join table** (`ItineraryItem` with polymorphic
   target, `order`, optional, start/end time, span). This maps directly onto our level 2 (idea board)
   → level 3 (day plan): an idea is a place in a stop's pool; scheduling it creates a placement.
2. **Days as first-class rows** (index + optional date, nameable) and **trips anchored or
   unanchored** (N days, start date later). "Shift dates" keeps the relative plan intact.
3. **Trip timezone as default** for new items, with per-leg start/end tz on transport.
4. **API concurrency primitives**: If-Match / `version`, client-chosen UUIDs, idempotent creates.
   These are exactly what an offline outbox and an MCP agent both need. Design them in from day 1.
5. **MCP server design**: per-user Bearer key passed through, **destructive tools off by default**,
   dedup check before create, a `whoami` tool, high-level "plan" tools (place on day, reorder, set
   times) rather than raw CRUD only.
6. **Guest links with role + expiry + revoke**, editor/viewer roles, and redaction toggles for shared views.
7. **Portable trip archive (ZIP)** that excludes sharing info and dedups places on import; ICS export.
8. **Provider abstraction**: `providers/{geocoding,places,recommendations}/{osm,google}.py` with
   OSM as the free default and Google optional (respecting no-cache ToS). Background geocoding
   tasks queued in the same transaction.
9. **Stack ideas**: MapLibre + OpenFreeMap vector tiles (free, no key); PostGIS points; drag and drop
   with long-press on touch (#1089).

### Where our concept differs (and AdventureLog gives us no help)

| Our concept | AdventureLog | Implication for travelog |
| --- | --- | --- |
| L1 **route of stops** (cities) with long-haul legs and one lodging per stop | Flat list of days; transport and lodging float freely with datetimes | We need a `Stop` entity (place, arrive/depart dates, lodging FK) and a `Leg` between consecutive stops. Days derive from stops, not the reverse. |
| L2 **per-stop idea board** on a map | One trip-wide Ideas bucket, no stop scoping | Ideas belong to a stop; the map is filtered per stop. |
| L3 **day plans from/to lodging or transit hub with travel times** | Ordered stops, straight lines, no times between items | Need a routing provider (OSRM/Valhalla/GraphHopper self-hosted, or Google Directions/Routes optional), per-segment mode, cached durations, implicit start/end anchors. |
| **Export to Google/Apple Maps** directions | Only "open this place" links (`maps.apple.com/?q=`, `google.com/maps/search`) | Build multi-waypoint URLs (`google.com/maps/dir/?api=1&origin&destination&waypoints&travelmode`; Apple `maps.apple.com/?saddr&daddr`). Note waypoint limits. |
| **Mobile-first on-trip PWA, offline read** | Desktop-first responsive; SW effectively absent; PDF as offline fallback | Make offline read a core requirement: precached shell, per-trip data snapshot in IndexedDB, cached tiles for stop areas (or a static map image per day), "Today" as the landing view. |
| **MCP for agents** as a first-class surface | Optional separate container in Python that wraps the REST API | Consider shipping MCP in-process or as a thin sidecar from the start. Scoped tokens (read-only / trip-scoped) would fix AdventureLog's all-or-nothing keys. |
| Personal / small-group, self-hosted, k8s | Multi-tenant features (public profiles, stories, billing/cloud app, world-travel stats) | Skip world-travel tracking, stories, comments, and activities/Strava for v1. That keeps the model small. |
| Place library | Global user-level Location library, M2M to collections, with visits | Decide early: trip-scoped places (simpler, offline-friendly) vs. a global library with reuse. AdventureLog's library + visits model drives a lot of its complexity. |

### Anti-patterns to avoid (lessons)

- Storing an item's dates **both** on the object and implicitly on its placement. AdventureLog has
  to `sync_projection` / `write_object_dates` between them. Pick one source of truth (we derive from
  stop/day).
- Several timezone fields per object without a clear rule. Prefer local date and time plus a tz taken
  from the stop/place, and store instants only where they are real (flight departures).
- A generic FK for itinerary targets is flexible but makes queries, constraints and backups heavier.
  A small closed set of placement kinds (place, note, transit-ref) may be clearer.
- An all-in-one supervisord container is convenient for a homelab but fights k8s. Keep web, worker and
  DB separable even if one image serves several roles.
