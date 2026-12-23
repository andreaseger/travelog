# Travelog for Android

The phone's side of Travelog: Today, Route, Out now, Inbox and To-dos, also offline. Why it is a native app and how it fits the server: [ADR 0009](../../docs/adr/0009-native-android-app.md).

## Build and run

Everything runs in this folder. mise installs Java and ktlint; Gradle downloads the parts of the Android SDK it needs.

| Task                                      | Command            |
| ----------------------------------------- | ------------------ |
| Install the debug app on a connected phone | `mise run install` |
| Format                                    | `mise run format`  |
| Formatting, Android lint, unit tests      | `mise run check`   |
| Release APK                               | `mise run build`   |

The debug app installs next to the released one, as “[debug] Travelog” with the icon inverted, and also accepts `http://` addresses. To use a dev server on your computer from the phone, run `adb reverse tcp:3000 tcp:3000` and sign in to `http://localhost:3000`.

## Where things are

```
app/src/main/kotlin/io/a6/travelog
  data    Models (what is read), Write (what is changed), Travelog (copies, waiting changes, session)
  rules   Pure rules, the same as in packages/domain and the web app: time, what is next, what is near
  ui      One file per screen; Components, Theme; TripMap is all that knows the map library
app/src/main/assets   Map styles, written by the web's tests (bun run test:web -u)
```

**To read a new field or send a new change:** add it to `Models.kt` or `Write.kt` and to the examples in `apps/server/test/android-api`. Tests on both sides then hold the server to it. Give a new field a default if a waiting change contains it (`Entry`, `Place`, `InboxItem`): the test with `outbox.json` says so.

**In Compose code, never leave a loop with `continue` or `break`:** it compiles and then crashes. Filter first.

## Releases

The app has versions of its own: `android-2026.12.0` is the first of December 2026. On `main`, CI releases each change to this folder with its APK, once the repository has a signing key. Until then it only checks and builds.

Make the key once and keep a copy somewhere safe: **without it no later version installs over an earlier one.**

```sh
keytool -genkeypair -keystore release.jks -alias travelog -keyalg RSA -keysize 4096 -validity 10000 -dname CN=Travelog
base64 -w0 release.jks | gh secret set ANDROID_KEYSTORE
gh secret set ANDROID_KEYSTORE_PASSWORD
```
