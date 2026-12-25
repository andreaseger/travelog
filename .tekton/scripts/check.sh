#!/usr/bin/env bash
# Formatting, lint, types, the Helm chart, unit and integration tests.
source "$(dirname "$0")/lib.sh"
mise install
run() { mise exec -- "$@"; }
run bun install --frozen-lockfile
run bun run check
run bun run check:chart
.tekton/scripts/chart-version.sh
run bun run test
passed check
