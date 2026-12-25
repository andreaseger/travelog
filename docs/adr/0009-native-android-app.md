# A native Android app for the phone, released on its own

The phone gets a native Android app in `apps/android`; the web app concentrates on planning on a desktop or tablet. The app is for the trip: Days, Route, Ideas, Inbox and To-dos, all of it offline too.

**The app also plans** (changed on 2026-12-24; at first planning was to stay on the web). On a trip of several weeks the phone may be the only device, and the last weeks are planned during the first. So whatever it takes to plan the rest of a Trip under way comes into the app, in the order of `TODO.md`. What is set up once, at home, stays on the web: sharing, export, passkeys and the defaults for all Trips.

It is Kotlin and Compose with few libraries: OkHttp (which the map brings along anyway), kotlinx-serialization and MapLibre. There is no database, no navigation or injection library and nothing from Play Services. The last answers of the server are kept as files. Changes wait in a second file until the server has them, and are shown on top of its answers until then; times come from the server alone.

**One repository, no restructuring.** `apps/` already holds one folder per app. The Android folder has a `mise.toml` and a CI workflow of its own, so neither side installs or waits for the other's tools.

**The map is OpenStreetMap drawn by MapLibre,** in the same styles as the web's ([ADR 0005](0005-open-data-first-details-kept-on-the-server.md)); the web's tests write the style into the app. Navigating still opens Google Maps, which needs no key. Only `ui/TripMap.kt` knows MapLibre.

**Signing in happens in the browser,** where passkeys and links by email already work. The app opens `/login/app`, and the page sends it back a code that works once, for two minutes, and only together with a secret the app kept (as OAuth's PKCE does). The app then has a session of its own, a cookie like the browser's. A fingerprint therefore signs in to the app too, with a passkey added in the browser. A passkey sheet inside the app would need the server to publish the app's signing certificate (`/.well-known/assetlinks.json`) where Google can read it, which a server on a private network can't.

**App and server have versions of their own,** because the server is updated by itself and an app only when the phone gets round to it. What holds them together is one number, not a shared version: `/api/health` says which API the server speaks and the oldest it still understands (`apps/server/src/api-version.ts`), and the app says which side needs an update. Examples of every answer the app reads and every change it sends are in `apps/server/test/android-api`; tests on both sides check them, so a change that would break an installed app fails the server's tests.

**Updates come through the server.** It looks up the newest `android-*` release on GitHub, once an hour at most, and passes the APK on, because the repository was private when this was decided, and a token in the app could be read out of it. (A public one would need no token; the server still asks once for everybody.) The version isn't built into the server: the two are released apart, so it would be out of date.

## Considered options

- **Google's map in the app** (Maps SDK for Android, part of Play Services). Drawing the map costs nothing at any volume, but it needs an API key from a Google Cloud project with billing, and that project is closed. Android has no map of its own that an app could show without a key.
- **Staying with the PWA:** no second code base, but the map is slow to start and the browser decides what stays offline.
- **The web app in a native shell (Capacitor, a Trusted Web Activity):** the same app with the same limits.
- **React Native or Kotlin Multiplatform:** more machinery, and nobody asked for iOS.
- **One version for both:** every release of the server would need a new app, and still not say whether an older one works.
- **A separate, versioned API for the app:** a second set of routes to keep in step with the first.

## Consequences

- **Planning screens exist twice,** on the web and in the app, and a change to one has to be thought through for the other. That is the price of planning with only a phone.
- **Some rules exist twice:** the time where you are, what is next, what is near, the colours of public transport lines, and opening hours in words (`hours-now.json` in `apps/server/test/android-api` tests both; reading what the sources write is the server's alone). They are in `rules/` in Kotlin and in `packages/domain` or the web app in TypeScript, and say so.
- **A field the app reads can't just go.** Keep it, or raise `API.current`, and `API.oldest` once no installed app needs it.
- **The PWA stays until the app has replaced it on a real trip.** Missing in the app so far: editing Stays and Legs, linking and uploading Documents and keeping them for offline, other map apps than Google Maps, and coloured Stops.
- **Planning needs a connection.** What moves with a Stop is worked out by the server, and doing that in the app too would be a third copy of the rules. Without a connection the form says so and keeps what was typed.
- **Waiting changes are sent while the app is open** or when it is opened again, not in the background. Only what is ticked off on the widget on a Flip's cover screen (decision 99) leaves in the background, as soon as there is a connection.
- The phone has to run Android 13 or later.
