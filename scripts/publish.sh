#!/usr/bin/env bash
# `make publish` (ADR-0116): bump, build, commit, push and make the GitHub release.
# The Marketplace upload is manual: this script prints the steps and opens the page.
# BUMP is the npm version part: patch (default), minor or major.
set -euo pipefail

BUMP=${BUMP:-patch}
REPO=gregkral/captain-grid
PAGE=https://marketplace.visualstudio.com/manage

die() { echo "publish: $*" >&2; exit 2; }

# The checks all run before the bump, so a failed check changes nothing.
[ "$(git branch --show-current)" = main ] || die "the branch is not main. Run: git checkout main"
git fetch --quiet origin || die "git fetch failed"
read -r behind ahead < <(git rev-list --left-right --count origin/main...main)
[ "$behind" = 0 ] || die "main is behind origin/main by $behind commits. Run: git pull"
[ "$ahead" = 0 ] || die "main is ahead of origin/main by $ahead commits. Push or reset them first."
[ -z "$(git status --porcelain)" ] || die "the working tree is not clean. Commit or stash the changes."
gh auth status >/dev/null 2>&1 || die "gh is not logged in. Run: gh auth login"

npm version "$BUMP" --no-git-tag-version
make package
v=$(node -p "require('./package.json').version")
vsix=captain-grid-$v.vsix
git add package.json
[ -z "$(git ls-files package-lock.json)" ] || git add package-lock.json
git commit -m "Release v$v" >/dev/null
git push
sha=$(git rev-parse HEAD)

release=(gh release create "v$v" "$vsix" --repo "$REPO" --target "$sha"
  --title "Captain Grid extension for Visual Studio Code"
  --notes "Install: code --install-extension $vsix")
if ! "${release[@]}"; then
  echo "The bump v$v is pushed, but the GitHub release failed. Run this, and do not bump again:" >&2
  printf '%q ' "${release[@]}" >&2
  echo >&2
  exit 1
fi

path=$PWD/$vsix
printf '\nThe GitHub release v%s is up. Upload the same .vsix to the Marketplace:\n' "$v"
printf '  1. Open %s\n  2. In the Captain Grid row, click ... and then Update.\n  3. Upload %s\n' "$PAGE" "$path"
if command -v open >/dev/null; then
  open "$PAGE" || true
  open -R "$path" || true
fi
