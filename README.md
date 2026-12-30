<img src="assets/icon.svg" width="64" height="64" alt="">

# Travelog

A self-hosted planner for long trips through many cities. "Travelog" is a working title.

You plan at two levels:

- **Route:** the Stops in order, with the Legs between them and the Options for each Leg.
- **Stop:** the Ideas for the place and the Day Plan of each day there, with travel times between the Visits.

On the trip, the phone shows the day on a map, with Next up, Navigate, Show driver and what is near. It works offline, and changes made offline are sent once you are back online. Claude and other agents can read and edit a Trip through MCP.

For the phone there is also a native Android app in `apps/android`, with the same Days, Route, Ideas and Inbox. It signs in through the browser and has releases of its own: [apps/android/README.md](apps/android/README.md).

**Newest releases:** [server with the web app](https://github.com/andreaseger/travelog/releases/latest) · [Android app](https://github.com/andreaseger/travelog/releases?q=android&expanded=true)

Start with `docs/spec/product-spec.md`. The domain words are defined in `GLOSSARY.md`.

## Run it locally

```sh
mise install          # Bun and Node as pinned in mise.toml
bun install
bun run dev           # API on :3000, web on http://localhost:5173
```

1. Open http://localhost:5173/login and enter any email. Without `SMTP_URL`, the sign-in link is printed in the server console.
2. To get a filled-in example Trip, run `bun apps/server/src/seed.ts --user <your email>`. It creates "Korea → Japan" with the Trip already under way.

The development commands are listed in `CLAUDE.md`.

## Configuration

Set these as environment variables. The full list, with notes, is in `apps/server/src/config.ts`.

| Variable                                             | What it does                                                                                                                                                                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BASE_URL`                                           | The address people use to open the app, e.g. `https://travelog.<tailnet>.ts.net`. Passkeys, cookies, OAuth and the MCP address all depend on it. MCP needs https.                                                              |
| `AUTH_SECRET`                                        | Required with https. Make one with `openssl rand -base64 32`.                                                                                                                                                                  |
| `ALLOWED_EMAILS`                                     | Comma-separated emails that may sign in. Invited Co-editors are allowed too.                                                                                                                                                   |
| `SMTP_URL`, `MAIL_FROM`                              | Sends sign-in links by email, e.g. `smtps://user:pass@smtp.example.com:465`.                                                                                                                                                   |
| `GOOGLE_MAPS_API_KEY`                                | Browser key for the Google map. Restrict it to your site's address. Without it, the map is OpenStreetMap.                                                                                                                      |
| `GOOGLE_SERVER_API_KEY`                              | Server key for Places API (New) and Routes API: fills the gaps in place search, ratings and transit times. Without it, places come from OpenStreetMap only and transit times are estimates.                                    |
| `OPEN_DATA=0`                                        | Turns off the open map sources, which are on by default and need no key: place search (Photon, Nominatim), walking and driving times (Valhalla), suggested Ideas (Wikivoyage) and the map (OpenFreeMap, Mapterhorn for hills). |
| `PHOTON_URL`                                         | Your own [Photon](https://github.com/komoot/photon) for place search, e.g. `http://photon:2322`. The public one, asked otherwise, is for occasional use and refuses bursts.                                                    |
| `DEV_LOGIN`                                          | Dev servers only: an email the sign-in page offers a one-click sign-in for. Anyone who can open the page can use it, so the server refuses it on https or with `NODE_ENV=production`.                                          |
| `TRUST_PROXY=1`                                      | Set this behind a reverse proxy (an ingress or Tailscale serve), so sign-in rate limits apply per person.                                                                                                                      |
| `DATABASE_PATH`                                      | Where the SQLite database lives. The container default is `/data/travelog.sqlite`.                                                                                                                                             |
| `PAPERLESS_URL`, `PAPERLESS_TOKEN`, `PAPERLESS_USER` | Booking confirmations and tickets from your Paperless-ngx. Setup and the other variables: [docs/paperless.md](docs/paperless.md).                                                                                              |
| `UNSPLASH_ACCESS_KEY`                                | Pictures for Trips, Stops, days and Ideas. The "Access Key" of an app you register at [unsplash.com/developers](https://unsplash.com/developers); the free demo one is enough. It stays on the server.                         |
| `GITHUB_TOKEN`                                       | Lets the Android app update itself through the server, and offers its APK in Settings → About. Which token: [apps/android/README.md](apps/android/README.md#updates).                                                          |

**Before you set a Google key:** Travelog keeps what it fetches from Google (names, addresses, hours, ratings, coordinates) longer than Google's terms allow, see [ADR 0005](docs/adr/0005-open-data-first-details-kept-on-the-server.md#what-this-departs-from). Without the keys nothing comes from Google, and only transit times are missing.

How to get both Google keys, restricted and capped: [docs/guides/google-maps-keys.md](docs/guides/google-maps-keys.md).

## Deploy

```sh
podman build -t travelog -f Containerfile .
podman run -p 3000:3000 -v travelog-data:/data \
  -e BASE_URL=https://travelog.example.ts.net -e AUTH_SECRET=… -e ALLOWED_EMAILS=you@example.com \
  -e SMTP_URL=smtps://user:pass@smtp.example.com:465 -e MAIL_FROM=travelog@example.com \
  -e TRUST_PROXY=1 travelog
```

Instead of building it, you can use the released image `ghcr.io/andreaseger/travelog` (amd64 and arm64; `2026.12.0` is amd64 only). While it is private, sign in first: `podman login ghcr.io` with a GitHub token that may read packages.

- Without `SMTP_URL` nobody gets a sign-in email: the link is only printed in the container's log. Without `ALLOWED_EMAILS` anyone with an email address can sign in. With it, keep every Trip's owner on the list: an owner taken off it can't open their own Trips any more.
- The app runs as uid 1000. A named volume just works. A folder of the host (`-v /srv/travelog:/data`) has to belong to that user (with rootless podman: add `:U` to the volume), and a Kubernetes volume needs `fsGroup: 1000`.

- The image runs a single process, keeps everything under the `/data` volume, and applies database migrations at startup.
- `GET /api/health` is the health check and reports the running version and commit. On SIGTERM the server finishes open requests and stops.
- Run one replica only, because the database is SQLite.

### Kubernetes

The Helm chart is in `charts/travelog`. It makes a Deployment, a Service, an Ingress, a volume claim and a Secret. Put your settings in a file of your own, `travelog-values.yaml`:

```yaml
imagePullSecrets: [ghcr]
ingress:
  className: nginx # leave out for the cluster's default
  host: travelog.example.com
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt
persistence:
  size: 1Gi
  storageClass: longhorn # leave out for the cluster's default
env:
  ALLOWED_EMAILS: you@example.com
  MAIL_FROM: travelog@example.com
secretEnv:
  SMTP_URL: smtps://user:pass@smtp.example.com:465
```

```sh
kubectl create namespace travelog
kubectl -n travelog create secret docker-registry ghcr \
  --docker-server=ghcr.io --docker-username=<GitHub user> --docker-password=<token that may read packages>
helm upgrade --install travelog charts/travelog -n travelog -f travelog-values.yaml
```

- `BASE_URL` comes from the host and `TRUST_PROXY=1` is set for you. If https is provided in front of the ingress, set `ingress.tls.enabled: false` and `baseUrl: https://…`.
- `AUTH_SECRET` is generated once and kept. Tools that only render the chart (Argo CD, `helm template`) would make a new one every time: set `secretEnv.AUTH_SECRET`, or name a Secret of your own in `existingSecret`.
- `helm uninstall` leaves the volume claim and the Secret, so installing again under the same name finds your Trips.
- To upload Documents through ingress-nginx, raise its 1 MB limit with the annotation `nginx.ingress.kubernetes.io/proxy-body-size: 25m`.

All settings are in [charts/travelog/values.yaml](charts/travelog/values.yaml).

The chart is also published as `oci://ghcr.io/andreaseger/charts/travelog`. It has a version of its own: raise `version` in `Chart.yaml` with every change to the chart, or CI fails. A push to `main` publishes a new version once the tests are green and tags the commit `chart-0.1.0`; the app's version doesn't change with it.

### Back up, upgrade, go back

Everything is in one SQLite database (Documents stay in Paperless). Stop the container and copy the files `travelog.sqlite*` from the data volume, for example with `podman volume export travelog-data -o travelog-backup.tar`.

- **Upgrade:** make that copy first, then start the new image. It changes the database at startup if needed, and first saves a copy beside it as `travelog.sqlite.before-<migration>` (delete it once all is well); if that fails, nothing is changed and the server doesn't start.
- **Go back:** restore the copy (or rename the one the server saved) together with the older image. An older version doesn't notice that a newer one has changed the database, and may then fail in confusing ways.

CI is in `.github/workflows/ci.yml` and is thrifty with minutes. The checks with the unit and integration tests come first, then the end-to-end tests, and a trial build of the image if its Containerfile or the dependencies changed. A draft pull request only gets the checks. What passed once isn't tested again, on any branch, while the files the tests depend on stay the same; so a push to `main` usually only releases.

Only a push to `main` that passes the tests publishes the image to `ghcr.io/andreaseger/travelog`, and only when something in the image changed since the last release: docs, tests, the Helm chart or `ci.yml` alone don't make a new version (the list is in `.github/scripts/plan.sh`), while `release.yml`, which builds the published image, does. Every release has its image. When several pushes come close together, the newest cancels the others and releases their changes with its own. Running a release again keeps its version.

- **Version:** `YEAR.MONTH.PATCH`, for example `2026.12.0`. PATCH starts at 0 each month and counts up with each release. The commit gets the git tag `v2026.12.0` and a GitHub release "Server 2026.12.0", marked as the latest.
- **Android app:** counted by itself in the same way, with the tag `android-2026.12.0` and the release "Android 2026.12.0", which has the APK. A merge that changes both makes two releases, one that changes neither makes none.
- **Image tags:** `2026.12.0`, `2026.12` (the newest release of the month), `latest`, `main` and `sha-<short commit>`.
- **Image labels:** the OCI version, revision (the full commit), source and created labels, plus `travelog.branch` and `travelog.commit` (the short commit).

The app shows its version at the bottom of Settings. Run from a checkout, or built locally without `--build-arg VERSION=…`, it says `dev`.

## Connect Claude or another agent

Follow `docs/guides/connect-claude.md`. You add `BASE_URL/mcp` as a custom connector in Claude (or in Claude Code, Codex, Cursor, T3 Code), then choose on Travelog's consent page what it may do: read only, or read and change. Deleting is off unless you allow it.

For an agent on a machine without a browser (Claude Code or Codex on a server), make an **Agent token** in Settings → Agents and pass it as a header:

```sh
claude mcp add --transport http travelog https://<host>/mcp --header "Authorization: Bearer tlg_…"
```

## License

[GNU Affero General Public License 3.0](LICENSE) (AGPL-3.0-only). You may use, change and share Travelog; who offers a changed version to others, also over the network, has to offer them its source under the same license.

## Docs

- `docs/spec/`: the product spec and the decisions log.
- `docs/adr/`: architecture decision records.
- `docs/design/design-language.md`: the Quiet design language.
- `docs/research/`: research notes.
- `docs/mockups/`: mockups.

## Data and credits

City suggestions (name, local name, time zone, coordinates) come from [GeoNames](https://www.geonames.org), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The compact list in `apps/server/data/cities.json` is built from it by `bun apps/server/scripts/build-cities.ts`, which downloads the GeoNames files into `.data/geonames`.

Maps, places, transit lines, high-speed railways (`apps/web/src/map/high-speed-rail`, under the ODbL as well) and the border of mainland China are © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), drawn by [OpenFreeMap](https://openfreemap.org). The hills of the map style Outdoors come from [Mapterhorn](https://mapterhorn.com/attribution) and its sources. Opening hours are read with [opening_hours.js](https://github.com/opening-hours/opening_hours.js) (LGPL 3.0); public holidays come from [date-holidays](https://github.com/commenthol/date-holidays) (its data under CC BY-SA). Suggested Ideas come from the authors of [Wikivoyage](https://en.wikivoyage.org) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The fonts Inter, Noto Sans and Material Symbols Sharp (the icons) come from [Fontsource](https://fontsource.org) under the SIL Open Font License 1.1.
