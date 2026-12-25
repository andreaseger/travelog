#!/usr/bin/env bash
# What does this run of ci.yml still have to do? Prints check, e2e, image, release and key, needs the
# repository's tags and history. "key" names the files the tests depend on: a green run leaves an
# artifact tested-<key>, so the same files are never tested end to end twice, whatever branch they
# are on and whatever happened to the docs, the chart or the Android app meanwhile.
set -euo pipefail
here="$(dirname "$0")"
main=false
[ "$GITHUB_REF" = refs/heads/main ] && main=true

key="$({
  git ls-files -s -- . ':(exclude)*.md' ':(exclude)docs' ':(exclude)charts' ':(exclude)assets' ':(exclude)apps/android'
  # A test compares the web app's map style with the app's.
  git ls-files -s -- apps/android/app/src/main/assets
} | sha256sum | cut -c1-40)"
green="$("$here/tested.sh" "tested-$key")"

# Compared with the last release, not the last push: a change whose run failed, was cancelled or was
# skipped still gets out with the next one. A file not listed here counts as part of the image.
not_in_image=(
  '*.md' docs charts assets .github .gitignore mise.toml
  'apps/*/test/*' 'packages/*/test/*' '*.test.ts' '*.test.tsx'
  apps/android apps/web/ui apps/web/bunfig.toml apps/web/e2e apps/web/playwright.config.ts 'apps/*/scripts/*'
)
release=false
if ! $main; then
  why="only main releases"
elif [ -n "$(git tag --list 'v20*' --points-at HEAD)" ]; then
  release=true why="this commit is a release already, run again"
elif ! last="$(git describe --tags --match 'v20*' --abbrev=0)"; then
  release=true why="there is no release yet"
elif git diff --quiet "$last" HEAD -- .github/workflows/release.yml &&
  git diff --quiet "$last" HEAD -- . "${not_in_image[@]/#/:(exclude)}"; then
  why="nothing in the image changed since $last"
else
  release=true why="the image changed since $last"
fi

check=true e2e=true image=false
if [ "$green" = true ]; then
  e2e=false
  # A pull request is always checked: the formatting of the docs and the chart aren't in the key.
  if $main; then check=false; fi
fi
if $main; then
  # Without a release nothing depends on the end-to-end tests; the pull request ran them.
  [ "$release" = true ] || e2e=false
elif [ "${DRAFT:-false}" = true ]; then
  e2e=false
# The end-to-end tests build the web app and run the server; what only the image can break is this.
elif ! git diff --quiet HEAD^1 HEAD -- Containerfile .containerignore bun.lock package.json 'apps/*/package.json' 'packages/*/package.json'; then
  image=true
fi

printf '%s\n' "key=$key" "check=$check" "e2e=$e2e" "image=$image" "release=$release"
echo "Tested before: $green. Check: $check, end-to-end: $e2e, trial image: $image, release: $release ($why)" >> "$GITHUB_STEP_SUMMARY"
