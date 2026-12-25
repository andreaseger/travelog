#!/usr/bin/env bash
# Proves that the image builds, for both platforms; its layers stay in the builder's cache, for the
# release too.
source "$(dirname "$0")/lib.sh"
build_image "$@"
