#!/bin/bash
# Inside the container: run the UI suite on its virtual displays, then copy
# its report and results to the developer's tmp/e2e/. With LOOK set, take a
# look (make ui-look) in place of the suite: it writes its screenshot to
# LOOK_SHOT, under /out, and leaves the last run's report.
#
# /src is the repo, shared read-only. /work is a Docker volume, kept between
# runs: the copy of the repo, its tmp/e2e/ (profiles, workspaces, the
# Marketplace cache), uv's cache and its Pythons. /out is the Mac's tmp/e2e/.
# VSIX, GREP, REUSE, WORKERS, KEEP and SLOW come from the Makefile; LOOK,
# FILE, LEFT, RIGHT, STEPS and LOOK_SHOT from scripts/e2e-container.sh.
# With RIVAL set, it runs the rival benchmark's runner (ADR-0119) in place of
# the suite, with RIVAL_ARGS, into /rival, the Mac's tmp/rival-bench/.
set -euo pipefail

# The last run's report goes first, so that a run that stops before
# Playwright leaves no report to take for its own.
if [ -z "${LOOK:-}${RIVAL:-}" ]; then
  rm -rf /out/report /out/results
fi

repo=/work/repo
mkdir -p "$repo"
# Only what changed is copied. Excluded folders are kept on this side, so the
# last run's tmp/e2e/ stays for REUSE=1.
rsync -a --delete \
  --exclude /node_modules --exclude /.venv --exclude /tmp --exclude /.git \
  --exclude /.scratch --exclude '/*.vsix' \
  /src/ "$repo/"
# rsync keeps what it excludes, so the last run's .vsix is taken out here.
rm -f "$repo"/*.vsix
cp "/src/$VSIX" "$repo/$VSIX"
ln -sfn /opt/cg/node_modules "$repo/node_modules"

# One virtual display for each worker, at :100 and up, so that each worker has
# its own front window, focus, pointer and X clipboard, and the suite takes no
# lock (ADR-0118). The count is Playwright's worker count: WORKERS when it is a
# number, or else 4 (e2e/playwright.config.ts). Each display is the screen of
# the developer's Mac, in points (2560 x 1664 at 2x, the default scale): some
# tests drag a divider by a fixed amount and measure what a pane of that width
# shows. Each display starts after the last one is up: Xvfbs that start at
# the same time can fail.
displays=4
if [[ "${WORKERS:-}" =~ ^[1-9][0-9]*$ ]]; then
  displays=$WORKERS
fi
for ((i = 0; i < displays; i++)); do
  display=$((100 + i))
  Xvfb ":$display" -screen 0 1470x956x24 -nolisten tcp >"/tmp/xvfb-$display.log" 2>&1 &
  for _ in $(seq 100); do
    [ -e "/tmp/.X11-unix/X$display" ] && break
    sleep 0.1
  done
  if [ ! -e "/tmp/.X11-unix/X$display" ]; then
    echo "Xvfb did not start display :$display in 10 seconds:" >&2
    cat "/tmp/xvfb-$display.log" >&2
    exit 1
  fi
done
export E2E_DISPLAYS=$displays DISPLAY=:100

if [ -n "${RIVAL:-}" ]; then
  # The runner starts one VS Code at a time, on the first display. It watches
  # the tools' pids here, as macOS cannot see the container's.
  cd "$repo"
  read -ra rival_args <<<"${RIVAL_ARGS:-}"
  exec uv run python scripts/rival_bench.py --out /rival ${rival_args[@]+"${rival_args[@]}"}
fi

args=(-c e2e/playwright.config.ts)
if [ -n "${LOOK:-}" ]; then
  # The look's own project, and the setup test when the profile needs it.
  args+=(--project look)
elif [ -n "${REUSE:-}" ]; then
  args+=(--project ui --no-deps)
fi
if [ -n "${GREP:-}" ]; then
  args+=(--grep "$GREP")
fi

cd "$repo"
# A Ctrl-C reaches all the processes here. Playwright stops on it and writes
# its report; this script must not stop with it, so that it copies the report.
trap : INT
status=0
npx playwright test "${args[@]}" || status=$?

if [ -n "${LOOK:-}" ]; then
  exit "$status"
fi
for folder in report results; do
  if [ -d "tmp/e2e/$folder" ]; then
    cp -R "tmp/e2e/$folder" "/out/$folder"
  fi
done
exit "$status"
