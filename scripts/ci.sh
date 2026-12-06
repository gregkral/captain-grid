#!/usr/bin/env bash
# `make ci` and `make ci-e2e`: start .github/workflows/$WORKFLOW (ci.yml unless
# set) on the current branch and follow the run to its result, exiting as it did. GitHub runs what the remote branch holds,
# so the branch must be pushed and match HEAD; anything else would report on
# commits other than the ones in front of you.
set -euo pipefail

WORKFLOW=${WORKFLOW:-ci.yml}
branch=$(git rev-parse --abbrev-ref HEAD)

if [[ "$branch" == HEAD ]]; then
  echo "HEAD is detached; check out a branch to run CI on." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo "The tree has uncommitted or untracked changes, which CI would not see; commit them and push." >&2
  exit 1
fi
if ! git fetch --quiet origin "$branch"; then
  echo "Could not fetch origin/$branch to compare with HEAD; is the branch pushed?" >&2
  exit 1
fi
if [[ "$(git rev-parse --verify --quiet "origin/$branch" || true)" != "$(git rev-parse HEAD)" ]]; then
  echo "origin/$branch is not HEAD; push the branch so CI runs these commits." >&2
  exit 1
fi

fields=()
if [[ -n "${EXAMPLES:-}" ]]; then
  fields+=(-f "examples=$EXAMPLES" -f fuzz=true)
elif [[ "${FUZZ:-}" == 1 ]]; then
  fields+=(-f fuzz=true)
fi
if [[ "${WINDOWS:-}" == 1 ]]; then
  fields+=(-f windows=true)
fi
if [[ "${MACOS:-}" == 1 ]]; then
  fields+=(-f macos=true)
fi
if [[ -n "${GREP:-}" ]]; then
  fields+=(-f "grep=$GREP")
fi

started=$(date -u +%Y-%m-%dT%H:%M:%SZ)
output=$(gh workflow run "$WORKFLOW" --ref "$branch" ${fields[@]+"${fields[@]}"} 2>&1)
echo "$output"

# gh prints the new run's URL when GitHub hands it back; otherwise it is the
# newest dispatch of this workflow on this branch since the one above.
run=$(grep -oE '/actions/runs/[0-9]+' <<<"$output" | grep -oE '[0-9]+$' || true)
for _ in $(seq 30); do # a minute
  [[ -n "$run" ]] && break
  sleep 2
  run=$(gh run list --workflow "$WORKFLOW" --branch "$branch" --event workflow_dispatch \
    --limit 1 --json databaseId,createdAt \
    --jq ".[] | select(.createdAt >= \"$started\") | .databaseId")
done
if [[ -z "$run" ]]; then
  echo "The run did not appear; find it with: gh run list --workflow $WORKFLOW" >&2
  exit 1
fi

gh run watch "$run" --exit-status --interval 30 && status=0 || status=$?
gh run view "$run"
exit "$status"
