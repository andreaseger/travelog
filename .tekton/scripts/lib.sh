# Shared by the scripts next to it, which run from the top of the checkout.
# shellcheck shell=bash
set -euo pipefail

export CACHE="${CACHE:-$PWD/.data/ci}"
mkdir -p "$CACHE/tested"
# Where task.yaml leaves mise for images that have none.
PATH="$PATH:/tools"

BUILDKIT=0.35.2
GH=2.108.0

# The files are what counts, not the commit: a merge usually gives main the very files its pull
# request was tested with.
tree() { git rev-parse 'HEAD^{tree}'; }
passed() { touch "$CACHE/tested/$(tree).$1"; }

buildctl() {
  mise exec "github:moby/buildkit@$BUILDKIT" -- \
    buildctl --addr "${BUILDKIT_HOST:-tcp://buildkitd:1234}" "$@"
}
build_image() {
  buildctl build --progress plain --frontend dockerfile.v0 --local context=. --local dockerfile=. \
    --opt filename=Containerfile --opt platform=linux/amd64,linux/arm64 "$@"
}

# For what publishes: needs REPO (https://github.com/owner/name) and GH_TOKEN.
github() {
  export GH_REPO="${REPO#https://github.com/}"
  # shellcheck disable=SC2329 # used by the scripts
  gh() { mise exec "gh@$GH" -- gh "$@"; }
}
# With the token, which stays out of the address and so out of the log.
remote() {
  # shellcheck disable=SC2016 # expanded by git's shell
  git -c credential.helper= \
    -c credential.helper='!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f' "$@"
}
# Gives HEAD the tag, unless it has it already.
push_tag() {
  git rev-parse -q --verify "refs/tags/$1" >/dev/null || git tag "$1"
  remote push "$REPO" "refs/tags/$1"
}
# One at a time, so two runs never pick the same version; the other's tags are fetched after waiting.
# Released when the script ends.
only_one() {
  exec 9>"$CACHE/$1.lock"
  flock 9
  remote fetch -q --tags "$REPO"
}
