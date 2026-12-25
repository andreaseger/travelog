#!/usr/bin/env bash
# What main still has to do: were these files tested before, and does the server need a release? Writes
# true or false into $GREEN_RESULT and $RELEASE_RESULT.
source "$(dirname "$0")/lib.sh"

green=false
if [ -e "$CACHE/tested/$(tree).check" ] && [ -e "$CACHE/tested/$(tree).e2e" ]; then green=true; fi
# Records are only of use until the merge.
find "$CACHE/tested" -type f -mtime +60 -delete

# Compared with the last release, not the last push: a change whose run failed or was skipped still
# gets out with the next one. A file not listed here counts as part of the image.
not_in_image=(
  '*.md' docs charts assets .tekton .gitignore mise.toml
  'apps/*/test/*' 'packages/*/test/*' '*.test.ts' '*.test.tsx'
  apps/android apps/web/e2e apps/web/playwright.config.ts 'apps/*/scripts/*'
)
release=true
if [ -n "$(git tag --list 'v20*' --points-at HEAD)" ]; then
  why="this commit is a release already, run again"
elif ! last="$(git describe --tags --match 'v20*' --abbrev=0)"; then
  why="there is no release yet"
elif git diff --quiet "$last" HEAD -- .tekton/scripts/release.sh &&
  git diff --quiet "$last" HEAD -- . "${not_in_image[@]/#/:(exclude)}"; then
  release=false
  why="nothing in the image changed since $last"
else
  why="the image changed since $last"
fi

echo "Tested before: $green"
echo "Release: $release ($why)"
printf %s "$green" >"$GREEN_RESULT"
printf %s "$release" >"$RELEASE_RESULT"
