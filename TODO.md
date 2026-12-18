# TODO

Working list while the MVP is cleaned up in PR #1 (`dev` → `main`). Andreas drops issues under **Inbox**; they get sorted into the sections below. Done items move to **Done** with the commit or merge that fixed them.

## Inbox

<!-- New issues go here, one line each. -->

## In progress

## Next

## Open questions (Andreas)

- [ ] **New Stop quick picks** open with the panel and cover the top of the calendar until you type or press Escape. Keep, or open only on click/typing?

- [ ] **Routes quota**: raise "ComputeRouteMatrix per-element per day" from 300 to ~1,000? The first load of a long Trip needs ~250–300 elements (see Known issues).
- [ ] **Share link shows Booking Status** per Leg (booked solid, planned dashed on the map). Not on the spec's hidden list; fine?

## Known issues

From the logs, reviews and our own notes. "Idea" lines are a first thought, not a decision.

### Found in logs

- [ ] **Opening a Trip spends the day's Routes quota.** Prefetching every day for offline use asks Google for every Hop of the Trip at once (demo: 49 days, ~250–300 elements). Results are cached 30 days, so it's a first-load cost. Idea: fetch Google times only for days opened or within the next ~7 days; prefetch keeps estimates for the rest.
- [ ] **A 429 isn't remembered**: every view of a day asks Google again for the Hops that failed, and each failure logs a multi-line JSON error. Idea: back off for the rest of the day after a quota error; one log line per failure.

### Route and Day Plans

- [ ] To-dos and Inbox hints linked to a deleted Destination keep pointing at it (Inbox shows "No Destination hint").
- [ ] The delete Stop dialog says "The Stop's 0 Stays" when there are none.

- [ ] Inserting a Stop between two others doesn't push the later Stops back (it fills the gap, if there is one).
- [ ] A flight spanning two midnights marks the day in between as a Travel Day but shows nothing on it.
- [ ] An `entry-date` Conflict (a Visit the Route no longer fits) has no Fix button.
- [ ] Moving a Leg to another pair with `update_leg` leaves the old pair without a Leg until the Route next changes.
- [ ] If adding a Stop fails after the form extended the Trip, the Trip stays extended.
- [ ] No warning when a Visit falls outside opening hours. Google hours may only be fetched live (ADR 0002), so this needs a small design.
- [ ] Opening hours "today" (`IdeaDetail`) uses the device clock, not the Trip's zone.

### Web and offline

- [ ] New Stop preview pin can't be dragged to adjust the spot; Google suggestions show no pin until picked.

- [ ] Day Trips and Stopovers have no form in the web app (API and MCP only).
- [ ] Stops can't be resized by dragging; no marker clustering; no ticket attachments ("Show ticket" is disabled).
- [ ] Desktop: no Sign out while offline (the session check fails); the phone's More tab works.
- [ ] A queued day reorder dropped as stale after signing in again goes without a note.
- [ ] Browsers without Web Locks share one queue key, so two tabs can overwrite each other there.
- [ ] The hot-reload dev server has no service worker, so offline can't be tried there.

### Look

- [ ] Leg Option mode chips wrap to two rows (four, then Car) in the desktop Leg detail.
- [ ] A Leg Option's mode can't be changed on the phone.
- [ ] A Leg Option's mode tag wins over its Segments' modes (tagged flight + ferry Segments shows a plane). Should Segments win once they exist?

- [ ] Long Visit names wrap to three lines on desktop.
- [ ] Inbox and settings highlight an arbitrary item in the Route/Board/Days switch.
- [ ] The logo tile nearly disappears in dark mode.
- [ ] Stop colour bars under the picked start/end days in the range calendar are faint.
- [ ] Some local names keep a suffix (경주시, 重庆市); Bangkok gets its full official Thai name.

### Agents (MCP)

- [ ] No tools to create Stops or Destinations, and no city lookup.
- [ ] Not tried with claude.ai (needs Tailscale Funnel) or Claude Code (`claude mcp add`, then `/mcp` to sign in).

### Tests

- [ ] E2E "a new Trip from the list gets its first Stop" (phone) failed about 1 in 32 runs before the calendar change: the open Home list could cover "Create Trip". Watch whether it still happens.

### Operations

- [ ] Schema changes get their own migration from now on (the tailnet dev database has real data). Don't regenerate `init`.
- [ ] Google city picks: the local name comes from the address and can keep a suffix (平遥县).

- [ ] Every Owner must be on `ALLOWED_EMAILS`, or they are locked out of their own Trips. Document in the README or relax.
- [ ] Not tried with real Google keys in production; dev keys work.
- [ ] `docs/spec/decisions-log.md` still says must/nice/maybe (historical log).
- [ ] Remove merged agent worktrees and branches (ask first).

## Done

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
- New Stop: one Destination field (this Trip's Destinations first, then cities, then Google) with a preview pin.
- One tap on a mode adds a Leg Option (Leg detail).
- Mode of transport on Leg Options (flight, train, bus, ferry, car), shown on the Route, Share link and maps.
- Google keys guide; e2e never uses Google keys.
- Dev server on Tailscale with hot reload (`travelog-dev`, `travelog-dev-web` user services).
