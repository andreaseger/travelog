# Wanderlog teardown

Research for travelog's product spec. Researched 2026-12-17.

**How this was gathered**
- **Trip data:** the user's 52-day South Korea + Japan trip, read through the same JSON endpoint the web app loads (`/api/tripPlans/<key>`). The trip loads without a login when you have its link. Only structure, routes and dates are kept here. No names, confirmation numbers or keys.
- **Public sources:** wanderlog.com, the FAQ at `/blog/faq` (written around 2021, partly out of date), App Store listings, Trustpilot, and a forum report. help.wanderlog.com returned 403.
- **Browser check (2026-12-17, follow-up).** The web planner was opened in the T3 in-app browser (Chromium, desktop user agent) at 1440×900 and at 390×844 (CSS resize only, not a real phone). The session was **not logged in to Wanderlog**, so this is the planner as an anonymous visitor with the edit link sees it (see §5 "Other"). Everything was read-only: scrolling, a map-only "Zoom into…" click, "Exit map", and leaving the page. The trip's `editedAt` is unchanged (2025-10-15). The visits did bump `updatedAt`, apparently through the view counter. Details are in §7, "UI observations".

---

## 1. What Wanderlog is

- A trip planner with an itinerary document on the left and a map on the right. Tagline: *"Your itinerary and your map in one view."*
- Available on web, iOS and Android, with live collaborative editing.
- Revenue: a Pro subscription (annual only in most regions, roughly $40–60/yr) plus booking affiliate fees. The FAQ says there are no ads.
- Many users complain about upsells ("not really free").
- Places data comes from Google Places, with TripAdvisor ratings layered on top.

## 2. Information architecture

A trip is **one flat ordered list of "sections"**. A section's `mode` is `placeList` or `dayPlan`. The user's trip has 66 sections in a single long scroll:

| Section kind | `type` / `mode` | Notes |
|---|---|---|
| Notes | `textOnly` / placeList | One rich-text blob for the trip overview |
| General attachments | `attachments` | Uploaded files (e.g. PDFs) |
| Flights | `flights` | Reservation blocks |
| Hotels and lodging | `hotels` | Place blocks plus hotel fields |
| Transit | `transit` | bus / train / ferry / car / cruise / rentalCar blocks (types found in the client bundle) |
| User lists ("Places to visit", any heading) | `normal` / placeList | Any mix of places, notes and checklists. Each has a pin colour and icon |
| Day N | `normal` / dayPlan, `date` | One per calendar date, created automatically from the trip's start and end dates. Optional free-text heading |
| Budget | `itinerary.budget` | Separate tab. Expenses can link to blocks |
| Journal | `itinerary.journal` | Post-trip "trip story" (unused in this trip) |

**Navigation** (observed on desktop)
- Three columns at 1440px wide: a left nav of about 190px, the document in the middle (about 740px), and a fixed map on the right (about 510px).
- Left nav: "AI Assistant" at the top, then **Overview** (Explore, Notes, General attachments, Flights, Hotels and lodging, Transit, each user list), then **Itinerary** with one entry per day ("Wed 3/26 · Travel day: Overnight Flight to Seoul"), then Budget. It scrolls on its own; the 52 days make it about 4,000px tall.
- The main pane is one long scroll through every section (about 80–94k px for this trip).
- The map shows every pin from every list and day at once, coloured by list and numbered within each day. Its "Map layers" panel toggles each list and each day, with an "Always show route lines" switch. "Zoom into…" refits the map. Scrolling the itinerary to a day did **not** refocus the map (tested only with scripted scrolling).

**Days**
- In the **data**, a day is just an ordered list of blocks with **no** city, base or lodging, and no time-of-day structure.
- In the **UI**, the planner adds reservations to each day by date as grey, read-only blocks:
  - The day starts with tonight's hotel (for example "MOM HOUSE"), with a travel-time leg to the first stop.
  - Transfer days show "Check out" for the old hotel and "Check in" for the new one.
  - Flights show "Vienna VIE — Seoul ICN · Departs 7:25 PM" on departure day and "Arrives 2:15 PM" on arrival day.
  - Bus reservations show with their times ("Kanazawa Station — Shirakawa-go · 8:40 AM – 10:05 AM").
  - So "where am I sleeping tonight" **is** answered on every day that has a hotel reservation. It is matched only by date, and there is still no city concept.
- Start and end times can be added to a place, but are optional *(UI not checked)*. None of the 133 day places in this trip have one.

**Travel between stops** (observed)
- Each place has a `travelMode` (a trip-wide default, overridable per leg).
- Between consecutive blocks there is a thin divider: mode icon, "23 min · 1.2 mi", a ▾ menu (Walking / Transit / Driving / "Change default for all places") and a "Directions" link.
- "Directions" is a plain link to `google.com/maps/dir/?api=1&…&travelmode=walking`.
- The day header shows a total ("2 hrs 3 mins, 6.4 mi"). Distances were shown in **miles** for this anonymous EU visitor.
- Travel days show implausible totals, such as "17 hrs 47 mins, 514 mi" on the Busan→Osaka flight day. The hotel-to-hotel leg seems to be routed overland.
- Results are cached per place pair and mode (`distancesBetweenPlaces`, with polylines).
- The FAQ says there are no transit directions in Japan. The UI showed "No transit route" on only a handful of legs (4 on an Osaka day, 2 on the Nagano→Tokyo day, 2 in Seoul). Most Japan legs use walking or driving, so the FAQ claim was not really tested.

**Route optimisation**
- Every day header has an "Optimize route" link. The day's controls label it **PRO** ("Auto-fill day · Optimize route PRO"). It was not clicked.
- The FAQ says it reorders up to about 15 stops. The App Store calls it free, but the web UI still marks it Pro.

**Collaboration**
- Share as "Can edit" or "Can view", by link or email.
- Visibility: Public / Friends / Private.
- Every trip has an `editKey`, a `viewKey` and a `suggestKey`.
- The trip is "private", yet the edit link **loads the full trip with no login**, both in the API and in the planner.
- Saving needs an account: an anonymous visitor gets the full editor behind a "Sign up to edit this trip" modal, and the top bar says "Sign up to save". "Continue in view-only" redirects to the read-only `/view/<viewKey>/…` page.
- Not tested: whether any logged-in account that has the edit link can edit.
- Extras: emoji reactions, "upvotedBy" on places, and "addedBy" on every block.

**Reservations import**
- Each trip has its own forwarding email address. You can also connect Gmail, which auto-parses flights and hotels.
- In this trip **all 6 flights and all 12 hotels came in by email**: every one has an `emailId` and the source email attached.
- One user reports the per-trip address is hard to find, and that one email can't go to two trips.

**Exports**
- Export to Google Maps: a floating "Export **PRO**" button sits at the top-left of the map (labelled "Export to Google Maps" at phone width). It creates a Google saved list (the trip has a `googlePlaceListId`).
- "Print this trip" in the trip menu, or print to PDF from the browser.
- Embeddable maps.

**Offline** — "Trips stored offline" in the native apps. The home page lists offline as Pro; the FAQ doesn't say. The mobile **web** app showed no offline affordance (no install prompt, no offline toggle). Offline behaviour itself was not tested.

**Pro features** (home-page list; tiers move over time)
- Offline access
- Route optimisation
- Export to Google Maps
- Gmail linking
- Unlimited attachments
- Live flight status (`flightUpdates`, `liveFlightUpdates`)
- AI assistant
- Hotel price-drop alerts and flight deals

**Discovery** — user-written public guides, "Explore" carousels, recommendations per section (`sectionRecommendations`), and nearby places. In the planner the first section under the trip header is an "Explore" carousel (21 slides): community guides, plus a Wanderlog hotel-search promo. The DOM holds about 4,900 recommendation-card image elements.

## 3. Data model as seen from the payload

**Trip plan**
- `title`, `startDate`, `endDate`, `days`
- `geo` — **a single country/region per trip**
- `privacy`, `editKey` / `viewKey` / `suggestKey`
- `contributors` and `editors`
- `itinerary.options.defaultTravelMode`, `overallVersion` (used for sync)

**Every block** has `id`, `type`, `addedBy`, `attachments[]` and rich text `text.ops`. Notes are stored as Quill deltas.

| Block | Fields |
|---|---|
| `place` | `place` (a **full embedded Google Place object**: name, place_id, geometry, address components, phone, website, photos, sometimes reviews), `imageKeys`, `imageSize`, `travelMode`, `upvotedBy`, optional start and end time |
| `place` in Hotels | adds `hotel{checkIn, checkOut, travelerNames, confirmationNumber}`, `guests{adultCount, roomCount, childrenAges}`, `cancellationDeadline`, `cancellationPolicy`, `emailId` |
| `flight` | `flightInfo{airline{iata,name}, number}`, `depart` / `arrive{airport{iata, name, cityName, googlePlace}, date, time}`, `travelerNames`, `confirmationNumber`, `emailId` |
| `bus` (and other transit) | `carrier`, `depart` / `arrive{place, date, time}`, `travelerNames`, `confirmationNumber` |
| `note` | rich text only |
| `checklist` | `title`, `items[{id, checked, text}]` |
| `attachment` | `title`, `attachments[{key, contentType, fileName}]` |
| expense | `category` (flights / lodging / publicTransit / food / activities / other), `amount{amount, currencyCode}`, `description`, `date`, `associatedDate`, `blockId` (link to a reservation), `paidByUserId`, `splitWith` |

**Separate place metadata** (`resources.placeMetadata`), worth copying:
- `minMinutesSpent` / `maxMinutesSpent` (suggested visit length)
- `openingPeriods`, `needsBooking`, `priceLevel`
- ratings from Google and TripAdvisor
- `generatedDescription`, `categories`, `utcOffset`

## 4. The user's trip, structurally

"Trip to South Korea and Japan": 2025-03-26 → 2025-05-16. That is 52 days, 51 nights, 12 lodging bases in 2 countries, with 330 places saved overall.

| # | Base | Nights | Dates | How you got there |
|---|---|---|---|---|
| 1 | Seoul | 11 | 03-27 → 04-07 | ✈ VIE→ICN (overnight, 03-26) |
| 2 | Busan | 5 | 04-07 → 04-12 | KTX train — *note only* (day trip to Gyeongju) |
| 3 | Osaka | 5 | 04-12 → 04-17 | ✈ PUS→KIX, then Nankai train *(note)* (day trip to Nara & Uji) |
| 4 | Onomichi | 3 | 04-17 → 04-20 | train via Himeji *(note)* |
| 5 | Kyoto | 2 | 04-20 → 04-22 | train, with a Hiroshima day trip on the transfer day *(note)* |
| 6 | Kanazawa | 2 | 04-22 → 04-24 | train *(no record at all)* |
| 7 | Takayama | 1 | 04-24 → 04-25 | 🚌 ×2 via Shirakawa-go (structured) |
| 8 | Nagano | 1 | 04-25 → 04-26 | 🚌 to Matsumoto (structured), then train *(note)* |
| 9 | Tokyo | 11 | 04-26 → 05-07 | Shinkansen *(note)*, with a Togakushi side trip on the way |
| 10 | Ishigaki | 4 | 05-07 → 05-11 | ✈ HND→ISG |
| 11 | Fukuoka | 3 | 05-11 → 05-14 | ✈ ISG→FUK |
| 12 | Seoul | 2 | 05-14 → 05-16 | ✈ FUK→ICN, then ✈ ICN→VIE on 05-16 |

**How the user worked around the model**
- **Cities are not a concept.** The city appears only in the free-text day heading ("Tokyo" eleven times, "via Matsumoto to Nagano") and in the hotel address. Nine days have no heading.
- **Most ground legs are free-text notes on the day.** All 6 flights and all 12 hotels are structured, because email import did the work. Of roughly 10 ground legs, only 3 bus rides are structured, entered by hand. No train leg is structured, although train is a supported type. The extra friction made it not worth it.
- **Wishlists split by country by hand**: "SK – Sightseeing", "JP – Sightseeing", "SK – Restaurants", "JP – Restaurants", and so on. There are 8 such lists. You can't group or filter a list by city or region.
- **The trip's `geo` is stuck on "South Korea"**, and so is the URL slug, even though half the trip is in Japan. Recommendations and Explore are keyed to that one geo.
- **The Tokyo block is mostly empty** (7 of 11 days have no places). Planning detail drops off sharply over a long trip, and empty days still take up full sections.
- **Travel-day logistics** (terminal, buffer times, eSIM, IC card, cash, bag storage) are written as notes on the transfer day. That's the right place, but the notes are unstructured and unchecked.
- **Budget**: 38 expenses in EUR, 12 of them lodging and 5 flights, linked to their blocks. One review says linked bookings are counted twice.

## 5. Pain points

**Performance with a long trip** (measured with curl, single run, from the EU)
- The trip JSON is **2.98 MB raw / 0.89 MB gzipped**. Time to first byte is about 1.9 s and the full download about 2.8 s. **The whole trip loads at once**; there is no paging by day.
- Payload makeup:
  - section recommendations: about 1.0 MB (a third of it, marketing and upsell)
  - itinerary: about 1.0 MB, of which about 0.49 MB is **Google Place objects duplicated inside each block**
  - place metadata: about 0.68 MB
  - travel-time cache with polylines: about 0.30 MB
- The view page HTML is 1.0 MB gzipped (state is inlined, 4.4 s to download). The JS is **5.4 MB raw / 1.6 MB gzipped** across 49 scripts. On a phone over roaming data that is heavy.
- Public reviews (third-party summary of App Store and Reddit feedback, and Trustpilot) report the app slowing down significantly on long or complex itineraries, and sync bugs on mobile. App Store release notes mention fixes for "trip loading on slow connections".

**Performance in the browser** (in-app Chromium, desktop machine; rough single runs)
- **Load:** TTFB 0.2–1.1 s. First contentful paint 3.6–4.8 s. The itinerary container appears at about 4.2 s.
- **Main thread:** it then stays saturated for roughly **20–25 s** while days fill in.
  - During that time `setTimeout(0)` took 400–1,100 ms, and 15-second scripts timed out.
  - Right after load only the first ~10 days had content. The rest were empty or "Loading..." placeholders that filled in progressively.
- **DOM size:** it ends at **130k–216k elements**. One day with 7–12 places is 4,000–6,000 elements.
  - That is heavy enough that the preview tool's accessibility snapshot timed out (>10 s) until most sections were hidden client-side.
  - The read-only `/view/` page of the same trip is about 20k elements and snapshots fine.
- **Scrolling:** once settled, a scripted scroll through the 52 days ran at about 36–40 fps (frame time p50 ≈ 28 ms, p95 ≈ 35 ms), with a handful of 67–141 ms hitches. The idle baseline in this browser was 40–60 fps, so scrolling is acceptable **after** the long start-up. It is not janky, but it is not 60 fps either.
- **Leaving the page:** the planner fires a "Leave site?" (`beforeunload`) prompt even though nothing was edited.

**"Where am I, which day, where am I sleeping?"**
- There's no "today" view, no jump-to-today, no current-base indicator and no city timeline. On a phone you open the hamburger day list or scroll 52 days. The trip is in the past, so a during-trip "today" affordance could not be tested.
- Tonight's hotel **is** shown at the top of each day, and check-in/out and flights appear on the right day (derived by date, see §2 Days). Lodging is still a separate section in the data, and days without a hotel reservation show nothing.
- Day titles are optional free text. The day list reads as dates plus whatever subtitle was typed, and 9 days have none.

**Multi-city / multi-week modelling**
- Only one geo per trip. You can't group lists by city, and there's no "base" or "stay" entity spanning several days.
- Ground transport between cities is a second-class citizen compared with flights (which are auto-imported).
- Travel times use Google directions, with no transit coverage for Japan (per the FAQ).

**Mobile web** (observed at 390×844, desktop UA)
- **Layout:** one column with a white top bar (Save, Undo, Redo, Copy, Move, a black "Get app" pill, ⋯).
  - The left nav becomes a hamburger drawer.
  - The map is off-canvas, behind a floating "Map view" pill at the bottom. It opens full-screen with an "Exit map" button.
- **Day content:** it is the desktop day stacked: hotel line, notes, numbered places with photo thumbnails, and travel dividers.
- **Small touch targets:**
  - travel-time dividers are 26px tall
  - "Directions" and the per-place "Map" / "Details" links are 18px text links
  - the mode menu sits on a 26×24px caret
- **Navigating to the next place:** tap the tiny "Directions" link under the current place. It opens Google Maps directions for that one leg, with no "next stop" shortcut.
- **Bug seen (low confidence):** after a "Zoom into…" click on desktop and a resize to phone width, the map stayed full-screen. "Exit map" did not close it, and the page scrolled 32px horizontally. A fresh load at phone width had no horizontal overflow.
- **Startup cost:** the same long start-up as desktop (see above). The mobile web download (≈1.6 MB of gzipped JS plus about 1 MB of trip data) works against quick checks during the trip.
- **Read-only view:** the `/view/` page is lighter. It shows travel time between places, "View on map" and "Save" per place, and "Show only these on map" per day. It shows **no** hotel, flight or Directions blocks.
- **Offline:** advertised for the native apps, and possibly Pro-only. Nothing suggests the web app works offline.

**Other**
- Edit links load the whole private trip for anyone who has them, in the API and in the planner UI. Saving changes needs an account (see §2 Collaboration).
- Upsell noise: Pro walls, hotel deals, recommendation carousels in the payload.
- Printing or exporting is clumsy (print-to-PDF). Google Maps export is Pro and one-way.

## 6. Copy vs avoid for travelog

**Copy**
- Itinerary and map side by side, with section-coloured pins and per-day map filtering.
- A mixed block list (place / note / checklist / reservation) inside days and wishlists. Moving a place between a wishlist and a day is the core gesture.
- **Email forwarding of confirmations into structured flights and lodging.** The user really used it (18 of 18). Keep the source email attached to the block.
- Per-leg travel mode with distance and duration between consecutive stops, plus a one-tap handoff to Google or Apple Maps directions.
- Lodging fields: check-in/out, guests, cancellation deadline and policy, confirmation number, traveller names.
- Expenses linked to a reservation and a date, with multiple currencies.
- Place metadata such as suggested visit length, opening hours and "needs booking". This is useful for realistic day plans.
- Rich-text notes and checklists anywhere.

**Avoid or do better**
- **Make "Stay" (city or base, with nights) a first-class entity.** Days hang under stays, and lodging plus the arrival and departure legs attach to the stay boundaries. Lists can be scoped to a stay or city. No single trip-wide geo.
- **Make transfers first-class for every mode** (train, bus, ferry, car), placed on the day they happen, with a quick-add as cheap as writing a note.
- **Add a "Today" / "Now" view as the mobile home**: current base, tonight's lodging, the next transfer, today's stops, offline.
- Show a trip timeline or strip map (city → city with nights) for orientation on long trips.
- Load per stay or per day with **normalized places** (one place record, referenced by id). Leave recommendations and upsell data out of the critical path. Aim for a small JS bundle for the phone.
- Make the web app offline-first (PWA): the current trip must keep working on a plane or without roaming.
- Collapse or compress empty days on long trips instead of rendering 52 equal sections.
- Use proper auth for edit links, which today expose the whole trip without a login. At least make them revocable and separate from view links.
- Keep the DOM per day small and render only the days near the viewport. Wanderlog's 4–6k elements per day and its 20 s start-up on a 52-day trip are the cautionary example.
- Make "Directions to next stop" a big primary action on mobile, not an 18px text link.

**Copy (added after the browser check)**
- Derive tonight's lodging, check-in/out and flights onto each day automatically, as Wanderlog's grey blocks do. Back them with a real Stay entity rather than date matching.

## 7. UI observations

Screenshots (personal names blurred; no confirmation numbers are visible):

| | |
|---|---|
| ![Desktop overview](img/wanderlog-desktop-overview.png) | **Desktop overview, 1440px.** Left nav (AI Assistant, Overview sections, Itinerary days), trip header, the "Explore" upsell carousel first, then the Reservations and Budgeting cards. The map on the right shows all ~330 pins at once, with "Export PRO" (Google Maps export) top-left and layers/search/hotels buttons top-right. |
| ![Day section](img/wanderlog-day-section.png) | **One day.** Header with free-text subtitle, "Optimize route" and the day total (2 h 3 min, 6.4 mi). Tonight's hotel is added automatically as the first grey block, then a note, then numbered places with opening hours. Between them are "12 min · 0.65 mi ▾ Directions" dividers. Scrolling here left the map at whole-trip zoom. |
| ![Phone map](img/wanderlog-phone-map.png) | **Phone width, map mode.** Full-screen map with "Export PRO", "Exit map", "Zoom into…". Pins overlap heavily at trip zoom. |
| ![Phone view-only day](img/wanderlog-phone-view-day.png) | **Phone width, read-only `/view/` page.** Article-style day with "Show only these on map", "Save" per place (to the viewer's own account), walking times and a "Map view" pill. No hotel or flight blocks. |

A phone-width screenshot of the **planner's** day view could not be captured: the snapshot tool timed out on the 180k-element page. Its layout is described in §5 "Mobile web".

What the browser check changed compared with the data-only teardown:
- **Days are richer in the UI than in the data.** Hotel, check-in/out, flights and buses are shown on the right day, so the earlier "the day doesn't know its flight or hotel" claim was wrong for the UI. It still holds for the data model.
- **Route optimisation and Google Maps export are both labelled PRO** in the current web UI.
- **Performance problems are about start-up and DOM size, not scrolling.** Expect about 4 s to first paint, about 20 s of busy main thread, and 130–216k DOM elements. Once settled, scrolling is acceptable.
- **There is no "today" or "next stop" affordance on mobile web.** Getting to the next place takes a hamburger, a day list, a scroll and an 18px "Directions" link.

## Sources
- User trip JSON, `wanderlog.com/api/tripPlans/<key>` (read-only GET)
- https://wanderlog.com/ — feature claims and Pro list
- https://wanderlog.com/blog/faq — export, print, offline, route optimisation (≤15), no Japan transit, forwarding, sharing
- https://wanderlog.com/travel-maps — Google Maps export is a Pro feature
- https://apps.apple.com/app/id1476732439 — feature list, pricing per region, release notes
- https://www.trustpilot.com/review/wanderlog.com — mobile sync bugs, upsell complaints
- https://www.onclarity.com/leaderboard/insight/wanderlog — slowdown on long itineraries (aggregated)
- https://community.ricksteves.com/travel-forum/general-europe/trial-of-wanderlog-and-tripit-inspired-by-trip-research-post — per-trip forwarding address
