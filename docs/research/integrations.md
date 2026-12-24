# Travelog: external APIs and data sources

Status: research, 2026-12-17. Scope: single user (plus maybe one travel partner), self-hosted on k8s, first trip South Korea + Japan.
Prices are list prices seen on the cited pages on 2026-12-17. **⚠** marks something deprecated or changed recently. **(unverified)** marks something I could not confirm from a primary source in this pass.

## Cross-cutting findings

1. **Google content can't go on a non-Google map.** The Google Maps Platform Service Specific Terms (last modified 2026-12-16) say: Places API §15.2 and Routes API §20.2, "Customer must not use Google Maps Content from the [Places|Routes] API in conjunction with a non-Google map." Place IDs may be stored indefinitely. Lat/lng may be cached for at most 30 days. Names, addresses and reviews may not be stored. The one exception is **Places UI Kit** (§16.1), which may be shown "with or without any map, including a non-Google Map." ([terms](https://cloud.google.com/maps-platform/terms/maps-service-terms), [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies))
   → An offline MapLibre PWA can't be built on Google data. Use open data (OSM/Overture) for anything stored or drawn, keep Google `place_id`s only as link keys, and hand navigation off through deep links.
2. **⚠ Google Maps in Korea.** On 2026-02-27 Korea conditionally approved Google's export of 1:5,000 map data, which would enable walking and driving directions ([Korea Times](https://www.koreatimes.co.kr/business/companies/20260227/korea-conditionally-approves-google-request-to-export-map-data), [TechCrunch](https://techcrunch.com/2026/02/27/south-korea-opens-the-door-to-let-google-maps-operate-fully)). As of December 2026 I found no confirmed rollout; later reporting still describes driving directions as missing ([BGR](https://www.bgr.com/2207179/why-google-maps-doesnt-work-south-korea/)). Treat Google walk/drive in KR as unavailable and Naver/Kakao as primary there. Google transit in KR does work.
3. **⚠ Amadeus Self-Service is gone.** The portal was shut and keys disabled on 2026-07-17; only the Enterprise portal remains, and the amadeus4dev GitHub org is archived ([PhocusWire](https://www.phocuswire.com/amadeus-shut-down-self-service-apis-portal-developers), [Skift](https://skift.com/2026/09/03/amadeus-brings-travel-tech-into-claude/)). Kiwi Tequila has been invite-only since 2024 ([Kiwi](https://media.kiwi.com/articles-and-interviews/better-for-business-kiwi-com-takes-a-new-approach-to-partnerships/)). Free flight-search APIs have largely disappeared.
4. **⚠ Google pricing model (since 2025-03-01).** The $200 monthly credit was replaced by free caps per SKU: 10k/month for Essentials, 5k for Pro, 1k for Enterprise ([pricing categories](https://developers.google.com/maps/billing-and-pricing/pricing-categories), [March 2025 changes](https://developers.google.com/maps/billing-and-pricing/march-2025)). The legacy Directions and Distance Matrix APIs can't be enabled on new projects, so use the Routes API ([Directions legacy best practices](https://developers.google.com/maps/documentation/directions/web-service-best-practices)).

---

## 1. Map rendering and tiles

| Option | What | Auth | Free tier / price | ToS notes | Self-host | KR/JP |
|---|---|---|---|---|---|---|
| **MapLibre GL JS** | OSS WebGL renderer (vector), PMTiles via `pmtiles` protocol | none | free (BSD) | n/a | yes (it's a lib) | renderer only |
| **OpenFreeMap** | Hosted OpenMapTiles vector tiles + styles | **no key** | unlimited views, commercial OK, donation-funded, no SLA, "may discontinue at any time" | Offline downloads allowed only if ≤3,000 tiles and ≤50 MB per user-started download, ≤4 parallel requests, unique UA. Attribution required. ([ToS](https://openfreemap.org/tos/)) | yes, MIT ([repo](https://github.com/hyperknot/openfreemap)); weekly planet in PMTiles/MBTiles | OSM data; good in Seoul/Tokyo, `name:en` coverage varies |
| **Protomaps** | Basemap as a single PMTiles file + styles | none (file) | free; daily planet builds ~120 GB z0–15 ([downloads](https://docs.protomaps.com/basemaps/downloads)) | ODbL, OSM attribution; hotlinking builds discouraged, copy to own storage | **yes**: serve a `.pmtiles` from S3/MinIO/nginx (HTTP range requests) | same OSM data |
| **MapTiler Cloud** | Tiles, styles, geocoding, satellite | key | Free: 5k map sessions/mo, 100k API req/mo, non-commercial/personal, service pauses at quota. Flex $30/mo ([pricing](https://www.maptiler.com/cloud/pricing/)) | logo on Free | MapTiler Server (paid) | OSM; has satellite |
| **Stadia Maps** | Tiles, geocoding (Pelias), routing (Valhalla) | key | Free: 200k credits/mo, **no commercial use**. Vector tile = 1 credit, geocode/route = 20 credits. Starter $20/mo ([pricing](https://stadiamaps.com/pricing/)) | Geocoding results may only be stored temporarily below the Standard plan | n/a | OSM |
| **Mapbox GL JS** | Tiles, Search, Directions | token | 50k web map loads/mo free, then $5/1k ([pricing](https://www.mapbox.com/pricing)) | GL JS v2+ is proprietary. Temporary geocoding results "cannot be stored or cached"; permanent geocoding costs $5/1k with no free tier | no | weak in KR |
| **Google Maps JS** | Google basemap | key + billing | Dynamic Maps Essentials 10k loads/mo free | no tile caching or offline; required if you want to show Places/Routes content on a map | no | KR basemap fine; JP excellent |

**Offline PWA.** Use the `pmtiles` CLI to cut per-stop extracts from a Protomaps or OpenFreeMap planet build, e.g. `pmtiles extract planet.pmtiles seoul.pmtiles --bbox=126.76,37.41,127.18,37.70 --maxzoom=15` ([CLI docs](https://docs.protomaps.com/pmtiles/cli)), then store the file in OPFS or IndexedDB and serve it through a custom MapLibre protocol. Size estimates (mine, unmeasured; each zoom level roughly doubles the size, so check with `pmtiles extract --dry-run`): about 30–80 MB for a dense city core at z0–15, about 100–250 MB for greater Seoul or Tokyo, and a few MB for a whole country at z0–10 as an overview layer. A z0–15 extract per stop plus a z0–10 country layer should fit well within PWA storage. iOS evicts storage for Safari tabs that aren't installed, so installing the PWA to the home screen matters.

**Recommendation:** MapLibre GL JS, with OpenFreeMap online in the MVP and self-hosted Protomaps PMTiles (one planet file in MinIO plus per-stop offline extracts) as the offline path. Skip Mapbox and Google as the basemap.

---

## 2. Places search, geocoding, POI details, Google list import

| Option | What | Auth | Price / limits | Storage and display terms | Self-host | KR/JP |
|---|---|---|---|---|---|---|
| **Google Places API (New)** | Best POI data: hours, ratings, photos | key | Text Search Essentials (IDs only) **free and unlimited**. Text Search Pro $32/1k (5k free). Place Details Essentials $5/1k (10k free), Pro $17/1k (5k free), Enterprise $20/1k (1k free). You're billed at the highest SKU your field mask touches ([billing](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing), [pricing](https://developers.google.com/maps/billing-and-pricing/pricing)) | `place_id` may be stored forever; lat/lng ≤30 days; no storing names, addresses or reviews; **not on a non-Google map**. Places UI Kit is the exception | no | excellent JP; good KR POIs |
| **Foursquare Places API** | POI search/details/tips/photos | key | Pay as you go. Pro endpoints: first ~10k calls free per the product page (the pricing page says 500, so the sources conflict), then $15 CPM. Premium (photos/tips) $18.75 CPM ([pricing](https://foursquare.com/pricing/)) | see their ToS | no | OK JP, thinner KR |
| **FSQ OS Places** (open data) | ~100M POIs, Apache 2.0 | none | free bulk download | storable, any map | yes (it's data) | same as above |
| **Overture Maps places** | 90.3M places (2026-11-18 release), GeoParquet on S3/Azure, query with DuckDB | none | free | Per-record license: Apache 2.0 for Foursquare-sourced records, CDLA-Permissive-2.0 or CC0 for others; no ODbL share-alike ([guide](https://docs.overturemaps.org/guides/places)). **⚠** Schema v2.0.0 (2026-09) removed `categories` in favour of `basic_category`/`taxonomy` | yes: ingest a bbox into PostGIS | decent; no hours or ratings |
| **Nominatim** (OSM) | Geocode / reverse geocode | none | public instance: max 1 req/s, no bulk, attribution required ([policy](https://operations.osmfoundation.org/policies/nominatim/)) | ODbL | yes (Postgres, heavy for planet, fine for KR+JP) | KR/JP addresses mediocre; place names OK |
| **Photon** | Search-as-you-type over OSM | none | public photon.komoot.io under fair use | ODbL | yes (prebuilt country dumps, light) | as OSM |
| **Pelias** | Full geocoder (OSM + OA + WOF) | — | via Stadia, or self-host | — | yes (heavy) | as OSM |
| **Mapbox Search Box** | Search + POI | token | 500 sessions/mo free; temporary results can't be stored | restrictive | no | weak KR |
| **Kakao Local API** | KR keyword/category/address search | Kakao REST key | 100k/day keyword search free ([quota](https://developers.kakao.com/docs/ko/getting-started/quota)). **⚠** Free-quota rules changed 2026-07-21: only the first app per account gets the free quota | no "must display on Kakao map" rule found | no | **best KR POI coverage** |

**Importing Google Maps saved lists:**
- **Takeout → "Saved"** gives one CSV per list. Rows carry title, note and a Maps URL, with **no coordinates**, and only lists you own are exported, not lists shared with you ([help](https://support.google.com/maps/answer/7280933), [Data Portability schema "save"](https://developers.google.com/data-portability/schema-reference/save)). Resolve each row by taking the name or CID from the URL, running Places Text Search **IDs-only (free)** to get a `place_id`, then matching against OSM or Overture for coordinates you're allowed to store. Alternatively, fetch Google lat/lng and re-fetch every 30 days.
- **Google Data Portability API** is the same data over OAuth, which suits a recurring sync. It's aimed at EEA users. (unverified for non-EEA)
- **Shared list URLs** (`maps.app.goo.gl/...`) have no official API. Community scrapers exist, but they're brittle and against ToS. Skip, or make it a best-effort "paste link" feature.

**Recommendation:** Store places as your own records with OSM/Overture coordinates, an optional Google `place_id` and an optional Kakao place ID. Search with self-hosted Photon (OSM) plus Kakao Local for Korea, and fall back to Google Text Search IDs-only, which costs nothing, to attach a `place_id` for deep links. Show rich Google details (hours, rating, photos) only through Places UI Kit, or by linking out. Import Google lists from Takeout CSV.

---

## 3. Routing and travel times

| Option | Modes | Auth / price | ToS | Self-host | KR | JP |
|---|---|---|---|---|---|---|
| **Google Routes API** (`computeRoutes`, `computeRouteMatrix`) | drive, walk, bike, 2-wheeler, **transit** | key. Essentials: 10k/mo free, about $5/1k (unverified exact) | **not with a non-Google map** (§20.2); lat/lng ≤30 days | no | transit yes; walk/drive ⚠ see cross-cutting #2 | excellent incl. transit |
| **Apple Maps Server API** (directions, ETA) / MapKit JS | drive, walk, transit | Apple Developer Program ($99/yr). 25k service calls/day shared between the Server API and MapKit JS, plus 250k MapKit JS map views/day ([MapKit JS](https://developer.apple.com/maps/mapkitjs/), [Server API](https://developer.apple.com/documentation/applemapsserverapi)) | display terms unverified | no | weak data | good |
| **Valhalla** | drive, walk, bike, multimodal with GTFS, isochrones, elevation | free, MIT | ODbL attribution | **yes**. KR+JP Geofabrik extracts are about 2–3 GB PBF, needing a few GB of RAM to build (estimate) | walk/drive from OSM: decent | decent |
| **OSRM** | drive/walk/bike profiles, fast matrices | free, BSD | ODbL | yes, but one profile per instance | OK | OK |
| **GraphHopper** | road profiles + GTFS public transit | free, Apache 2.0 (hosted API is paid) | — | yes | OK | OK |
| **MOTIS 2 / Transitous** | intermodal transit (GTFS + GTFS-RT) | Transitous hosted API is free under its usage policy ([docs](https://transitous.org/doc/)) | community, no SLA | **yes** ([motis](https://github.com/motis-project/motis)) | feeds sparse (unverified) | partial: GTFS-JP mostly buses, little JR/Shinkansen |
| **OpenTripPlanner 2** | transit + OSM | free | — | yes (JVM, heavy) | same GTFS gap | same GTFS gap |
| **Navitia** | transit API | key | — | OSS core | coverage mostly France/EU | no |
| **Kakao Maps REST** | **walk, transit, bicycle** routing | Kakao key; 1,000/day free per mode, then 10 KRW/call ([quota](https://developers.kakao.com/docs/ko/getting-started/quota)) | — | no | **best** | — |
| **Kakao Mobility Navi API** | car only; waypoints, multi-origin/destination | 10k/day free car routes ([price](https://developers.kakaomobility.com/price/)) | partner contact for signup | no | car | — |
| **NAVER Cloud Maps** | Directions 5/15 (car, up to 5 or 15 waypoints), Geocoding, Dynamic Map | NCP account; free quota for the primary account only ([overview](https://guide.ncloud-docs.com/docs/en/maps-overview)). **⚠** New "Maps" service replaced the old one on 2024-10-17 | quotas and display terms unverified (docs pages returned 404) | no | car | — |
| **NAVITIME** (RapidAPI) | JP transit door-to-door + fares | RapidAPI key; enterprise otherwise | train times are NAVITIME estimates, not real timetables ([RapidAPI](https://rapidapi.com/navitimejapan-navitimejapan/api/navitime-route-totalnavi)) | no | — | good |
| **Ekispert (駅すぱあと) API** | JP rail/transit, fares, timetables | business contract; an MCP server launched 2026-01 ([BCN](https://www.bcnretail.com/news/detail/20260116_590264.html)) | pricing not public (unverified) | no | — | best JP rail data |

**Notes.** The in-app question is mostly "how long between stops A→B→C on day N", i.e. walk or drive durations. Self-hosted Valhalla on OSM answers that fully offline-capable, with no ToS issues. Transit times in Japan and Korea are the hard part: open GTFS lacks JR and Shinkansen, and Seoul metro coverage is uncertain. For transit, either (a) show an estimate from Valhalla straight-line or walk heuristics and deep-link to Google, Naver or Kakao for the real plan, or (b) call Google Routes TRANSIT and show the result only in a list view with no map. That is legally grey given "in conjunction with a non-Google map", so prefer (a) unless the day view uses a Google basemap.

**Recommendation:** MVP: self-hosted Valhalla (KR+JP OSM extracts) for walk and drive durations and polylines, with transit handled by deep links. Later: Kakao walk/transit for KR stops (1k/day is plenty), and MOTIS with whatever GTFS-JP/ODPT feeds exist. Skip Navitia, OSRM and OTP.

---

## 4. Exporting a day route to navigation apps

| Target | URL format | Waypoint limit | Notes |
|---|---|---|---|
| **Google Maps** (all platforms) | `https://www.google.com/maps/dir/?api=1&origin=…&destination=…&waypoints=A%7CB%7CC&travelmode=walking&dir_action=navigate` (+ `origin_place_id`, `destination_place_id`, `waypoint_place_ids`, `avoid=tolls,highways,ferries`) | "up to three waypoints supported on **mobile browsers**, and a maximum of **nine** waypoints supported otherwise". URL ≤2,048 chars ([docs](https://developers.google.com/maps/documentation/urls/get-started)) | Modes: `driving, walking, bicycling, two-wheeler, transit`. Waypoints are ignored where unsupported. In practice transit ignores waypoints (unverified; Kakao documents the same limitation). No key needed. Search: `/maps/search/?api=1&query=…&query_place_id=…` |
| **Apple Maps** (**⚠ new unified URLs**, iOS 18.4+ / macOS 15.4+ / watchOS 11.4+) | `https://maps.apple.com/directions?source=…&destination=…&waypoint=…&waypoint=…&mode=walking` (+ `source-place-id`, `destination-place-id`, `waypoint-place-id`, `avoid=tolls,highways,…`, `transit-preferences=bus,subway,…`) | **multiple `waypoint` params supported**, count limit not documented. All examples use `mode=driving` ([docs](https://developer.apple.com/documentation/mapkit/unified-map-urls)) | Modes: `driving, walking, transit, cycling`. Place: `/place?coordinate=lat,lon&name=…`. Legacy `saddr/daddr` only supports two points |
| **KakaoMap** (web + app) | `https://map.kakao.com/link/by/{car\|traffic\|walk\|bicycle}/{name},{lat},{lng}/{name},{lat},{lng}/…` and `/link/to/{name},{lat},{lng}` | **up to 5 waypoints**; `traffic` (transit) takes no waypoints ([guide](https://apis.map.kakao.com/web/guide/#routeurl)) | Latitude first. Subway: `/link/by/subway/seoul/{from}/{to}` |
| **NAVER Map** (app) | `nmap://route/{car\|public\|walk\|bicycle}?slat=…&slng=…&sname=…&dlat=…&dlng=…&dname=…&appname={your.site}` | car supports waypoints `v1lat/v1lng/v1name … v5` (unverified) | `appname` is required. App scheme only; there's no documented https fallback ([docs](https://guide.ncloud-docs.com/docs/en/maps-url-scheme)) |
| **Google My Maps** | import KML/KMZ, GPX, CSV, XLSX via the web UI | 10 layers; about 2,000 features per layer (unverified) | No API. Good for a whole-trip overview, not navigation |
| **GPX/KML file** | generate server-side | — | For Organic Maps/OsmAnd (offline navigation), Garmin, My Maps |

**Recommendation:** MVP: a per-day "Navigate" menu with Google, Apple and Kakao links (Naver too in KR). Chunk legs automatically: 3 waypoints when the user agent is a mobile browser, 9 otherwise for Google, 5 for Kakao. Transit legs become single A→B links. Also offer a GPX/KML download.

---

## 5. Long-haul transport discovery and status

| Option | What | Status / access | Price | Verdict |
|---|---|---|---|---|
| **Google Flights** | — | no API | — | link out with a prefilled search URL |
| **⚠ Amadeus Self-Service** | flight offers, airports | **shut down 2026-07-17**; Enterprise only | — | skip |
| **⚠ Kiwi Tequila** | multi-carrier search | invite-only since 2024 | — | skip |
| **Duffel** | NDC/GDS search + booking | self-serve, sandbox free | $3/order + 1% managed content. Searches beyond a 1500:1 search-to-book ratio cost $0.005 each ([pricing](https://duffel.com/pricing)) | possible for "what flies A→B on date X", but it's a booking API; low priority |
| **Rome2Rio** | multimodal A→B overview (fly/train/bus/ferry, durations, carriers) | public Search API docs exist (v1.4), but access is partner/B2B and the white-label product was axed ([PhocusWire](https://www.phocuswire.com/rome2rio-axes-white-label-to-prioritise-own-consumer-brand)). **A Rome2Rio MCP connector exists for Claude** (`get-routes`, `get-schedules`). Test Busan→Fukuoka returned Fly ~117 min (T'way), Ferry ~460 min (Starline/Iki-Tsushima), Car ferry ~540 min (Camellia Line) | — | **use from the AI agent side** (MCP), not inside the app |
| **AeroDataBox** | flight status by number + date, airport boards | RapidAPI / API.market | free ~400–700 units/mo (sources disagree); status lookup = 2 units ([tutorial](https://api.market/blog/aedbx/aerodatabox/aerodatabox-flight-data-api-tutorial)) | **MVP for flight status** |
| **FlightAware AeroAPI** | status, tracks | key | Personal tier with small monthly credit (unverified) ([AeroAPI](https://flightaware.com/commercial/aeroapi/)) | alternative |
| **AviationStack** | status | key | small free tier (~100 req/mo, unverified) | weak |
| **JP rail** | NAVITIME (RapidAPI), Ekispert (contract), Jorudan (business) | no free official Shinkansen API. ODPT open data covers mostly Tokyo operators/buses. GTFS-JP v4.0 (MLIT 2026-03) is mostly bus feeds | — | link out (NAVITIME, Google transit, SmartEX); store as manual bookings |
| **KR rail** (Korail/SRT) | — | no public booking API. National (MOLIT/TAGO) train-info API on data.go.kr (unverified) | — | manual bookings + link out to letskorail / SRT |
| **Deutsche Bahn / Trainline** | DB API Marketplace (timetables); Trainline no public API | — | — | not relevant for KR/JP; later |
| **GTFS feeds** | Mobility Database / Transitland | free | — | only for later MOTIS work |

**Recommendation:** The app doesn't search for transport. Legs are entered manually or ingested from booking emails. The AI agent uses the Rome2Rio MCP for "how do I get from X to Y". Flight status comes from AeroDataBox, refreshed for legs within 48 h. Skip Amadeus, Kiwi and Skyscanner.

---

## 6. Booking ingestion

| Option | What | Cost / limits | Self-host | Notes |
|---|---|---|---|---|
| **Cloudflare Email Routing + Email Workers** | catch-all on own domain → Worker gets the raw MIME → POST to the app | free (needs domain DNS on Cloudflare) | no (but tiny) | Parse with `postal-mime` in the Worker. Easiest "forward to trips@" setup |
| **Mailgun / Postmark inbound** | webhook with parsed JSON | Postmark inbound is on paid tiers (unverified). Mailgun inbound routes on its plans (unverified) | no | fine, but redundant if on Cloudflare |
| **Self-hosted IMAP poll** | dedicated mailbox (or plus-address filter), poll with IDLE | free | **yes** | most private; no inbound DNS changes; works with any provider |
| **schema.org JSON-LD in emails** | `FlightReservation`, `LodgingReservation`, `TrainReservation`, `BusReservation`, `RentalCarReservation`, `EventReservation` ([Gmail markup](https://developers.google.com/workspace/gmail/markup/reference/flight-reservation)) | free | — | Many airlines, OTAs and hotel chains embed it. Parse it first, deterministically. Presence varies by sender (Booking.com/Airbnb: unverified) |
| **KDE Itinerary / KItinerary extractor** | OSS (LGPL) extractor for emails, PDFs, Apple Wallet passes, IATA BCBP boarding-pass barcodes, rail tickets; many vendor-specific extractors ([invent.kde.org](https://invent.kde.org/pim/kitinerary)) | free | **yes** (CLI `kitinerary-extractor`, can run in a container) | outputs schema.org JSON-LD; best open "TripIt-style" parser |
| **.ics attachments** | VEVENT with times/locations | free | — | `ical.js`. Useful fallback for times, weak on structure |
| **LLM extraction** | Claude structured output → your booking schema | per-token | — | Handles Korean/Japanese emails and PDFs. Run it last, with a human-confirm step |
| **TripIt API** | legacy partner API | unclear status | no | skip |

**Pipeline:** mail arrives (IMAP or CF Worker) → store raw `.eml` → JSON-LD → KItinerary → LLM fallback → propose a booking (draft) → confirm in the UI or via MCP. The MCP server exposes `add_booking`/`list_trips` so an external agent (e.g. Claude reading a Gmail connector) can do the same without the email pipeline.

**Recommendation:** MVP: MCP `add_booking` plus a self-hosted IMAP poll with JSON-LD → LLM. Later: KItinerary sidecar, Cloudflare Email Worker. Skip TripIt.

---

## 7. Hiking routes and Garmin export

| Option | What | Access | Notes |
|---|---|---|---|
| **OSM Overpass** | `relation[route=hiking]` (+ `osmc:symbol`, `distance`), trails, huts, peaks | public overpass-api.de (fair use); **self-host** possible | ODbL; good JP mountain coverage, OK KR (Bukhansan, Jirisan) |
| **Waymarked Trails** | renders OSM hiking relations; per-route GPX | unofficial JSON/GPX endpoints, e.g. `hiking.waymarkedtrails.org/api/v1/details/relation/{id}/gpx` (unverified, no documented API) ([wiki](https://wiki.openstreetmap.org/wiki/Waymarked_Trails)) | good for "link to route page" |
| **Komoot** | — | partner-only API. **⚠** Bending Spoons acquired it 2025-03 and laid off most staff ([DC Rainmaker](https://dcrainmaker.com/2025/03/komoot-acquired-history-says-this-wont-end-well.html)) | skip |
| **AllTrails** | — | no public API; GPX export behind paywall | skip |
| **Outdooractive** | curated tours, GPX | paid API license + terms; GPX downloads must be tracked ([dev docs](https://developers.outdooractive.com/Overview/Guidelines.html), [API terms](https://corporate.outdooractive.com/en/api-terms)) | weak in Asia; skip |
| **YAMAP / Yamareco** (JP) | huge JP hiking community | no documented public API found | link out |
| **Korea** | Durunubi (KTO trail portal: Haeparang, Jirisan Dulle-gil) and Korea Forest Service trail datasets on data.go.kr (unverified) | free data.go.kr key | worth a spike later |
| **Elevation** | Open-Meteo Elevation API (Copernicus 90 m, free), OpenTopoData (self-host SRTM/ASTER), Valhalla `/height` | free | add an elevation profile to GPX |
| **GPX generation** | from Valhalla pedestrian route or OSM relation geometry | — | GPX 1.1 track + waypoints |

**Garmin:**
- **Courses API** publishes courses to Garmin Connect, which syncs them to the watch. It's **Enterprise/business only** and approval-based ([Courses API](https://developer.garmin.com/gc-developer-program/courses-api/), [overview](https://developer.garmin.com/gc-developer-program/overview)). There are third-party reports that the application form was unavailable ([Terra](https://tryterra.co/blog/garmin-connect-developer-program-pause)).
- **⚠** The new **Personal API** (2026-10) covers only the user's own activity and health data, not courses ([personal FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/), [the5krunner](https://the5krunner.com/2026/10/22/garmin-personal-api/)). Not usable for this.
- Practical paths: (1) download GPX, then use Garmin Connect web (Courses → Import) or the mobile app and sync; (2) USB sideload of GPX/FIT to `GARMIN/NewFiles` on many devices; (3) send to phone, open in Garmin Connect. Unofficial Connect libraries (e.g. `garth`) can upload courses but break ToS and break often.
- Open alternatives: Organic Maps/OsmAnd import GPX for offline phone navigation.

**Recommendation:** Later (not MVP): Overpass discovery near a stop, plus GPX download with an elevation profile. Garmin export is manual GPX import. Skip Komoot, AllTrails, Outdooractive and the Garmin Courses API.

---

## 8. Misc (one line each)

- **Weather:** Open-Meteo forecast + Climate/Historical API (monthly normals for trip planning). No key, free for non-commercial use (~10k calls/day), self-hostable (AGPL) ([docs](https://open-meteo.com/en/docs)). **MVP.**
- **Timezone from coordinates:** compute offline with `tz-lookup`-style libraries or timezone-boundary-builder data, and store an IANA tz per stop. Avoid Google Time Zone API calls. **MVP** (needed for flight times).
- **Exchange rates:** Frankfurter (ECB reference rates incl. JPY and KRW, free, self-hostable) ([frankfurter.dev](https://frankfurter.dev)). **Later.**
- **Country info:** REST Countries (currency, calling code, driving side). There's no good free plug-type or visa API: plug types as a small static table, visa as a link to the official government page. Timatic/Sherpa are commercial. **Later.**
- **Place photos:** Wikimedia Commons via Wikidata `P18` (per-image license and attribution). Unsplash API for generic city covers (hotlink plus attribution required; demo key ~50 req/h). Google photos only via Places UI Kit. **Later.**
- **Opening hours:** OSM `opening_hours` plus the `opening_hours.js` evaluator. Google hours are Pro/Enterprise SKUs and can't be stored. **Done** (decision 102).
  - Checked on 24 Dec 2026 with every named place in the middle of four cities (Overpass): sights, and what else has `opening_hours`. Read without guessing, and used by the app: Xi'an 337 of 365, Tokyo 3,525 of 3,565, Seoul 776 of 812, Osaka 1,144 of 1,196; together **97 %** of 5,938. The rest is free text ("by appointment", "평일 13:00~23:00"), a likely slip (`10:00-7:00`), or can be read in two ways; it is shown as written.
  - Few **sights** have any: Xi'an 19 of 144, Tokyo 181 of 609, Seoul 65 of 549, Osaka 35 of 298. "Hours unknown" is the usual answer for them.
  - The evaluator knows public holidays of some countries only and fails on `PH` in Korea, so holidays come from `date-holidays` (Korea, China, Japan, Taiwan, Vietnam, Thailand and Hong Kong looked right for 2027; Laos has none).
  - Licences: `opening_hours.js` LGPL-3.0, `date-holidays` ISC and its data CC BY-SA 4.0. Both unchanged and on the server only, where they add about 3 MB.

---

## Summary

| Area | MVP | Later | Skip |
|---|---|---|---|
| Map tiles | MapLibre + OpenFreeMap; PMTiles extracts per stop for offline | self-hosted Protomaps planet in MinIO | Mapbox, Google basemap, MapTiler/Stadia free (non-commercial) |
| Places | own place records; Photon (self-host) + Kakao Local (KR); Google Text Search IDs-only for `place_id`; Takeout CSV import | Overture/FSQ OS bulk import into PostGIS; Places UI Kit cards; Data Portability sync | storing Google details; shared-list scraping; Mapbox Search |
| Routing | Valhalla self-hosted (walk/drive, KR+JP) | Kakao walk/transit (KR); MOTIS + GTFS-JP; Google Routes transit in map-less view | OSRM, OTP, Navitia, NAVITIME/Ekispert contracts |
| Export | Google `dir` URLs (3 / 9 waypoint chunking), Apple unified `directions` URLs, Kakao `/link/by/` (≤5), GPX/KML download | Naver `nmap://` scheme | Google My Maps API (doesn't exist) |
| Transport | manual legs + email ingestion; AeroDataBox status | Duffel "what flies" lookup; DB API for EU trips | Amadeus (dead), Kiwi (closed), Google Flights scraping |
| Agent | MCP server (`add_booking`, `add_place`, `list_trips`); agent uses the Rome2Rio MCP | Ekispert MCP for JP rail | — |
| Ingestion | IMAP poll → JSON-LD → LLM extraction, confirm step | KItinerary sidecar; Cloudflare Email Worker; .ics | TripIt |
| Hiking | — | Overpass discovery + GPX + Open-Meteo elevation; manual Garmin Connect import | Komoot, AllTrails, Outdooractive, Garmin Courses API |
| Misc | Open-Meteo; offline tz lookup | Frankfurter; REST Countries; Wikimedia photos; OSM opening_hours | paid visa APIs |

### Open questions / to verify before building
- Google Maps walk/drive in Korea after the 2026-02 approval: check in the app before the trip.
- NAVER Cloud Maps free quotas and URL-scheme waypoint params (doc pages returned 404 to automated fetch).
- Apple Maps Server API display terms, and the waypoint count limit in the unified URLs.
- Measure real PMTiles extract sizes for Seoul, Busan, Tokyo, Kyoto, Osaka (`pmtiles extract --dry-run`).
- Whether Transitous currently ingests Seoul/Tokyo GTFS feeds.
