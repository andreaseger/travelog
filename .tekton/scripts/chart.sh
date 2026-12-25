#!/usr/bin/env bash
# Publishes the Helm chart when its version (Chart.yaml) is new: the git tag chart-<version> and the
# chart on ghcr.io.
source "$(dirname "$0")/lib.sh"
github
only_one chart

found="$(.tekton/scripts/chart-version.sh)"
echo "$found"
grep -qx new=true <<<"$found" || exit 0
version="$(sed -n 's/^version=//p' <<<"$found")"

# Before the push: should that fail, the version is taken by this commit, and running it again
# publishes it.
tag="chart-$version"
push_tag "$tag"

mise install helm
owner="${GH_REPO%/*}"
out="$(mktemp -d)"
printf %s "$GH_TOKEN" | mise exec -- helm registry login ghcr.io --username "$owner" --password-stdin
mise exec -- helm package charts/travelog --destination "$out"
mise exec -- helm push "$out/travelog-$version.tgz" "oci://ghcr.io/$owner/charts"
