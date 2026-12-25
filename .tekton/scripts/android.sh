#!/usr/bin/env bash
# Checks and builds the Android app. With the signing key (/signing, on main only) it also releases it:
# the tag android-YYYY.M.PATCH and a GitHub release with the APK.
source "$(dirname "$0")/lib.sh"
# Not the tools of the server and the web app.
export MISE_IGNORED_CONFIG_PATHS="$PWD/mise.toml"

release=false
key="${SIGNING_KEY:-/signing/keystore}"
if [ -f "$key" ]; then
  release=true
  github
  only_one android-release
fi

month="$(date -u +%Y.%-m)" patch=0
while git rev-parse --quiet --verify "refs/tags/android-$month.$patch" >/dev/null; do patch=$((patch + 1)); done
export VERSION="$month.$patch"
last="$(git describe --tags --match 'android-*' --abbrev=0 2>/dev/null || true)"

if $release; then
  if newer="$(git tag --list 'android-*' --contains HEAD | grep .)"; then
    echo "Nothing to do: already part of ${newer//$'\n'/, }"
    exit 0
  fi
  if [ -n "$last" ] && git diff --quiet "$last" HEAD -- apps/android ':!apps/android/README.md' ':!apps/android/app/src/test'; then
    echo "No release: the app is the same as in $last"
    exit 0
  fi
  export SIGNING_KEYSTORE="$key"
fi

cd apps/android
mise install
# Containers can't share a Gradle home at the same time.
flock -o "$CACHE/gradle.lock" mise run ci

if $release; then
  apk="$(mktemp -d)/travelog-$VERSION.apk"
  cp app/build/outputs/apk/release/app-release.apk "$apk"
  # Not "latest": that is the server's release.
  gh release create "android-$VERSION" "$apk" --target "$(git rev-parse HEAD)" --latest=false \
    --title "Android $VERSION" --generate-notes ${last:+--notes-start-tag "$last"}
fi
