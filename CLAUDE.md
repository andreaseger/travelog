# Travelog: working in this repo

Self-hosted planner for long multi-city trips. Read first: `GLOSSARY.md` (domain words, use them exactly), `docs/spec/product-spec.md`, `docs/adr/`, `docs/design/design-language.md`.

**Work as if the repository were public** (AGPL-3.0; it is still private, but will be opened as it is). No real trips, bookings, names, email addresses, host names or secrets in code, docs, tests, commit messages, pull requests or screenshots: take the demo Trip and made-up data. Real data stays in `.data` (gitignored).

## Tools

mise pins Bun and Node (`mise.toml`); run `mise install` once. Use `mise exec -- <cmd>` if a tool is not on PATH. Use `podman`, never `docker`.

| Task                                                                         | Command                                                                                                                                                                                  |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install                                                                      | `bun install`                                                                                                                                                                            |
| Dev (server :3000 + web :5173 with /api proxy)                               | `bun run dev`                                                                                                                                                                            |
| Dev behind an https proxy (Tailscale serve) with hot reload                  | `API_URL=http://localhost:<server port> DEV_PUBLIC_URL=https://<host>:<port> WEB_PORT=<port> vp dev` in `apps/web` (the server needs the same `BASE_URL`)                                |
| Format, lint, type check                                                     | `bun run check` (`bun run fix` to autofix)                                                                                                                                               |
| Lint the Helm chart and check it against the Kubernetes schemas              | `bun run check:chart`                                                                                                                                                                    |
| Server and domain tests                                                      | `bun run test:server` (single file: `bun test apps/server/test/x.test.ts`)                                                                                                               |
| Web unit tests                                                               | `bun run test:web`                                                                                                                                                                       |
| Screens of the web app on the real server, without a browser                 | `bun run test:ui` (single file: `bun test ./ui/x.test.tsx` in `apps/web`)                                                                                                                |
| End-to-end (builds web, real server on a fresh DB, Chromium desktop + phone) | `bun run e2e` (`E2E_PORT=31xx` when another checkout's e2e server holds 3100)                                                                                                            |
| Screenshots for a visual check                                               | `bun apps/web/scripts/shot.ts /path [/path…]` → `.data/shots/*.png` (`BASE_URL=http://localhost:3100` for the e2e server, `DARK=1`, `FULL=1`)                                            |
| Signed-in screenshots of the demo Trip                                       | `BASE_URL=http://localhost:3100 E2E_LOGIN=1 bun apps/web/scripts/shot.ts /trips/:trip/route` (server with `E2E=1`; `:trip` becomes the seeded Trip's id; `WIDTH=800` adds a tablet shot) |
| Real-size Trips exported from TREK (personal, `.data/trek`, gitignored)      | `bun apps/server/scripts/seed-trek.ts --user <email> [--db path]`; running it again replaces them                                                                                        |
| Container                                                                    | `podman build -t travelog -f Containerfile .`                                                                                                                                            |
| Android app: check (format, lint, unit tests), build, install on a phone     | `mise run check`, `mise run build`, `mise run install` in `apps/android`                                                                                                                 |
| New migration after a schema change                                          | `cd packages/domain && bunx drizzle-kit generate --name <what>`                                                                                                                          |

## Every feature, three ways in

A feature is done when it works in **the web app, the Android app and the MCP tools** (`apps/server/src/mcp/tools.ts`), without being asked for each: same words, same rules, in the same pull request. The rule itself lives on the server or in `packages/domain`, so all three only show it. Leave one out only when it makes no sense there (signing in, passkeys; for an agent also how something looks or is operated, such as map styles and gestures: MCP is for the data), and say so in the pull request.

## Layout

```
packages/domain   Drizzle schema (src/schema), relations, openDb(), pure domain rules shared by server and web
apps/server       Hono app. createApp({ db, config }) in src/app.ts; main.ts wires Bun.serve
apps/android      Native Android app (Kotlin, Compose) for the phone; own tools and CI, see its README
apps/web          React SPA: TanStack Router (file routes in src/routes), TanStack Query, design tokens in src/design
```

- The web app calls the API through the typed Hono client (`src/lib/api.ts`, `hc<AppType>`). Keep route definitions chained so `AppType` stays inferable.
- Ideas are shared by all Trips (ADR 0010). `spot` has what they share, `tripIdea` (table `idea`) what a Trip says about one; `schema.idea` is both, for reading only. Write through `apps/server/src/services/idea-rows.ts`. An Idea a Trip only shows because it is near has no row yet: its id is `<spot>~<trip>`, and the first write creates it. `GET /trips/:id/ideas` is the Trip's list (`?scope=everywhere` for all), `/api/ideas` All Ideas, by spot id. "Visited" comes only from Trips that are over (`visitedOn`). What is near a Stop, areas, Day Trips and Stopovers come from `packages/domain/src/rules/nearness.ts`; the web app reads them through `apps/web/src/features/nearness.ts`. Never store them; the one exception is a Stopover set on a Leg (`leg_stopover`, decision 83). Read a Leg's Stopovers and Rides from `legs[].stopovers` / `legs[].rides` (`packages/domain/src/rules/rides.ts`), not from `selectedOptionId`.
- Settings inherit: all Trips → Trip → Stop (stored on the Destination), null = inherited. Resolve them only with `packages/domain/src/rules/settings.ts` (web: `apps/web/src/data/settings.ts`), never by reading the columns or writing a default into code. Show a local name only through `apps/web/src/features/localName.ts`; what is meant for showing to locals always uses it.
- Documents are links to files in the user's Paperless (ADR 0008, set up in `docs/paperless.md`): `services/documents.ts` on the server, `features/documents/` in the web app. Serve a file only through a link row of a Trip (`linkOf`); anything that tells what else is in Paperless goes through `mustChoose` (only `PAPERLESS_USER`). Never log titles or the token, and keep Documents out of Share links, the ICS feed and exports. The adapter is `integrations/paperless.ts`; tests and e2e use `fakePaperless` (`fakes.ts`).
- Coordinates are WGS-84 everywhere. Google's map of mainland China is shifted: write them into a Google Maps link only with `googleSpot()`, and take coordinates from Google only through `fromGoogle()` (`packages/domain/src/rules/china.ts`; links also in Android's `rules/China.kt`).
- A Hop's mode is worked out in one place: its own, else `suggestedHopMode` (`packages/domain/src/rules/hops.ts`) with the travel mode of where it starts (`travelModeFrom` in `rules/settings.ts`, decision 105). Don't write another default.
- A price is typed in `PriceField` and shown with `PriceText` (`apps/web/src/features/PriceField.tsx`), which add "≈ €165" by themselves.
- Pictures come from Unsplash (ADR 0011), web and Android only, not MCP. The apps search through `GET /api/pictures` and send only a photo's id; `services/pictures.ts` stores it and works out what a day or Trip borrows. Show one only through `apps/web/src/features/pictures` (Android: `ui/Pictures.kt`), which bring the credit; tests and e2e find `E2E_PICTURES`.
- Opening hours come with Ideas and Visits as `hours`, worked out on the server (`services/place-hours.ts`, parser in `integrations/opening-hours.ts`, decision 104). Word and check them only with `packages/domain/src/rules/hours.ts` (web: `features/OpeningHours.tsx`), by the Trip's clock; null is unknown, never closed.
- A time is typed in `TimeField` (`apps/web/src/components/TimeField.tsx`: 24-hour in every browser), never in a native time input.
- Dates are `YYYY-MM-DD`, times `HH:MM` local plus an IANA zone, money integer minor units plus currency.
- Places: routes and services use only `PlaceProvider` (`apps/server/src/integrations/types.ts`); `RoutesProvider` works the same for travel times, `TransitLinesProvider` for subway and tram lines (`services/transit-cache.ts`), `GuideProvider` for suggested Ideas from Wikivoyage (`services/suggestions.ts`, `services/guide-cache.ts`), `MapView` for the map; which source answers is decided in `place-stack.ts`, storage in `services/place-cache.ts` (ADR 0005). Tests and e2e never reach real sources (`OPEN_DATA=0`); e2e searches find `E2E_PLACES` and e2e exchange rates are `E2E_RATES`, every city's lines `E2E_TRANSIT_LINES`, suggested Ideas `E2E_GUIDES` (`fakes.ts`).
- Pages share frames: inside a Trip `TripFrame` (top bar with the night bar, or the phone's tabs), outside it `PageShell`, both settings pages `SettingsLayout`. The state of a Stay or Leg Option is a `StatusMark`, never a chip with words. A Stop's colour comes only from `useLook()` / `--stop` (a personal setting, off by default); maps get theirs from `lineStyle.ts`. The map's own ground is `openStyle.ts`: greys, or natural colours, outdoors or city, and public transport when picked on this device (`src/lib/mapLayers.ts`); draw map colours with `mapColour(look)`, not `colour[mode]`. High-speed railways are one file for the world (`src/map/high-speed-rail`), shipped with the web and packed into the Android app; `bun apps/server/scripts/build-high-speed-rail.ts` fetches a newer one and checks that nothing is missing.
- The Android app is released on its own (ADR 0009), so an older one must keep working. `apps/server/test/android-api/*.json` holds what it reads and sends; if `android-api.test.ts` fails, keep the old field or raise the number in `apps/server/src/api-version.ts`. Changing the map style (`openStyle.ts`) needs `bun run test:web -u`, which writes it into the app.
- Ids are text and may be created by the client (`crypto.randomUUID()`).
- Style only with the CSS variables from `apps/web/src/design/tokens.css`; follow `docs/design/design-language.md` (Quiet: more ink means more certain; blue only for now, red only for a problem; hairlines and space instead of boxes, no shadows; 2 px ink only for focus, selection and dragging; at most one black button per screen; icons alone need a tooltip and an accessible name). `/kit` shows every component; use those before writing new ones.

## Signing in

- Dev: open http://localhost:5173/login, enter any email; without `SMTP_URL` the sign-in link is printed in the server console. `DEV_LOGIN=<email>` adds a one-click button for that email to the sign-in page (refused on https or in production). Passkeys work on `localhost`.
- Env (see `apps/server/src/config.ts`): `BASE_URL` (passkey rpID and origin; https means Secure cookies and a required `AUTH_SECRET`), `AUTH_SECRET`, `SMTP_URL`, `MAIL_FROM`, `ALLOWED_EMAILS`, `TRUST_PROXY=1` behind a reverse proxy (client IPs for sign-in rate limits from X-Forwarded-For).
- Tests: `makeApp()` captures mail in `outbox`; the `x-test-user` header stands in for a session. E2E (`E2E=1`): `POST /api/test/login { email, name? }` sets a session cookie. Sign in as `paperless@example.com` to search the made-up Paperless; `POST /api/test/paperless { title, text }` puts a document into it.
- Protect a route with `beforeLoad: requireSession` from `apps/web/src/lib/auth.ts`.

## Offline (installable PWA)

- `vite-plugin-pwa` (config in `apps/web/vite.config.ts`): manifest, share target (`/share-target`), Workbox service worker precaching the app shell and fonts. Production builds only; `bun run dev` has no service worker.
- The TanStack Query cache is persisted to IndexedDB (`src/data/queryClient.ts`) and restored before the first render. Every query is kept unless excluded there (`shouldDehydrateQuery`): exclude secrets and live searches; place details are kept (ADR 0005). Opening a Trip prefetches what the phone needs offline (`src/data/prefetch.ts`).
- Writes that must work offline (decision 35) use `defineOfflineMutation` + `useOfflineMutation` from `src/data/offline.ts` (pattern in its header): the request gets its inputs from the variables and passes `init` (the `Idempotency-Key` header) to the Hono client. Import a new defining module from `src/data/offlineWrites.ts`. Give it `touches` (the entry ids it changes) so rows show "waiting" through `useWaitingIds()` while it is queued. Everything else stays a plain `useMutation`.
- **Changing what a cached query returns** (a field the screens read is added, renamed or reshaped) needs `CACHE_SCHEMA` in `src/data/queryClient.ts` bumped in the same change. Otherwise phones and browsers restore the old shape and the screen crashes before it refetches.
- Files of Documents aren't in the query cache: `src/data/documentFiles.ts` keeps them in a Cache Storage of their own (`travelog-documents`), and signing out deletes it.
- Online state is `onlineManager` (`src/data/connectivity.ts`: browser events plus requests that get no answer); the pill is `SyncStatus` in `src/features/SyncStatus.tsx`.

## Tests

Tests exist to prove the app works, not to raise a number.

- **Integration first.** Server tests call `createApp()` on an in-memory SQLite (`test/helpers.ts`) through `app.request()`: real routes, real SQL, no mocks of our own code. One test per behaviour a user or agent relies on.
- **Unit tests only for real logic** with edge cases: date/day derivation, Day Plan timing, To-do and Conflict rules, merge rules. No tests of getters, trivial mapping or framework behaviour.
- **Screen tests for what a button or form does** (`apps/web/ui`): `demoTrip()` runs the whole web app in a simulated page on the real server, both in one process. No layout, CSS, map or service worker there. Don't pass an element to `expect` inside `waitFor` (writing it out takes seconds): use `gone()`.
- **E2E only for what needs a real browser**: the few key journeys, offline and the service worker, passkeys, maps, dragging, keyboard and focus. A rule, a saved field, a redirect or a wording belongs in a server, unit or screen test; extend an existing journey before adding one.
- An e2e test runs once, on the desktop; `{ tag: "@phone" }` runs it on the phone instead, `@both` on both, only when the steps differ. Each worker has a server of its own (ports from `E2E_PORT` up), emptied before each test: take `test` and `expect` from `e2e/fixtures.ts`. The service worker is blocked outside `offline.spec.ts`; traces: `bun run e2e --trace on`.
- Every test must run in milliseconds to a few seconds; no sleeps, no network (fake Google with an injected provider).

## CI

GitHub Actions, and the repository is private, so minutes count: each push to a pull request costs about 3, about 2 more when dependencies or the `Containerfile` change, and about 5 more when it touches the Android app. Push finished work rather than every step, and open a pull request as a draft while more pushes will follow (a draft only gets the checks). What still has to run is decided in `.github/scripts/plan.sh`; a new kind of file that isn't part of the server's image belongs in its list.

## Commits

Small, self-contained commits with a clear message; `bun run check` and the relevant tests pass before each commit.
