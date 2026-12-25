#!/usr/bin/env bash
# End-to-end tests on a desktop and a phone screen. Runs in the Playwright image, whose version has to
# be that of @playwright/test in apps/web.
source "$(dirname "$0")/lib.sh"
mise install
mise exec -- bun install --frozen-lockfile
CI=1 mise exec -- bun run e2e --workers="${WORKERS:-4}"
passed e2e
