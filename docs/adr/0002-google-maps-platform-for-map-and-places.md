# Google Maps Platform for the in-app map and place search

> Amended by [ADR 0005](0005-open-data-first-details-kept-on-the-server.md) (2026-12-22): place search asks open data first, and details are kept on the server. The storage limits below no longer hold.

We use Google Maps Platform both for the map inside the app (Maps JavaScript API) and for finding places (Places API (New): Autocomplete, Text Search, Place Details). Google's free monthly allowance per product (10k map loads and 10k Essentials calls; searches that return only place IDs are free and unlimited) easily covers one person's use. Its place data is the best available for Japan and good for Korea. It also matches the Google Maps app used for navigating on the trip, so a place in Travelog and in Google Maps is the same place.

## Constraints this brings (Google's terms, as of 2026-12-16)

- **Google place data may only be shown on a Google map.** That is why the map is Google too; mixing in another map library would break the terms.
- **Only the Google place ID may be stored permanently.** Coordinates may be kept for at most 30 days, so the app refreshes them. Google's names, addresses, opening hours and ratings are fetched live and not stored. Anything the user types (their own name for the place, notes, category, priority, duration) belongs to us and is stored normally.
- **An Idea's name is the user's, even when Google suggested it** (amended 2026-12-18). Adding an Idea from a place fills in Google's name and local name as a starting point; the user can change both, and they are stored as the Idea's own names. Without that, the phone would have no names to show offline. Address, opening hours and ratings stay live-only. The same holds for a Destination picked from Google's city suggestions (used when the bundled GeoNames list misses a place, such as Pingyao): its name and local name are the user's, and it keeps its place ref so its coordinates join the 30-day refresh.
- **How we stay within the 30 days:** the server refreshes stored coordinates every two weeks or so. The phone's offline copy, including the Google names and opening hours it shows, is refreshed on every sync, and the phone isn't expected to be offline for more than a few days. That keeps cached Google data well under 30 days old, so the offline copy needs no special handling.

## Considered options

- **MapLibre + OpenFreeMap with OSM/Photon and Kakao search:** no Google account and no restrictions on storing or offline use, but noticeably weaker search for restaurants and shops. This was the first choice; we reversed it in favour of search quality.
- **MapLibre map + Google Places UI Kit for search only:** allowed by the terms, but coordinates would still need to be matched to OSM before they could be stored. More work for little gain.
- **Mapbox:** only 500 free search sessions a month, search results can't be stored (permanent storage costs $5 per 1,000 with no free tier), and weak Korea coverage.

## Consequences

- **Two interfaces of our own, separate from each other:** a *map renderer* (Google Maps JS today; MapLibre or a China-specific map later) and a *place provider* (Google Places today; OSM, Amap/Gaode and others later). Swapping one doesn't touch the other or the domain model.
- **Place references belong to a provider:** an Idea stores `{provider, providerPlaceId}` (for example `google:ChIJ…`, later `amap:B0FF…`) and never assumes Google. Coordinates are always stored in WGS-84 (GPS). Any provider that uses an offset coordinate system (GCJ-02 in China) converts at the edge of its own adapter.
- A Google Cloud billing account with a card is required. Set budget alerts at a few euros.
- **China** (likely the next big trip) is the known weak spot: Google services are blocked there, Google's China map is offset from GPS (GCJ-02), and its place data for China is thin. Switching the whole app to an open-source map would **not** fix that. OSM tiles do line up with GPS in China, but OSM's place data for China is thin too; the good place data is in Amap/Gaode and Baidu. So China becomes a country pack: a place provider for China, possibly a map renderer for China, and navigation hand-off to Amap. All of it plugs into the two interfaces above.
  - *Links, 25 December 2026:* links to Google Maps are shifted to GCJ-02 for places in mainland China (`packages/domain/src/rules/china.ts`, the same in the Android app), checked against Google's own positions in Shanghai, Xi'an, Shenzhen and Zhuhai. An outline of the border from OpenStreetMap leaves out Hong Kong, Macau, Taiwan and the neighbours. A shifted pin beats a search by name: names in open data are often English or ambiguous ("Bell Tower"), and a search can open another place without anyone noticing. The cost: over Google's satellite pictures, which are not shifted, the pin is off, and right at the Hong Kong and Macau borders it can appear on the other side, because Google draws the mainland's places shifted there too. Apple Maps and Amap take GPS coordinates. Coordinates that come in *from* Google are not converted yet (`TODO.md`).
