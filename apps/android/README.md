# Travelog for Android

The phone's side of Travelog: Days, Route, Ideas, Inbox and To-dos, also offline. That includes planning a day: its title, its order (hold and drag), fixed times, how long things take, the way between them, and notes; and writing To-dos. You can plan the rest too, with a connection: start a Trip and change its dates, add, move, lengthen and delete Stops, find places or go through the suggested ones ("Suggest Ideas" on a Stop) and keep them as Ideas (also without a Trip, under All Ideas), and put Conflicts right from the To-dos, write the Trip notes, open Documents: their files are fetched when you open one, handed to an app that shows them, and deleted when you sign out; and find Pictures for the Trip, its Stops, days and Ideas. Why it is a native app and how it fits the server: [ADR 0009](../../docs/adr/0009-native-android-app.md).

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
  data    Models (what is read), Write (changes that wait offline), Plan (searches and changes that need a
          connection), Travelog (copies, waiting changes, session)
  rules   Pure rules, the same as in packages/domain and the web app: time, what is next, what is near
  ui      One file per screen; Pages are the screens in front of the tabs; Components, Theme; TripMap is all
          that knows the map library
  cover   The widget for the cover screen of a Galaxy Z Flip
app/src/main/assets   Map styles, written by the web's tests (bun run test:web -u)
```

**To read a new field or send a new change:** add it to `Models.kt`, `Write.kt` or `Plan.kt` and to the examples in `apps/server/test/android-api`. Tests on both sides then hold the server to it. Give a new field a default if a waiting change contains it (`Entry`, `Place`, `InboxItem`): the test with `outbox.json` says so.

**Two ways to change something.** What you do on the way (tick, move, plan a day) is a `Write`: it shows at once, waits without a connection, and `rules/Pending.kt` puts it on top of the server's answer. What the server has to work out, above all the route, goes through `Travelog.change` or `changeRoute` with a request from `Plan.kt`: now or not at all, and the form keeps what was typed. A form makes up the id of what it creates once: when that turns out to be there already, from a try whose answer was lost, it is brought up to date instead of made twice.

**In Compose code, never leave a loop with `continue` or `break`:** it compiles and then crashes. Filter first.

## The cover screen

![The widget: what is next, a train, on the train, tonight, Show driver](../../docs/design/flip-cover-widget.png)

On a Galaxy Z Flip, "Next up" is a widget that fills the cover screen: **Settings → Cover screen → Widgets**. It shows what is next today; a train, bus, ferry or drive takes over 90 minutes before it leaves, a flight 4 hours (`rules/Cover.kt`). It is there without unlocking the phone. Navigate opens Google Maps on the cover too, once you have allowed Google Maps there in Samsung's settings.

- A widget has only a few old kinds of views and no Compose. Android draws a page over the one before, so say of everything whether it shows.
- Android delivers a tap only once the one before is done. So a tap draws and saves, no more; what needs the network is a job (`CoverSync`).
- `CoverWidgetTest` draws each page with Android's own code, without a phone; the pictures are in `app/build/cover`. It can't draw the map: try that on a phone.
- Only Samsung's cover screen offers the widget (`widgetCategory="keyguard"`, `cover_widget_samsung.xml`).

## Updates

The newest APK is also in the web app, under Settings → About: the way to install the app the first time.

The app offers a newer version under More, downloads it through the server and hands it to Android's installer. The first time, Android asks whether Travelog may install apps.

The server needs a GitHub token as `GITHUB_TOKEN`, which may read the repository also while that is private: a [fine-grained one](https://github.com/settings/personal-access-tokens/new?name=travelog-server&description=Travelog+server+reads+Android+releases&target_name=andreaseger&expires_in=365&contents=read) for this repository only, with "Contents: Read-only". The server asks GitHub once an hour at most, or again after five minutes when that failed. Without a token, or once it has expired, there are no updates and no download in the web app, and nothing else changes; the server's log says why.

A new app that needs a newer API than the server speaks can only read until the server is updated too: release such a change of the server first.

## Releases

The app has versions of its own: `android-2026.12.0` is the first of December 2026. On `main`, CI releases each change to this folder with its APK, once the repository has a signing key. Until then it only checks and builds.

Make the key once and keep a copy somewhere safe: **without it no later version installs over an earlier one.**

```sh
keytool -genkeypair -keystore release.jks -alias travelog -keyalg RSA -keysize 4096 -validity 10000 -dname CN=Travelog
base64 -w0 release.jks | gh secret set ANDROID_KEYSTORE
gh secret set ANDROID_KEYSTORE_PASSWORD
```
