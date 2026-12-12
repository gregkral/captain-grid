#!/bin/bash
# Run the UI suite in its container (e2e/container/), off the developer's
# screen. The Makefile packages the .vsix first and passes VSIX, GREP, REUSE,
# WORKERS, KEEP and SLOW in the environment.
#
# With LOOK set (make ui-look), it takes a look in place of the suite: one
# window opens FILE, or LEFT and RIGHT, each an absolute path on this machine
# shared read-only into the container, replays STEPS and writes a screenshot,
# which comes back through tmp/e2e/ and goes to SHOT. THEME and WIDTH, where
# set, give the window its colour theme and its width first.
#
# With RIVAL set (make rival-bench without HOST=1), it runs the rival
# benchmark's runner in place of the suite (ADR-0119), in the rival image
# (e2e/container/rival.Dockerfile), which it builds on the suite's image.
# RIVAL_ARGS are the runner's arguments. The run folder comes back to
# tmp/rival-bench/.
#
# The script looks after Docker and the image itself (ADR-0079): it starts
# Docker when the daemon does not answer, builds the image again when it is
# old or its inputs changed, and stops a run whose container does not start.
set -euo pipefail

IMAGE=captain-grid-e2e
VOLUME=captain-grid-e2e
# How long Docker gets to answer after a start, and the container to start.
DOCKER_WAIT=180
START_WAIT=60
# The image's VS Code is downloaded again after this many days: the same rule
# as the Marketplace cache (MARKETPLACE_AGE in e2e/vscode.ts).
IMAGE_DAYS=7
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

# Run a command, but stop it after $1 seconds. A Docker that is stuck can
# leave a docker command waiting and never stopping.
limited() {
  local secs=$1 pid waited=0
  shift
  "$@" &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$secs" ]; then
      kill -KILL "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 124
    fi
    sleep 1
    waited=$((waited + 1))
  done
  wait "$pid"
}

answers() { limited 10 docker info >/dev/null 2>&1; }

if ! answers; then
  if [ "$(uname)" != Darwin ]; then
    echo "Docker does not answer. Start the Docker daemon and run again." >&2
    exit 1
  fi
  # -g starts Docker Desktop in the background: its window does not come in
  # front of the developer's.
  echo "Docker does not answer. Starting Docker Desktop in the background."
  if ! open -g -a Docker 2>/dev/null; then
    echo "Docker Desktop is not installed. Install it, then run again." >&2
    exit 1
  fi
  waited=0
  until answers; do
    if [ "$waited" -ge "$DOCKER_WAIT" ]; then
      echo "Docker did not answer within $DOCKER_WAIT s. Open Docker Desktop," \
        "make sure that it starts, then run again." >&2
      exit 1
    fi
    sleep 2
    waited=$((waited + 2))
  done
  echo "Docker answers after $waited s."
fi

# The image's inputs: the package lock gives its node_modules, and the
# Dockerfile gives the rest.
INPUTS=(package.json package-lock.json e2e/container/Dockerfile)
input_hash=$(cat "${INPUTS[@]}" | git hash-object --stdin)
now=$(date +%s)

# Two labels on the image: cg.inputs, the hash of the inputs it was built
# from, and cg.code, the time of its VS Code download (CODE_STAMP in the
# Dockerfile). The image's own creation time is not used: a build for a new
# lock takes VS Code from the build cache, so the image is new but its VS
# Code is not.
built_hash=
code_stamp=
image=missing
if labels=$(docker image inspect "$IMAGE" \
  --format '{{index .Config.Labels "cg.inputs"}} {{index .Config.Labels "cg.code"}}' \
  2>/dev/null); then
  image=found
  built_hash=${labels% *}
  code_stamp=${labels#* }
fi
# A stamp that is not a number is no stamp.
case "$code_stamp" in *[!0-9]*) code_stamp= ;; esac

if [ "$image" = missing ]; then
  why="there is none"
  code_stamp=$now
elif [ -z "$code_stamp" ]; then
  why="it has no build labels"
  code_stamp=$now
elif [ $((now - code_stamp)) -ge $((IMAGE_DAYS * 24 * 60 * 60)) ]; then
  why="its VS Code is more than $IMAGE_DAYS days old"
  code_stamp=$now
elif [ "$built_hash" != "$input_hash" ]; then
  why="the package lock or the Dockerfile changed"
else
  why=
fi

if [ -n "$why" ]; then
  echo "Building the image $IMAGE: $why."
  # A new VS Code also takes the latest base image.
  pull=
  if [ "$code_stamp" = "$now" ]; then pull=--pull; fi
  tar -cf - "${INPUTS[@]}" \
    | docker build -t "$IMAGE" -f e2e/container/Dockerfile $pull \
        --build-arg "CODE_STAMP=$code_stamp" \
        --label "cg.inputs=$input_hash" --label "cg.code=$code_stamp" -
fi

# The rival image: built again when its own inputs changed, or the suite's
# image is new, as its id is one of the inputs.
RIVAL_IMAGE=captain-grid-rival
RIVAL_INPUTS=(e2e/container/rival.Dockerfile scripts/datawrangler/.python-version
  scripts/datawrangler/extensions.txt scripts/datawrangler/pyproject.toml
  scripts/datawrangler/uv.lock)
if [ -n "${RIVAL:-}" ]; then
  rival_hash=$( (docker image inspect "$IMAGE" --format '{{.Id}}' && cat "${RIVAL_INPUTS[@]}") \
    | git hash-object --stdin)
  rival_built=$(docker image inspect "$RIVAL_IMAGE" \
    --format '{{index .Config.Labels "cg.inputs"}}' 2>/dev/null || true)
  if [ "$rival_built" != "$rival_hash" ]; then
    echo "Building the image $RIVAL_IMAGE: its inputs or the image $IMAGE changed."
    tar -cf - "${RIVAL_INPUTS[@]}" \
      | docker build -t "$RIVAL_IMAGE" -f e2e/container/rival.Dockerfile \
          --label "cg.inputs=$rival_hash" -
  fi
fi

# Two runs at once would share the volume's copy of the repo, its profile and
# its workspace, and break each other. A rival run has the same name, so it
# waits for a suite run too, and a suite run for it.
if [ -n "$(limited 10 docker ps -q --filter "name=^$IMAGE-[0-9]+\$")" ]; then
  echo "A UI suite run, a look or a rival benchmark is already in the container. Wait for it to end," \
    "then run again." >&2
  exit 1
fi

# A look's files, each shared read-only into the container by itself, and
# where its screenshot comes back on this machine.
LOOK_BACK=tmp/e2e/look/ui.png
look=()
if [ -n "${LOOK:-}" ]; then
  for role in FILE LEFT RIGHT; do
    path=${!role:-}
    if [ -z "$path" ]; then continue; fi
    if [ ! -f "$path" ]; then
      echo "$role=$path is not a file." >&2
      exit 2
    fi
    inside="/look/$(echo "$role" | tr '[:upper:]' '[:lower:]')/$(basename "$path")"
    look+=(-v "$path:$inside:ro" -e "$role=$inside")
  done
  look+=(-e LOOK -e STEPS -e THEME -e WIDTH -e "LOOK_SHOT=/out/look/ui.png")
  mkdir -p "$(dirname "$LOOK_BACK")"
  rm -f "$LOOK_BACK"
fi

# A rival run's folder on this machine, and its image.
rival=()
run_image=$IMAGE
if [ -n "${RIVAL:-}" ]; then
  mkdir -p tmp/rival-bench
  rival=(-v "$ROOT/tmp/rival-bench:/rival" -e RIVAL -e RIVAL_ARGS)
  run_image=$RIVAL_IMAGE
fi

# The container has a name, so that the script can see whether it started,
# and remove it when it did not.
NAME="$IMAGE-$$"
mkdir -p tmp/e2e
remove() { limited 15 docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap remove EXIT
docker run --rm --init --shm-size=2g --name "$NAME" \
  -v "$ROOT:/src:ro" \
  -v "$VOLUME:/work" \
  -v "$ROOT/tmp/e2e:/out" \
  -e VSIX -e GREP -e REUSE -e WORKERS -e KEEP -e SLOW \
  -e TINI_KILL_PROCESS_GROUP=1 \
  ${look[@]+"${look[@]}"} \
  ${rival[@]+"${rival[@]}"} \
  "$run_image" &
run_pid=$!
# Ctrl-C goes to the suite: a job in the background starts with Ctrl-C
# ignored, so the script sends it to the container itself. There, the init
# process sends it to all of run.sh's processes (TINI_KILL_PROCESS_GROUP), so
# Playwright stops, and run.sh still copies the report.
# Then the script waits for the suite to stop and gives its exit code.
trap 'docker kill --signal=INT "$NAME" >/dev/null 2>&1 || true' INT

# After Docker's first start, a container can stay in Created, and docker run
# then waits and does not stop. A restart of Docker Desktop is the known fix.
waited=0
while :; do
  state=$(limited 10 docker inspect --format '{{.State.Status}}' "$NAME" 2>/dev/null || true)
  case "$state" in running | exited | dead) break ;; esac
  # A run that is over (the container started, ran and was removed by --rm,
  # or docker run failed) leaves nothing to watch.
  kill -0 "$run_pid" 2>/dev/null || break
  if [ "$waited" -ge "$START_WAIT" ]; then
    echo "The container did not start within $START_WAIT s (its state:" \
      "${state:-not created}). Restart Docker Desktop, then run again." >&2
    kill -KILL "$run_pid" 2>/dev/null || true
    wait "$run_pid" 2>/dev/null || true
    exit 1
  fi
  sleep 1
  waited=$((waited + 1))
done

# A Ctrl-C ends a wait early, so the script waits again until docker run stops.
while :; do
  wait "$run_pid" && status=0 || status=$?
  kill -0 "$run_pid" 2>/dev/null || break
done
if [ -n "${LOOK:-}" ] && [ "$status" -eq 0 ]; then
  mkdir -p "$(dirname "$SHOT")"
  mv "$LOOK_BACK" "$SHOT"
  echo "The look's screenshot is $SHOT."
fi
exit "$status"
