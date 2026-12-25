#!/usr/bin/env bash
# Releases the server with the web app: the next version (YYYY.M.PATCH, PATCH from 0 each month), the
# git tag v<version>, the image on ghcr.io and a GitHub release, the "latest" one. The Android app has
# releases of its own. Everything that shapes the published image is in this file: changing it makes a
# new release. Run again, it finishes what is missing.
source "$(dirname "$0")/lib.sh"
github
only_one release

sha="$(git rev-parse HEAD)"
# A commit keeps the version it got.
version="$(git tag --list 'v20*' --points-at HEAD | sed 's/^v//' | sort -V | tail -1)"
# An old commit must not become the newest image.
if newer="$(git tag --list 'v20*' --contains HEAD | grep -vxF "v$version")"; then
  echo "Nothing to do: already part of ${newer//$'\n'/, }"
  exit 0
fi
if [ -z "$version" ]; then
  month="$(date -u +%Y.%-m)"
  last="$(git tag --list "v$month.*" | sed "s/^v$month\.//" | sort -n | tail -1)"
  version="$month.$((${last:--1} + 1))"
fi
tag="v$version"
echo "Version: $version"
if gh release view "$tag" >/dev/null 2>&1; then
  echo "Released already."
  exit 0
fi

# Before the image: should the build fail, the version is taken, and running it again uses it.
push_tag "$tag"

image="ghcr.io/$GH_REPO"
DOCKER_CONFIG="$(mktemp -d)"
export DOCKER_CONFIG
printf '{"auths":{"ghcr.io":{"auth":"%s"}}}' "$(printf %s "${GH_REPO%/*}:$GH_TOKEN" | base64 -w0)" \
  >"$DOCKER_CONFIG/config.json"
names=("$image:$version" "$image:${version%.*}" "$image:latest" "$image:main" "$image:sha-${sha::7}")
build_image \
  --opt "build-arg:VERSION=$version" --opt "build-arg:REVISION=${sha::7}" --opt build-arg:BRANCH=main \
  --opt "label:org.opencontainers.image.revision=$sha" \
  --opt "label:org.opencontainers.image.created=$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --opt "label:travelog.commit=${sha::7}" \
  --opt attest:provenance=mode=min \
  --output "type=image,push=true,\"name=$(IFS=, && echo "${names[*]}")\""

# Last, so a release means that its image is there.
last="$(git describe --tags --match 'v20*' --abbrev=0 HEAD^ 2>/dev/null || true)"
gh release create "$tag" --verify-tag --latest --title "Server $version" --generate-notes \
  --notes "Image: \`$image:$version\`" ${last:+--notes-start-tag "$last"}
