#!/usr/bin/env bash
# Did a green run leave the artifact $1? Prints true or false. If GitHub can't say, false: test again.
set -euo pipefail
# Never trust a record made by a fork's run.
run="$(gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$1" \
  --jq '[.artifacts[] | select((.expired | not) and .workflow_run.head_repository_id == .workflow_run.repository_id)][0].workflow_run.id // empty')" || run=
if [ -n "$run" ]; then
  echo "Tested before in $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$run" >> "$GITHUB_STEP_SUMMARY"
  echo true
else
  echo false
fi
