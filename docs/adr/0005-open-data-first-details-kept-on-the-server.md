# Open data first, Google for the gaps, and details kept on our server

The app asks only our own server for places. The server picks the source: OpenStreetMap first (Photon for search, Nominatim to look a place up), Google Places when OpenStreetMap has no good match or the user taps "Search Google instead". What it fetches it keeps, so opening the app, online or offline, never fetches the same place details again. This amends [ADR 0002](0002-google-maps-platform-for-map-and-places.md): its storage limits and "Google only" place search no longer hold. The map and travel times follow the same rule since 23 December: OpenStreetMap unless Google is set up, and Google only for what open data lacks. Without any Google key the app is complete except for transit times, which stay estimates.

Travelog is a private app for one person. Google's daily quotas (300 suggestions, 50 details) were used up by normal planning, and live-only details made the app slow and empty offline.

## How it works

- **One interface, several sources.** `PlaceProvider` (`apps/server/src/integrations/types.ts`) is all the rest of the app knows. `place-stack.ts` holds the heuristics: a match is good when every typed word is in it and it lies within 60 km of the Destination. After a quota error Google is left alone for an hour. Another source (Overture, Amap) is one more adapter.
- **Refs name their source** (`osm:N123`, `google:ChIJ…`) and each source answers for its own refs.
- **Details are kept in `place_cache`** and served from there. After 90 days they are renewed in the background; if that fails, the old copy stays. The phone keeps its copy too.
- **Opening hours come from that copy** (decision 104): Ideas and Day Plans carry them, and showing a Trip asks no source. Places that aren't in it yet, or are older than 90 days, are looked up in the background: the Visits of a day when it is opened, and every hour those of Trips that aren't over, planned Visits first. One at a time, 20 an hour at most, not again for a week when a place is gone, and an hour's pause after a refusal.
- **Photon throttles bursts** with a 503 and gives no numbers; it bans whoever goes on. So `photon.ts` starts searches at least 250 ms apart while someone types, and an agent's one a second. A refusal quiets all of them for a second, then twice as long each time, up to 5 minutes; a 403 at once for all 5. A search is tried again within its patience: 1.5 seconds for someone typing, 30 for an agent. When Google can be asked, it is, instead of trying again. The same search is answered from memory for an hour, as Photon's `Cache-Control` allows. `PHOTON_URL` points to a server of our own, which is asked without gaps.
- **Travel times are kept for a year.**
- **Travel times** (`RoutesProvider`): each mode goes to the first source that supports it. Valhalla on OpenStreetMap answers walking and driving, Google answers transit. Without a transit source nothing is cached for those Hops, so the times come as soon as there is one.
- **The map** (`MapView`): Google when there is a browser key, else OpenFreeMap's tiles drawn by MapLibre in our own greys, else the schematic map. A renderer that fails (key refused, no WebGL) hands over to the next.
- **Public transport lines** (`TransitLinesProvider`, for the map layer): subway, light rail, monorail and tram routes from OpenStreetMap through the Overpass API, 18 km around a Destination. Our server merges the directions and variants of a line into one path, simplifies it to 8 m and keeps it in `transit_cache` by the position rounded to about a kilometre; a city without lines is kept too. Renewed after 90 days like places. The first answer can take a minute, so the app is told to ask again (202). Colours are typed by anybody: only hex codes and CSS names pass.
- **Suggested Ideas** (`GuideProvider`, decision 103): the listings of a city's page in Wikivoyage and of all its district pages, read as wikitext in one to three requests and kept in `guide_cache` for 90 days, then renewed behind the old copy; that a city has no page is asked again after a day. A suggestion is a place like any other: its ref is `wikivoyage:<page>#<kind>/<name>`, and once added its details are in `place_cache`. The text is anybody's: markup is taken off on the server, it is only ever shown as text, only http(s) links pass, and reading a page takes time in proportion to its length, whatever is in it. A first answer that takes longer than a few seconds is a 202, like the transit lines.
- **A source that refuses** (quota used up, key revoked) is left alone for an hour.
- **Setting:** `OPEN_DATA=0` turns the open sources off (tests).

## What this departs from

Google's terms allow storing only the place ID for good, coordinates for 30 days, and place data only on a Google map. Keeping names, addresses, hours, ratings, coordinates and travel times longer **does not comply with those terms**. We accept that knowingly for a private, single-user instance, and lean on open data to keep the amount small. Before the app is offered to anyone else, this must be revisited: turn Google off, or go back to ADR 0002's limits.

OpenStreetMap data may be stored (ODbL) with credit, which the place shows. The public Photon and Nominatim servers ask for fair use: Photon is asked while someone types or for an agent's search (see below), Nominatim at most once a second and only by id. The public Valhalla server (FOSSGIS) gets at most about a request a second, one per day and mode. The public Overpass server gets one request at a time, one per city, and after a failure is left alone for a minute, then twice as long each time, up to an hour; the request names no person, project or address. OpenFreeMap has no limits; its credit is on the map. Wikivoyage may be stored and shown with credit (CC BY-SA 4.0), which stands above the suggestions and with every place that came from it. It gets one request at a time, waits as long as it is told to when that was too many, and after a failure is left alone for 20 seconds, then twice as long each time, up to 15 minutes; the request names a city and a position rounded to a kilometre, no person or project. Hosting our own is the way out if any of this gets tight.

Transitous has open timetables for Asia but serves only open-source projects, so it is not an option while this repo is private.

## Considered options

- **Google only, with a longer cache:** simplest, but keeps the quota problem for searching.
- **OpenStreetMap only:** of 321 places from the user's real trips, Photon found 74 % in its top five. Not enough alone.
- **Overture, self-hosted:** 64 % of 312 real places found by name; it misses many temples, parks and stations. A later third source, limited to countries of interest.
- **OpenTripMap:** sights only, derived from OpenStreetMap and Wikidata, little maintained.
- **Wikivoyage:** good sight, food and hotel listings per city, but not a search. The source of suggested Ideas since 24 December.
