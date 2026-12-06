"""The supervisor of a feature run: build features one at a time, unattended.

See `docs/agents/feature-runs.md` for the terms (feature, run, run branch, run
worktree, run record, supervisor) and `.scratch/feature-runs/spec.md` for the
design.

Each feature runs as an interactive Claude Code session in a Terminal.app
window. The supervisor reads files and git, never the screen: the run hooks
write the session's state to a state file, and the tickets' `**Status:**`
lines tell when the feature is done. The terminal port (`Terminal`) is the only
boundary to Terminal.app and Claude Code, so the tests replace it with a fake.

    make features FEATURES="slug1 slug2"    (make features2 for ~/.claude2)
    uv run python scripts/features.py start SLUG [SLUG ...] --setup 'npm ci'
"""

import argparse
import contextlib
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import time
import uuid
from collections.abc import Callable, Iterator
from datetime import datetime
from enum import StrEnum
from pathlib import Path
from typing import Protocol

INTERVAL = 300
"""Seconds between two checks."""
EXIT_WAIT = 120
"""Seconds that `end_session` waits for `ended` in all, split in two halves.

The supervisor sends `/exit`, waits half, sends `/exit` again, and waits the other half.
"""
SETTLE = 10
"""Seconds that `idle` must be old before the supervisor sends `/exit`.

The Stop hook writes `idle` before Claude Code ends the turn, and typed input that arrives
then can be lost. In run `2026-11-08-0749`, `/exit` came one second after `idle` and was lost.
"""
RESUME_WAIT = 15
"""Seconds to wait after `claude --resume` before the supervisor sees if the session still runs."""
STOP_WAIT = 10
"""Seconds to wait after SIGTERM.

`stop` waits for the supervisor to end. `end_session` waits for the session to end.
"""
SIGTERM_NOTE = "ended by SIGTERM after two /exit"
"""The text in a feature's Reason column when SIGTERM ended its session."""
DONE_LINE = re.compile(r"^\*\*Status:\*\* done\s*$", re.MULTILINE)
"""The status line of a ticket that is done."""


class Status(StrEnum):
    """The status of a run or of a feature, as the run record shows it."""

    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    STUCK = "stuck"
    STOPPED = "stopped"
    FAILED = "failed"


class RunError(Exception):
    """A run cannot start or continue. The message tells the developer why."""


class Terminal(Protocol):
    """The terminal port: open, send to, watch and close one window that runs Claude Code."""

    def open(self, cwd: Path, argv: list[str], env: dict[str, str]) -> str:
        """Open a window that runs `argv` in `cwd` with `env` added. Return the window id."""
        ...

    def send(self, window: str, text: str) -> None:
        """Type `text` into the window and submit it."""
        ...

    def is_running(self, window: str) -> bool:
        """Tell if the window's tab still runs a program (False if the window is gone)."""
        ...

    def close(self, window: str) -> None:
        """Close the window."""
        ...

    def processes(self, window: str) -> list[int]:
        """The process ids of Claude Code in the window's tab (empty if none runs)."""
        ...


class AppleScriptTerminal:
    """The terminal port on Terminal.app, through `osascript`.

    Facts from a manual test on Claude Code 2.1.319: `do script "<text>"` puts the
    text in Claude Code's input as a paste and does not submit it, so a second,
    empty `do script` sends the return. Claude Code changes the tab's title, so
    the supervisor finds a window by its id. A tab's `busy` is false once Claude
    Code has exited or crashed.
    """

    def open(self, cwd: Path, argv: list[str], env: dict[str, str]) -> str:
        line = " ".join(
            [f"cd {shlex.quote(str(cwd))} &&"]
            + [f"{name}={shlex.quote(value)}" for name, value in env.items()]
            + [shlex.join(argv), "; exit"]
        )
        # shortcut: the supervisor takes the front window just after `do script` as
        # the new window, so a window that comes to the front in between gives a
        # wrong id; if a run ever types into a wrong window, find the window by its tab.
        return osascript(
            'on run argv\ntell application "Terminal"\ndo script (item 1 of argv)\n'
            "return id of front window\nend tell\nend run",
            line,
        )

    def send(self, window: str, text: str) -> None:
        osascript(
            'on run argv\ntell application "Terminal"\n'
            "set t to selected tab of window id (item 1 of argv as integer)\n"
            'do script (item 2 of argv) in t\ndo script "" in t\nend tell\nend run',
            window,
            text,
        )

    def is_running(self, window: str) -> bool:
        try:
            busy = osascript(
                'on run argv\ntell application "Terminal"\n'
                "return busy of selected tab of window id (item 1 of argv as integer)\n"
                "end tell\nend run",
                window,
            )
        except subprocess.CalledProcessError:
            return False  # the window is gone
        return busy == "true"

    def close(self, window: str) -> None:
        osascript(
            'on run argv\ntell application "Terminal" to '
            "close window id (item 1 of argv as integer)\nend run",
            window,
        )

    def processes(self, window: str) -> list[int]:
        try:
            tty = osascript(
                'on run argv\ntell application "Terminal"\n'
                "return tty of selected tab of window id (item 1 of argv as integer)\n"
                "end tell\nend run",
                window,
            )
            listing = subprocess.run(  # noqa: S603
                ["/bin/ps", "-t", tty.removeprefix("/dev/"), "-o", "pid=,args="],
                check=True,
                capture_output=True,
                text=True,
            ).stdout
        except subprocess.CalledProcessError:
            return []  # the window or the tty is gone
        found = re.findall(r"^\s*(\d+)\s+(?:\S*/)?(?:node\s+\S*/)?claude(?:\s|$)", listing, re.M)
        return [int(pid) for pid in found]


def osascript(script: str, *args: str) -> str:
    """Run an AppleScript with `args` as its argv. Return what it prints."""
    return subprocess.run(  # noqa: S603
        ["/usr/bin/osascript", "-e", script, *args],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def notify(text: str) -> None:
    """Show a macOS notification. A notification that fails does not stop the run."""
    with contextlib.suppress(subprocess.CalledProcessError):
        osascript(
            'on run argv\ndisplay notification (item 1 of argv) with title "Feature run"\nend run',
            text,
        )


def now() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M")


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(  # noqa: S603
        ["git", "-C", str(cwd), *args],  # noqa: S607
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


# The run record ---------------------------------------------------------------

FIELDS = {
    "id": "Run",
    "status": "Status",
    "branch": "Run branch",
    "worktree": "Run worktree",
    "config": "Config folder",
    "pid": "Supervisor process",
    "started": "Started",
    "ended": "Ended",
    "reason": "Reason",
}
COLUMNS = {
    "slug": "Feature",
    "status": "Status",
    "session": "Session",
    "window": "Window",
    "started": "Started",
    "ended": "Ended",
    "reason": "Reason",
    "nudge": "Nudge commit",
    "exit_sent": "Exit sent",
}


def feature_folder(root: Path, slug: str) -> Path:
    """The feature's folder in a checkout: the main checkout or the run worktree."""
    return root / ".scratch" / slug


def runs_folder(repo: Path) -> Path:
    return repo / ".scratch" / "runs"


def record_path(repo: Path, run_id: str) -> Path:
    return runs_folder(repo) / f"{run_id}.md"


def state_path(repo: Path, run_id: str) -> Path:
    return runs_folder(repo) / f"{run_id}.state"


def hooks_path(repo: Path, run_id: str) -> Path:
    return runs_folder(repo) / f"{run_id}.hooks.json"


def run_branch(run_id: str) -> str:
    return f"integration/{run_id}"


def feature_branch(run_id: str, slug: str) -> str:
    """The branch that the feature's session makes, and that the supervisor merges."""
    return f"feature/{run_id}/{slug}"


def run_worktree(run: dict) -> Path:
    return Path(run["worktree"])


def first_not_done(run: dict) -> dict | None:
    """The feature that the run builds now or next, or None if every feature is done."""
    return next((f for f in run["features"] if f["status"] != Status.DONE), None)


def write_record(repo: Path, run: dict) -> None:
    """Write the run record: a markdown file that a person and the supervisor both read."""
    # shortcut: a `|` in a cell becomes `/`, so a reason loses its `|` characters;
    # if a reason must keep them, escape them as `\|` and read them back.
    cell = lambda value: str(value).replace("|", "/")  # noqa: E731
    lines = [f"# Feature run {run['id']}", ""]
    lines += [f"- **{label}:** {run[key]}" for key, label in FIELDS.items() if key != "id"]
    lines += ["", "## Features", ""]
    lines += ["| " + " | ".join(COLUMNS.values()) + " |", "|" + "---|" * len(COLUMNS)]
    lines += [
        "| " + " | ".join(cell(feature[key]) for key in COLUMNS) + " |"
        for feature in run["features"]
    ]
    record_path(repo, run["id"]).write_text("\n".join(lines) + "\n")


def read_record(repo: Path, run_id: str) -> dict:
    """Read the run record. Raise RunError if it is missing or its labels or rows are wrong."""
    plain_name(run_id, f"Run {run_id}")
    path = record_path(repo, run_id)
    if not path.is_file():
        raise RunError(f"Run {run_id}: there is no run record at {path}.")
    text = path.read_text()
    found = dict(re.findall(r"^- \*\*(.+?):\*\* ?(.*)$", text, re.MULTILINE))
    unknown = found.keys() - FIELDS.values()
    missing = [label for key, label in FIELDS.items() if key != "id" and label not in found]
    if unknown or missing:
        raise RunError(
            f"Run {run_id}: the run record {path} has the unknown labels {sorted(unknown)} "
            f"and does not have the labels {missing}."
        )
    run: dict = {"id": run_id, "features": []}
    run |= {key: found[label] for key, label in FIELDS.items() if key != "id"}
    for row in re.findall(r"^\| (?!Feature \|)(.*) \|$", text, re.MULTILINE):
        cells = row.split(" | ")
        if len(cells) != len(COLUMNS):
            raise RunError(f"Run {run_id}: the run record {path} has a wrong row: {row}")
        run["features"].append(dict(zip(COLUMNS, cells, strict=True)))
    return run


def plain_name(name: str, what: str) -> None:
    """Raise RunError if `name` is not a plain folder name: no `/`, not `.` or `..`."""
    if name in {"", ".", ".."} or "/" in name or "\\" in name:
        raise RunError(f"{what}: {name!r} is not a plain folder name.")


# Start --------------------------------------------------------------------------


def start(
    slugs: list[str],
    *,
    repo: Path,
    config: Path,
    setup: str,
    terminal: Terminal,
) -> str:
    """Check the features, make the run branch and worktree, and open the first session.

    Return the run id.
    """
    start_checks(repo, slugs, config)
    run_id = claim_run_id(repo)
    run = {
        "id": run_id,
        "status": Status.RUNNING,
        "branch": run_branch(run_id),
        "worktree": str(repo / ".claude" / "worktrees" / f"run-{run_id}"),
        "config": str(config),
        "pid": os.getpid(),
        "started": now(),
        "ended": "",
        "reason": "",
        "features": [
            {key: "" for key in COLUMNS} | {"slug": slug, "status": Status.PENDING}
            for slug in slugs
        ],
    }
    write_record(repo, run)
    worktree = run_worktree(run)
    try:
        git(repo, "worktree", "add", "-q", "-b", run["branch"], str(worktree), "main")
        for slug in slugs:
            shutil.copytree(feature_folder(repo, slug), feature_folder(worktree, slug))
        settings = repo / ".claude" / "settings.local.json"
        if settings.is_file():
            (worktree / ".claude").mkdir(exist_ok=True)
            shutil.copy2(settings, worktree / ".claude" / "settings.local.json")
        subprocess.run(setup, shell=True, cwd=worktree, check=True)  # noqa: S602
        write_hooks(repo, run_id)
        open_session(repo, run, run["features"][0], terminal)
    except (OSError, subprocess.CalledProcessError) as error:
        run.update(status=Status.FAILED, ended=now(), reason=reason_of(error))
        write_record(repo, run)
        raise
    return run_id


def start_checks(root: Path, slugs: list[str], config: Path) -> None:
    """Check each feature's spec and issues/ folder in `root`, and the usage-limit setting.

    Raise RunError on the first failure.
    """
    for slug in slugs:
        plain_name(slug, f"Feature {slug}")
        feature = feature_folder(root, slug)
        if not (feature / "spec.md").is_file():
            raise RunError(f"Feature {slug}: there is no spec at {feature / 'spec.md'}.")
        if not (feature / "issues").is_dir():
            raise RunError(f"Feature {slug}: there is no issues/ folder in {feature}.")
    subscription = config / "settings.json"
    if (
        subscription.is_file()
        and json.loads(subscription.read_text()).get("autoContinueAtUsageLimit") is False
    ):
        raise RunError(
            f"autoContinueAtUsageLimit is false in {subscription}, so a usage limit would stop "
            "the run for good. Set it to true."
        )


def claim_run_id(repo: Path) -> str:
    """Take the run id: the start time, with `-2`, `-3`... if a run started in the same minute.

    The empty run record claims the id: an exclusive create fails for the second of two
    runs that start at the same time (one on each subscription).
    """
    runs_folder(repo).mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d-%H%M")
    # shortcut: at most 99 runs can start in one minute; if more must start, add
    # seconds to the stamp.
    for n in range(1, 100):
        run_id = stamp if n == 1 else f"{stamp}-{n}"
        try:
            record_path(repo, run_id).open("x").close()
        except FileExistsError:
            continue
        return run_id
    raise RunError(f"Runs {stamp} to {stamp}-99 already exist.")


def write_hooks(repo: Path, run_id: str) -> None:
    """Write the run hooks: a settings file, given only to run sessions, that writes the state."""
    state = shlex.quote(str(state_path(repo, run_id)))

    def writes(word: str) -> list[dict]:
        command = f'echo "{word} $(date +%Y-%m-%dT%H:%M:%S)" > {state}'
        return [{"hooks": [{"type": "command", "command": command}]}]

    hooks = {
        "UserPromptSubmit": writes("busy"),
        "PreToolUse": [{"matcher": "*", **writes("busy")[0]}],
        "Stop": writes("idle"),
        "SessionEnd": writes("ended"),
    }
    hooks_path(repo, run_id).write_text(json.dumps({"hooks": hooks}, indent=2) + "\n")


def first_prompt(run: dict, slug: str) -> str:
    spec = feature_folder(run_worktree(run), slug) / "spec.md"
    return (
        f"/implement-spec {spec} "
        f"Create the integration branch with the name `{feature_branch(run['id'], slug)}` "
        f"from `{run['branch']}`. Do not merge it into `{run['branch']}`: "
        "the supervisor of this run merges it."
    )


def open_claude_window(
    repo: Path, run: dict, terminal: Terminal, session: list[str], *prompt: str
) -> str:
    """Open a window that runs Claude Code with the run hooks in the run worktree."""
    state_path(repo, run["id"]).unlink(missing_ok=True)
    hooks = ["--settings", str(hooks_path(repo, run["id"])), "--permission-mode", "auto"]
    argv = ["claude", *session, *hooks, *prompt]
    return terminal.open(run_worktree(run), argv, {"CLAUDE_CONFIG_DIR": run["config"]})


def open_session(repo: Path, run: dict, feature: dict, terminal: Terminal) -> None:
    """Open a new Claude Code session for the feature with the first prompt."""
    session = str(uuid.uuid4())
    window = open_claude_window(
        repo, run, terminal, ["--session-id", session], first_prompt(run, feature["slug"])
    )
    feature.update(status=Status.RUNNING, session=session, window=window, exit_sent="", nudge="")
    feature["started"] = feature["started"] or now()
    write_record(repo, run)


def resume_session(
    repo: Path, run: dict, feature: dict, terminal: Terminal, resume_wait: float
) -> None:
    """Open the feature's session again with `claude --resume`, and type `continue`.

    If the resumed session ends at once, open a new session with the first prompt:
    `implement-spec` continues from the tickets' status lines.
    """
    window = open_claude_window(repo, run, terminal, ["--resume", feature["session"]])
    time.sleep(resume_wait)
    if not terminal.is_running(window):
        open_session(repo, run, feature, terminal)
        return
    terminal.send(window, "continue")
    feature.update(status=Status.RUNNING, window=window, exit_sent="", nudge="")
    write_record(repo, run)


# Check --------------------------------------------------------------------------


def check(
    run_id: str,
    *,
    repo: Path,
    terminal: Terminal,
    notify: Callable[[str], None] = notify,
    exit_wait: float = EXIT_WAIT,
    resume_wait: float = RESUME_WAIT,
    stop_wait: float = STOP_WAIT,
    settle: float = SETTLE,
) -> None:
    """Check the running feature once, and act on what the state file and the tickets say.

    If a step fails, mark the run failed, write the reason, notify, and raise the error.
    """
    run = read_record(repo, run_id)
    feature = next((f for f in run["features"] if f["status"] == Status.RUNNING), None)
    if feature is None:
        return
    with failing(repo, run, feature, notify):
        if not feature["exit_sent"] and not terminal.is_running(feature["window"]):
            # The session crashed or a person closed its window.
            resume_session(repo, run, feature, terminal, resume_wait)
            return
        if read_state(repo, run_id) != "idle":
            return
        if not tickets_done(run, feature["slug"]):
            nudge(repo, run, feature, terminal, notify)
            return
        if (age := state_age(repo, run_id)) is None:
            return  # the hook is writing the state file: not settled
        if age < settle:
            time.sleep(min(settle - age, settle))  # a negative age (clock went back) caps at settle
            age = state_age(repo, run_id)
            if read_state(repo, run_id) != "idle" or age is None or age < settle:
                return
        end_finished_session(repo, run, feature, terminal, exit_wait, stop_wait)
        finish(repo, run, feature, terminal, notify)


def end_finished_session(
    repo: Path, run: dict, feature: dict, terminal: Terminal, exit_wait: float, stop_wait: float
) -> None:
    """End the session with `end_session`, and note in the feature's Reason if SIGTERM did it."""
    if end_session(repo, run, feature, terminal, exit_wait=exit_wait, stop_wait=stop_wait):
        feature["reason"] = f"{now()}: {SIGTERM_NOTE}"


def end_session(
    repo: Path,
    run: dict,
    feature: dict,
    terminal: Terminal,
    *,
    exit_wait: float,
    stop_wait: float,
) -> bool:
    """End the finished session of a feature. Return True if SIGTERM was necessary.

    Send /exit and wait half of `exit_wait`. If the session still runs, send /exit once
    more and wait the other half. If it still runs, send SIGTERM to Claude Code in the
    window and wait `stop_wait`. If it still runs, raise a RunError.

    The /exit is sent twice because typed input can be lost while Claude Code closes a
    turn: the Stop hook writes `idle` before the turn ends (run `2026-11-08-0749`).
    "Exit sent" keeps the time of the first /exit. If it is set already (`resume` after a
    failure), the first /exit was sent before: send only one /exit and wait half.
    """
    window = feature["window"]
    sends = 1 if feature["exit_sent"] else 2
    feature["exit_sent"] = feature["exit_sent"] or now()
    for _ in range(sends):
        terminal.send(window, "/exit")
        if wait_for_end(repo, run["id"], window, terminal, exit_wait / 2):
            return False
    sigterm(terminal.processes(window))
    if wait_for_end(repo, run["id"], window, terminal, stop_wait):
        return True
    raise RunError(
        f"Run {run['id']}: the session of {feature['slug']} did not end after /exit and SIGTERM."
    )


def sigterm(pids: list[int]) -> None:
    """Send SIGTERM to each process, except this one."""
    for pid in pids:
        if pid != os.getpid():  # never stop the supervisor or the stop command itself
            with contextlib.suppress(ProcessLookupError):
                os.kill(pid, signal.SIGTERM)


def wait_for_end(repo: Path, run_id: str, window: str, terminal: Terminal, wait: float) -> bool:
    """Wait up to `wait` seconds for the state `ended` or for the window to stop running."""
    deadline = time.monotonic() + wait
    while read_state(repo, run_id) != "ended" and terminal.is_running(window):
        if time.monotonic() > deadline:
            return False
        time.sleep(0.1)
    return True


@contextlib.contextmanager
def failing(repo: Path, run: dict, feature: dict, notify: Callable[[str], None]) -> Iterator[None]:
    """On a RunError or a git error: mark the run failed, write the reason, notify, and raise."""
    try:
        yield
    except (RunError, subprocess.CalledProcessError) as error:
        reason = reason_of(error)
        run.update(status=Status.FAILED, ended=now(), reason=reason)
        feature["reason"] = reason
        write_record(repo, run)
        notify(f"Run {run['id']} failed at {feature['slug']}. See the run record.")
        raise


def error_text(error: Exception) -> str:
    """The error's text on one line: the command's stderr if it has one."""
    return " ".join((getattr(error, "stderr", None) or str(error)).split())


def reason_of(error: Exception) -> str:
    """The time and the error's text, for a Reason in the run record."""
    return f"{now()}: {error_text(error)}"


def finish(
    repo: Path, run: dict, feature: dict, terminal: Terminal, notify: Callable[[str], None]
) -> None:
    """Merge a feature whose session ended, and start the next feature or end the run."""
    merge(repo, run, feature["slug"])
    feature.update(status=Status.DONE, ended=now())
    following = next((f for f in run["features"] if f["status"] == Status.PENDING), None)
    if following is not None:
        open_session(repo, run, following, terminal)
        return
    run.update(status=Status.DONE, ended=now())
    write_record(repo, run)
    notify(f"Run {run['id']} is done. Test {run['branch']}.")
    print(summary(run))


def newest_commit(run: dict, slug: str) -> str:
    """The newest commit on the feature branch, or "none" before the session makes the branch."""
    try:
        return git(run_worktree(run), "rev-parse", feature_branch(run["id"], slug))
    except subprocess.CalledProcessError:
        return "none"


def nudge(
    repo: Path, run: dict, feature: dict, terminal: Terminal, notify: Callable[[str], None]
) -> None:
    """Idle and not done: type `continue` once; with no new commit since, mark the feature stuck.

    The record column "Nudge commit" holds the newest commit when the nudge was sent.
    """
    commit = newest_commit(run, feature["slug"])
    if not feature["nudge"]:
        terminal.send(feature["window"], "continue")
        feature["nudge"] = commit
    elif feature["nudge"] == commit:
        feature["status"] = Status.STUCK
        feature["reason"] = f"{now()}: no new commit after the nudge"
        notify(f"Feature {feature['slug']} is stuck. Run {run['id']} waits for you.")
    else:
        feature["nudge"] = ""  # progress: a later idle period gets its own nudge
    write_record(repo, run)


def state_fields(repo: Path, run_id: str) -> list[str]:
    """The words of the state line: the state, then its time stamp. Empty if there is no line.

    The hook truncates the file before it writes, so the file can be missing or empty.
    """
    path = state_path(repo, run_id)
    return path.read_text().split() if path.is_file() else []


def read_state(repo: Path, run_id: str) -> str:
    """The session's last state from the run hooks: busy, idle, ended, or "" before any hook."""
    return next(iter(state_fields(repo, run_id)), "")


def state_age(repo: Path, run_id: str) -> float | None:
    """Seconds since the run hooks wrote the last state, or None if the line is not whole."""
    fields = state_fields(repo, run_id)
    try:
        return (datetime.now() - datetime.fromisoformat(fields[1])).total_seconds()
    except IndexError, ValueError:
        return None


def tickets_done(run: dict, slug: str) -> bool:
    tickets = sorted((feature_folder(run_worktree(run), slug) / "issues").glob("*.md"))
    return bool(tickets) and all(DONE_LINE.search(ticket.read_text()) for ticket in tickets)


def merge(repo: Path, run: dict, slug: str) -> None:
    """Merge the feature branch into the run branch, and copy the feature folder back."""
    worktree = run_worktree(run)
    folder = feature_folder(worktree, slug)
    title = (folder / "spec.md").read_text().partition("\n")[0].lstrip("# ").strip()
    git(worktree, "checkout", "-q", run["branch"])
    git(
        worktree,
        "merge",
        "-q",
        "--no-ff",
        feature_branch(run["id"], slug),
        "-m",
        f"Merge {slug}: {title}",
    )
    shutil.copytree(folder, feature_folder(repo, slug), dirs_exist_ok=True)
    remove_merged_worktrees(worktree, run["branch"])


def remove_merged_worktrees(worktree: Path, branch: str) -> None:
    """Remove the implementer worktrees inside the run worktree whose branches are merged."""
    merged = set(git(worktree, "branch", "--merged", branch, "--format=%(refname)").split())
    inside = worktree.resolve()
    for entry in git(worktree, "worktree", "list", "--porcelain").split("\n\n"):
        fields = dict(line.partition(" ")[::2] for line in entry.splitlines())
        path = Path(fields["worktree"])
        if path != inside and path.is_relative_to(inside) and fields.get("branch") in merged:
            # --force: an implementer worktree keeps untracked files (node_modules).
            git(worktree, "worktree", "remove", "--force", str(path))
    git(worktree, "worktree", "prune")


def summary(run: dict) -> str:
    lines = [f"Run {run['id']}: {run['status']}. Run branch: {run['branch']}."]
    lines += [
        f"  {f['slug']}: {f['status']}, {f['started']} to {f['ended']}" for f in run["features"]
    ]
    return "\n".join(lines)


# Resume -------------------------------------------------------------------------


def newest_run(repo: Path) -> str:
    """The id of the newest run: run ids are start times, so the last name sorts last.

    Skip an empty record: a start claimed the id and did not write the record yet.
    """
    records = sorted(path for path in runs_folder(repo).glob("*.md") if path.stat().st_size)
    if not records:
        raise RunError(f"There is no run record in {runs_folder(repo)}.")
    return records[-1].stem


def resume(
    run_id: str | None,
    *,
    repo: Path,
    terminal: Terminal,
    resume_wait: float = RESUME_WAIT,
    exit_wait: float = EXIT_WAIT,
    stop_wait: float = STOP_WAIT,
    notify: Callable[[str], None] = notify,
) -> str:
    """Continue a run after any stop: the named run, or the newest run. Return the run id.

    Do the start checks again in the run worktree, and notify if one fails. Merge a
    feature again if its session ended by `/exit` and the merge failed. End that session
    first if its window still runs (see `end_session`). Else reconnect
    to a window that still runs Claude Code, resume a session that is gone, or start
    a new session if the old one cannot resume. Refuse a run whose start failed.
    """
    run_id = run_id or newest_run(repo)
    run = read_record(repo, run_id)
    if supervisor_runs(run):
        raise RunError(f"Run {run_id}: a supervisor still runs (process {run['pid']}).")
    if not any(f["session"] for f in run["features"]):
        raise RunError(f"Run {run_id} did not start: {run['reason']}. Start a new run.")
    feature = first_not_done(run)
    if feature is None:
        raise RunError(f"Run {run_id}: every feature is done.")
    try:
        start_checks(run_worktree(run), [f["slug"] for f in run["features"]], Path(run["config"]))
    except RunError as error:
        notify(f"Run {run_id} cannot continue: {error}")
        raise
    run.update(status=Status.RUNNING, pid=os.getpid(), ended="")
    if feature["exit_sent"] and tickets_done(run, feature["slug"]):
        # /exit was sent, and a later step failed: do the merge again. If the window still
        # runs, end the old session first, so that its SessionEnd hook cannot write `ended`
        # into the state file of the next session.
        with failing(repo, run, feature, notify):
            if terminal.is_running(feature["window"]):
                end_finished_session(repo, run, feature, terminal, exit_wait, stop_wait)
            finish(repo, run, feature, terminal, notify)
    elif feature["status"] == Status.PENDING:
        open_session(repo, run, feature, terminal)
    elif feature["window"] and terminal.is_running(feature["window"]):
        feature.update(status=Status.RUNNING, nudge="")
        write_record(repo, run)
    else:
        resume_session(repo, run, feature, terminal, resume_wait)
    return run_id


# Clean --------------------------------------------------------------------------


def supervisor_runs(run: dict) -> bool:
    try:
        os.kill(int(run["pid"]), 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True  # the process exists and belongs to another user
    return True


def clean(run_id: str | None, *, repo: Path) -> str:
    """Remove the run worktree and the worktrees inside it. Keep the run branch.

    Clean the named run, or the newest run. Return the run id.
    """
    run_id = run_id or newest_run(repo)
    run = read_record(repo, run_id)
    if supervisor_runs(run):
        raise RunError(
            f"Run {run_id}: the supervisor still runs (process {run['pid']}). Stop it first."
        )
    worktree = run_worktree(run)
    listed = [
        Path(line.removeprefix("worktree "))
        for line in git(repo, "worktree", "list", "--porcelain").splitlines()
        if line.startswith("worktree ")
    ]
    inside = [path for path in listed if path.is_relative_to(worktree)]
    for path in sorted(inside, key=lambda p: len(p.parts), reverse=True):
        git(repo, "worktree", "remove", "--force", str(path))
    shutil.rmtree(worktree, ignore_errors=True)
    git(repo, "worktree", "prune")
    return run_id


# Stop ---------------------------------------------------------------------------


def stop(
    run_id: str | None, *, repo: Path, terminal: Terminal, stop_wait: float = STOP_WAIT
) -> str:
    """Stop a run cleanly: the named run, or the newest run. Return the run id.

    Send SIGTERM to Claude Code in the run window and to the supervisor, then write
    `stopped`, "stopped by you" and the time in the run record. `resume` continues it.
    """
    run_id = run_id or newest_run(repo)
    run = read_record(repo, run_id)
    feature = first_not_done(run)
    pids = terminal.processes(feature["window"]) if feature and feature["window"] else []
    if supervisor_runs(run):
        pids.append(int(run["pid"]))
    sigterm(pids)
    # The supervisor can write the record as it ends: write the record after it.
    deadline = time.monotonic() + stop_wait
    signalled = int(run["pid"]) in pids and int(run["pid"]) != os.getpid()
    while signalled and supervisor_runs(run) and time.monotonic() < deadline:
        time.sleep(0.1)
    stamp = now()
    run.update(status=Status.STOPPED, ended=stamp)
    if feature is not None:
        feature.update(status=Status.STOPPED, reason=f"{stamp}: stopped by you")
    write_record(repo, run)
    return run_id


# Command line -------------------------------------------------------------------


def supervise(
    run_id: str,
    *,
    repo: Path,
    terminal: Terminal,
    interval: float,
    notify: Callable[[str], None] = notify,
) -> None:
    """Check the run every `interval` seconds until it is done or no feature runs.

    A stuck feature ends the loop, so that `resume` can start a new supervisor.
    """
    while True:
        check(run_id, repo=repo, terminal=terminal, notify=notify)
        run = read_record(repo, run_id)
        if run["status"] != Status.RUNNING:
            return
        if all(f["status"] != Status.RUNNING for f in run["features"]):
            print(f"Run {run_id} waits for you. See the run record.", file=sys.stderr)
            return
        time.sleep(interval)


def main_checkout() -> Path:
    """The main checkout of the repo that holds the current folder."""
    common = git(Path.cwd(), "rev-parse", "--path-format=absolute", "--git-common-dir")
    return Path(common).parent


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.partition("\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    start_parser = commands.add_parser("start", help="start a run over features, in order")
    start_parser.add_argument(
        "slugs", nargs="+", metavar="slug", help="a feature: the folder .scratch/<slug>/"
    )
    start_parser.add_argument(
        "--setup", required=True, help="the command that prepares the worktree"
    )
    start_parser.add_argument(
        "--interval", type=float, default=INTERVAL, help="seconds between checks"
    )
    resume_parser = commands.add_parser("resume", help="continue a run after any stop")
    resume_parser.add_argument("run", nargs="?", help="the run id (default: the newest run)")
    resume_parser.add_argument(
        "--interval", type=float, default=INTERVAL, help="seconds between checks"
    )
    clean_parser = commands.add_parser("clean", help="remove the run worktree, keep the run branch")
    clean_parser.add_argument("run", nargs="?", help="the run id (default: the newest run)")
    stop_parser = commands.add_parser("stop", help="stop a run cleanly")
    stop_parser.add_argument("run", nargs="?", help="the run id (default: the newest run)")
    args = parser.parse_args(argv)
    if args.command == "start" and not os.environ.get("CLAUDE_CONFIG_DIR"):
        print("Set CLAUDE_CONFIG_DIR to the subscription's Claude folder.", file=sys.stderr)
        return 2
    try:
        return run_command(args)
    except (RunError, subprocess.CalledProcessError) as error:
        print(error_text(error), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("The supervisor stopped. The session goes on.", file=sys.stderr)
        return 130


def run_command(args: argparse.Namespace) -> int:
    """Do the command. `main` handles the errors."""
    repo = main_checkout()
    terminal = AppleScriptTerminal()
    if args.command == "stop":
        run_id = stop(args.run, repo=repo, terminal=terminal)
        print(f"Run {run_id} stopped by you. Continue it with: make features-resume RUN={run_id}")
        return 0
    if args.command == "clean":
        clean(args.run, repo=repo)
        return 0
    if args.command == "resume":
        run_id = resume(args.run, repo=repo, terminal=terminal, notify=notify)
        begun = "continues"
    else:
        config = Path(os.environ["CLAUDE_CONFIG_DIR"])
        run_id = start(args.slugs, repo=repo, config=config, setup=args.setup, terminal=terminal)
        begun = "started"
    print(f"Run {run_id} {begun}. Run record: {record_path(repo, run_id)}")
    supervise(run_id, repo=repo, terminal=terminal, interval=args.interval, notify=notify)
    return 0


if __name__ == "__main__":
    sys.exit(main())
