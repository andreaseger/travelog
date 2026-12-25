# CI

[Pipelines as Code](https://pipelinesascode.com) (PaC) reads the pipelines in this folder from the commit that is pushed or proposed, and runs them on [Tekton](https://tekton.dev). The result shows as a commit status on GitHub, with a link to the log.

| Pipeline            | Runs for                                               | Does                                                                                                                   |
| ------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `server.yaml`       | pull requests and `dev`, unless only the app changed   | `check` (format, lint, types, chart, unit and integration tests), `e2e`, `image` (a trial build), side by side         |
| `server-main.yaml`  | `main`, unless only the app changed                    | `plan`, then `check` and `e2e` if these files weren't tested before, then `release` (if the image changed) and `chart` |
| `android.yaml`      | pull requests and `dev` that change the app or its API | checks and builds the Android app                                                                                      |
| `android-main.yaml` | `main`, when the app changed                           | the same, signs and releases it                                                                                        |

Every job is the Task in `task.yaml`: check out (a pull request merged into its base), then run one of `scripts/`. A new push to a pull request cancels the runs before it; runs on `main` are never cancelled and may overlap, so what picks a version holds a lock.

**Tested before:** `check` and `e2e` leave a record named after the commit's tree in the cache volume. A merge usually gives `main` exactly the files its pull request was tested with, so it finds the records and goes on to the release.

**Run again:** in the repository's settings on GitHub, under Webhooks, "Redeliver" the event. Everything here may run twice: a release finishes what is missing and keeps its version.

## Trying a script

They run from the top of a checkout and keep their records in `.data/ci`:

```sh
.tekton/scripts/check.sh
WORKERS=4 .tekton/scripts/e2e.sh        # needs Playwright's browser and its libraries
.tekton/scripts/android.sh
BUILDKIT_HOST=tcp://127.0.0.1:1234 .tekton/scripts/image.sh
```

`release.sh`, `chart.sh` and `android.sh` with a key publish: leave them to CI.

## What the cluster provides

In the namespace of the PaC `Repository` for this repository:

| Name                | What                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `travelog-ci-cache` | PersistentVolumeClaim: tools, package caches, Android SDK, test records, locks. Safe to delete                                                       |
| `travelog-github`   | Secret. `provider.token`: a classic GitHub token with `repo` and `write:packages`, for commit statuses, tags, releases and ghcr.io. `webhook.secret` |
| `travelog-signing`  | Secret with the Android signing key: `keystore`, `password`. Without it the app is built, not released                                               |
| `buildkitd:1234`    | Service with [BuildKit](https://github.com/moby/buildkit). The image needs no emulation for arm64                                                    |

The `Repository` has no `concurrency_limit`, because PaC then can't cancel outdated runs; the CPU requests in the pipelines limit how much runs at once. GitHub's events reach the cluster by something that asks GitHub for the webhook's deliveries, so it needn't be reachable from outside.

**Who can run something here:** PaC starts pipelines for people who may write to the repository. For anyone else's pull request it waits for an `/ok-to-test` from one of them. Read such a change first, `.tekton` above all: its pipelines come from the pull request and can reach the Secrets and the cache.
