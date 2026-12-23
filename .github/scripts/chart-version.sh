#!/usr/bin/env bash
# Is the Helm chart's version (Chart.yaml) new? Prints version=… and new=true|false, and fails when
# the chart changed but its version was published before. Published versions have a git tag
# chart-<version>, so this needs the repository's tags and history.
set -euo pipefail
version="$(sed -n 's/^version: *//p' charts/travelog/Chart.yaml)"
tag="chart-$version"
new=true
if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
  # ci/ holds test values and isn't in the package (.helmignore).
  if ! git diff --quiet "$tag" HEAD -- charts/travelog ':(exclude)charts/travelog/ci'; then
    echo "::error file=charts/travelog/Chart.yaml::Chart $version is published already and the chart has changed since: raise the version in Chart.yaml." >&2
    exit 1
  fi
  # Run again on the tagged commit, it counts as new: publishing it may have failed.
  [ "$(git rev-parse "$tag^{commit}")" = "$(git rev-parse HEAD)" ] || new=false
fi
echo "version=$version"
echo "new=$new"
