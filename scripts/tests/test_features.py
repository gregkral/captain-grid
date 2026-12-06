"""The supervisor of a feature run, through its public commands, with a fake terminal.

The fake terminal plays Claude Code. Everything else is real: a temporary git
repo, the run branch, the run worktree, the merges and the run record.
"""

import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

import features
from features import git


class FakeClaude:
    """The terminal port, played by a fake Claude Code that runs the real run hooks."""

    def __init__(self) -> None:
        self.sessions: dict[str, dict] = {}
        self.sent: list[tuple[str, str]] = []
        self.resumable = True
        self.lost_exits = 0  # the next N /exit are recorded as sent, but Claude Code drops them
        self.ignores_exit = False  # /exit does nothing; only SIGTERM ends the session

    def open(self, cwd: Path, argv: list[str], env: dict[str, str]) -> str:
        window = f"w{len(self.sessions) + 1}"
        args = argv[argv.index("claude") + 1 :]
        session = {
            "cwd": cwd,
            "argv": argv,
            "env": env,
            "hooks": json.loads(Path(args[args.index("--settings") + 1]).read_text())["hooks"],
            "running": True,
        }
        self.sessions[window] = session
        if "--resume" in args:
            session["id"] = args[args.index("--resume") + 1]
            earlier = [
                s for s in self.sessions.values() if s.get("prompt") and s["id"] == session["id"]
            ]
            if not (self.resumable and earlier):
                session["running"] = False  # the resumed session ends at once
                self.hook(window, "SessionEnd")
            else:
                session["prompt"] = earlier[0]["prompt"]
            return window
        session["id"] = args[args.index("--session-id") + 1]
        session["prompt"] = args[-1]
        self.hook(window, "UserPromptSubmit")
        return window

    def crash(self, window: str) -> None:
        """Claude Code exits without /exit from the supervisor: the tab runs no program."""
        self.sessions[window]["running"] = False

    def send(self, window: str, text: str) -> None:
        self.sent.append((window, text))
        if text == "/exit":
            if self.lost_exits or self.ignores_exit:
                self.lost_exits = max(0, self.lost_exits - 1)
                return
            self.hook(window, "SessionEnd")
            self.sessions[window]["running"] = False
        else:
            self.hook(window, "UserPromptSubmit")

    def is_running(self, window: str) -> bool:
        process = self.sessions[window].get("process")
        if process is not None and process.poll() is not None:
            self.sessions[window]["running"] = False  # SIGTERM ended the program
        return self.sessions[window]["running"]

    def processes(self, window: str) -> list[int]:
        process = self.sessions[window].get("process")
        return [process.pid] if process is not None and process.poll() is None else []

    def close(self, window: str) -> None:
        self.sessions[window]["running"] = False

    def hook(self, window: str, event: str) -> None:
        """Run the commands the session's settings file gives for one hook event."""
        for group in self.sessions[window]["hooks"][event]:
            for hook in group["hooks"]:
                subprocess.run(hook["command"], shell=True, check=True)

    def build(self, window: str, *, finish: bool = True) -> None:
        """Do what /implement-spec does: commit on the feature branch, mark the tickets done."""
        session = self.sessions[window]
        cwd = session["cwd"]
        branch = re.search(r"`(feature/[^`]+)`", session["prompt"])
        base = re.search(r"from `(integration/[^`]+)`", session["prompt"])
        assert branch and base
        git(cwd, "checkout", "-q", "-b", branch[1], base[1])
        self.hook(window, "PreToolUse")
        slug = branch[1].rsplit("/", 1)[1]
        (cwd / f"{slug}.txt").write_text(f"{slug}\n")
        git(cwd, "add", f"{slug}.txt")
        git(cwd, "commit", "-q", "-m", f"build {slug}")
        for ticket in (cwd / ".scratch" / slug / "issues").glob("*.md"):
            if finish:
                ticket.write_text(
                    ticket.read_text().replace("**Status:** ready", "**Status:** done")
                )


def make_feature(repo: Path, slug: str, tickets: int = 2) -> None:
    folder = repo / ".scratch" / slug
    (folder / "issues").mkdir(parents=True)
    (folder / "spec.md").write_text(f"# The {slug} feature\n")
    for n in range(1, tickets + 1):
        (folder / "issues" / f"0{n}-part.md").write_text(f"# 0{n}\n\n**Status:** ready\n")


def state(repo: Path, run: str) -> str:
    return (repo / ".scratch" / "runs" / f"{run}.state").read_text().split()[0]


def record(repo: Path, run: str) -> str:
    return (repo / ".scratch" / "runs" / f"{run}.md").read_text()


@pytest.fixture
def claude() -> FakeClaude:
    return FakeClaude()


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    repo = tmp_path / "repo"
    repo.mkdir()
    git(repo, "init", "-q", "-b", "main")
    git(repo, "config", "user.name", "Test")
    git(repo, "config", "user.email", "test@example.com")
    (repo / ".gitignore").write_text(".scratch/\n.claude/settings.local.json\n.claude/worktrees/\n")
    (repo / "README.md").write_text("hello\n")
    git(repo, "add", ".")
    git(repo, "commit", "-q", "-m", "first")
    return repo


@pytest.mark.parametrize(
    ("slug", "message"),
    [
        ("nospec", r"nospec: there is no spec"),
        ("noissues", r"noissues: there is no issues/ folder"),
        ("missing", r"missing: there is no spec"),
    ],
)
def test_a_feature_that_is_not_ready_stops_the_start_before_any_change(
    repo: Path, slug: str, message: str
) -> None:
    make_feature(repo, "nospec")
    (repo / ".scratch" / "nospec" / "spec.md").unlink()
    make_feature(repo, "noissues")
    shutil.rmtree(repo / ".scratch" / "noissues" / "issues")

    with pytest.raises(features.RunError, match=message):
        features.start(
            [slug], repo=repo, config=repo / "config", setup="true", terminal=FakeClaude()
        )

    assert git(repo, "branch", "--list", "integration/*") == ""
    assert not (repo / ".claude" / "worktrees").exists()
    assert not (repo / ".scratch" / "runs").exists()


def test_start_makes_the_run_branch_and_worktree_and_opens_the_session(
    repo: Path, claude: FakeClaude
) -> None:
    make_feature(repo, "alpha")
    (repo / ".claude").mkdir()
    (repo / ".claude" / "settings.local.json").write_text('{"permissions": {}}')
    config = repo / "config"

    run = features.start(
        ["alpha"], repo=repo, config=config, setup="touch setup-ran", terminal=claude
    )

    assert re.fullmatch(r"\d{4}-\d\d-\d\d-\d{4}", run)
    worktree = repo / ".claude" / "worktrees" / f"run-{run}"
    assert git(worktree, "branch", "--show-current") == features.run_branch(run)
    assert git(repo, "rev-parse", features.run_branch(run)) == git(repo, "rev-parse", "main")
    assert (worktree / ".scratch" / "alpha" / "spec.md").is_file()
    assert (worktree / ".claude" / "settings.local.json").read_text() == '{"permissions": {}}'
    assert (worktree / "setup-ran").is_file()

    [(window, session)] = claude.sessions.items()
    assert session["cwd"] == worktree
    assert session["env"] == {"CLAUDE_CONFIG_DIR": str(config)}
    assert session["argv"][session["argv"].index("--permission-mode") + 1] == "auto"
    assert "--model" not in session["argv"]
    assert session["prompt"].startswith(
        f"/implement-spec {worktree / '.scratch' / 'alpha' / 'spec.md'}"
    )
    assert f"`feature/{run}/alpha` from `integration/{run}`" in session["prompt"]
    assert f"Do not merge it into `integration/{run}`" in session["prompt"]

    assert re.fullmatch(
        r"busy \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\n",
        (repo / ".scratch" / "runs" / f"{run}.state").read_text(),
    )
    text = record(repo, run)
    assert features.run_branch(run) in text
    assert str(config) in text
    assert re.search(rf"\| alpha \| running \| {session['id']} \| {window} \| \d", text)


def start_alpha(repo: Path, claude: FakeClaude) -> tuple[str, str]:
    make_feature(repo, "alpha")
    run = features.start(
        ["alpha"], repo=repo, config=repo / "config", setup="true", terminal=claude
    )
    return run, next(iter(claude.sessions))


def check(
    repo: Path,
    run: str,
    claude: FakeClaude,
    notes: list[str],
    stop_wait: float = 0,
    settle: float = 0,
) -> None:
    features.check(
        run,
        repo=repo,
        terminal=claude,
        notify=notes.append,
        exit_wait=0,
        resume_wait=0,
        stop_wait=stop_wait,
        settle=settle,
    )


def test_a_busy_session_is_left_alone(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    notes: list[str] = []

    check(repo, run, claude, notes)

    assert claude.sent == []
    assert claude.is_running(window)
    assert "| alpha | running |" in record(repo, run)
    assert notes == []


def test_an_idle_session_with_every_ticket_done_merges_the_feature_and_ends_the_run(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")
    assert state(repo, run) == "idle"
    notes: list[str] = []

    check(repo, run, claude, notes)

    assert claude.sent == [(window, "/exit")]
    assert state(repo, run) == "ended"
    branch = features.run_branch(run)
    assert git(repo, "log", "-1", "--format=%s", branch) == "Merge alpha: The alpha feature"
    assert git(repo, "show", f"{branch}:alpha.txt") == "alpha"
    assert git(repo, "rev-parse", f"{branch}^2") == git(
        repo, "rev-parse", features.feature_branch(run, "alpha")
    )
    assert git(repo, "branch", "--show-current") == "main"
    for ticket in (repo / ".scratch" / "alpha" / "issues").glob("*.md"):
        assert "**Status:** done" in ticket.read_text()
    text = record(repo, run)
    assert "- **Status:** done" in text
    assert re.search(
        r"\| alpha \| done \| \S+ \| w1 \| \d{4}-\S+ \d\d:\d\d \| \d{4}-\S+ \d\d:\d\d \|", text
    )
    assert re.search(r"- \*\*Ended:\*\* \d{4}", text)
    assert len(notes) == 1
    assert run in notes[0]


def test_a_merge_that_fails_writes_its_reason_in_the_run_record(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    worktree = repo / ".claude" / "worktrees" / f"run-{run}"
    for ticket in (worktree / ".scratch" / "alpha" / "issues").glob("*.md"):
        ticket.write_text("**Status:** done\n")
    claude.hook(window, "Stop")
    notes: list[str] = []

    with pytest.raises(subprocess.CalledProcessError):
        check(repo, run, claude, notes)

    text = record(repo, run)
    assert re.search(rf"\| alpha \| running \|.*\| \d{{4}}-.*feature/{run}/alpha", text)
    assert "- **Status:** failed\n" in text
    assert re.search(rf"- \*\*Reason:\*\* \d{{4}}-.*feature/{run}/alpha", text)
    assert len(notes) == 1
    assert run in notes[0]


def test_a_session_that_does_not_end_after_exit_fails_the_run(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")
    monkeypatch.setattr(claude, "send", lambda window, text: claude.sent.append((window, text)))
    notes: list[str] = []

    with pytest.raises(features.RunError, match="did not end after /exit and SIGTERM"):
        check(repo, run, claude, notes)

    text = record(repo, run)
    assert "- **Status:** failed\n" in text
    assert "did not end after /exit and SIGTERM." in text
    assert claude.sent.count((window, "/exit")) == 2
    assert len(notes) == 1


def test_a_young_idle_that_becomes_busy_during_the_settle_wait_gets_no_exit(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")
    slept: list[float] = []

    def sleep(seconds: float) -> None:
        slept.append(seconds)
        claude.hook(window, "UserPromptSubmit")  # the session works again

    monkeypatch.setattr(features.time, "sleep", sleep)
    notes: list[str] = []

    check(repo, run, claude, notes, settle=60)

    assert len(slept) == 1
    assert 50 < slept[0] <= 60
    assert claude.sent == []
    assert claude.is_running(window)
    assert "| alpha | running |" in record(repo, run)
    assert notes == []


def test_an_idle_that_is_busy_and_idle_again_during_the_settle_wait_gets_no_exit(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")

    def sleep(seconds: float) -> None:
        claude.hook(window, "UserPromptSubmit")
        claude.hook(window, "Stop")  # idle again, but young

    monkeypatch.setattr(features.time, "sleep", sleep)

    check(repo, run, claude, [], settle=60)

    assert claude.sent == []
    assert claude.is_running(window)


def test_the_settle_wait_is_never_longer_than_settle(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    (repo / ".scratch" / "runs" / f"{run}.state").write_text("idle 2999-01-01T00:00:00\n")
    slept: list[float] = []
    monkeypatch.setattr(features.time, "sleep", slept.append)

    check(repo, run, claude, [], settle=60)

    assert slept == [60]  # the clock went back: the age is negative
    assert claude.sent == []


@pytest.mark.parametrize("content", ["", "idle", "idle 2026-11-0"])
def test_an_empty_or_partial_state_line_is_not_settled(
    repo: Path, claude: FakeClaude, content: str
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    (repo / ".scratch" / "runs" / f"{run}.state").write_text(content)

    check(repo, run, claude, [], settle=60)

    assert claude.sent == []
    assert "| alpha | running |" in record(repo, run)


def test_an_idle_older_than_settle_gets_exit_at_once(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")
    (repo / ".scratch" / "runs" / f"{run}.state").write_text("idle 2000-01-01T00:00:00\n")
    monkeypatch.setattr(features.time, "sleep", lambda _: pytest.fail("slept"))

    check(repo, run, claude, [], settle=60)

    assert claude.sent == [(window, "/exit")]
    assert "| alpha | done |" in record(repo, run)


def finished_pair(repo: Path, claude: FakeClaude) -> tuple[str, str]:
    """A run of alpha and beta; alpha is built and idle. Return the run id and alpha's window."""
    make_feature(repo, "alpha")
    make_feature(repo, "beta")
    run = features.start(
        ["alpha", "beta"], repo=repo, config=repo / "config", setup="true", terminal=claude
    )
    window = next(iter(claude.sessions))
    claude.build(window)
    claude.hook(window, "Stop")
    return run, window


def test_a_lost_first_exit_gets_a_second_exit(repo: Path, claude: FakeClaude) -> None:
    run, window = finished_pair(repo, claude)
    claude.lost_exits = 1
    notes: list[str] = []

    check(repo, run, claude, notes)

    assert claude.sent == [(window, "/exit")] * 2
    text = record(repo, run)
    assert "| alpha | done |" in text
    assert "| beta | running |" in text
    assert "SIGTERM" not in text
    assert notes == []


def test_a_session_that_survives_sigterm_fails_the_run(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")
    claude.ignores_exit = True
    code = (
        "import signal, time; signal.signal(signal.SIGTERM, signal.SIG_IGN); "
        "print(1, flush=True); time.sleep(60)"
    )
    session = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE)
    claude.sessions[window]["process"] = session
    try:
        assert session.stdout is not None
        session.stdout.readline()  # the child ignores SIGTERM from now on
        with pytest.raises(features.RunError, match="did not end after /exit and SIGTERM"):
            check(repo, run, claude, [], stop_wait=0.3)
        assert session.poll() is None
    finally:
        session.kill()
        session.wait()
        session.stdout.close()


def test_the_supervisor_never_signals_itself(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")
    claude.ignores_exit = True
    monkeypatch.setattr(claude, "processes", lambda _: [os.getpid()])
    killed: list[int] = []
    monkeypatch.setattr(features.os, "kill", lambda pid, sig: killed.append(pid))

    with pytest.raises(features.RunError):
        check(repo, run, claude, [])

    assert killed == []


def test_a_session_that_ignores_exit_is_stopped_by_sigterm(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window)
    claude.hook(window, "Stop")
    claude.ignores_exit = True
    session = subprocess.Popen(["sleep", "60"])
    claude.sessions[window]["process"] = session
    notes: list[str] = []

    check(repo, run, claude, notes, stop_wait=5)

    assert session.wait(timeout=5) == -signal.SIGTERM
    assert claude.sent == [(window, "/exit")] * 2
    text = record(repo, run)
    assert re.search(r"\| alpha \| done \|.*: ended by SIGTERM after two /exit", text)
    assert git(repo, "show", f"{features.run_branch(run)}:alpha.txt") == "alpha"
    assert len(notes) == 1  # only "the run is done"
    assert "is done" in notes[0]


def commit_on_feature_branch(repo: Path, run: str, name: str) -> None:
    worktree = repo / ".claude" / "worktrees" / f"run-{run}"
    (worktree / name).write_text(name)
    git(worktree, "add", name)
    git(worktree, "commit", "-q", "-m", name)


def test_an_idle_session_that_is_not_done_gets_one_continue(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window, finish=False)
    claude.hook(window, "Stop")
    notes: list[str] = []

    check(repo, run, claude, notes)

    assert claude.sent == [(window, "continue")]
    assert git(repo, "rev-parse", features.feature_branch(run, "alpha")) in record(repo, run)
    assert "| alpha | running |" in record(repo, run)
    assert notes == []


def test_an_idle_session_after_a_nudge_with_no_new_commit_is_stuck(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window, finish=False)
    claude.hook(window, "Stop")
    notes: list[str] = []
    check(repo, run, claude, notes)
    claude.hook(window, "Stop")

    check(repo, run, claude, notes)

    assert claude.sent == [(window, "continue")]
    assert re.search(
        r"\| alpha \| stuck \|.*\| \d{4}-\S+ \d\d:\d\d: .*no new commit", record(repo, run)
    )
    assert len(notes) == 1
    assert "alpha" in notes[0]

    claude.hook(window, "Stop")
    check(repo, run, claude, notes)
    assert claude.sent == [(window, "continue")]
    assert len(notes) == 1


def test_an_idle_session_after_a_nudge_with_a_new_commit_is_not_stuck(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window, finish=False)
    claude.hook(window, "Stop")
    notes: list[str] = []
    check(repo, run, claude, notes)
    commit_on_feature_branch(repo, run, "more.txt")
    claude.hook(window, "Stop")

    check(repo, run, claude, notes)

    assert "| alpha | running |" in record(repo, run)
    assert claude.sent == [(window, "continue")]
    assert notes == []

    claude.hook(window, "Stop")
    check(repo, run, claude, notes)
    assert claude.sent == [(window, "continue"), (window, "continue")]
    assert "| alpha | running |" in record(repo, run)


def finish(repo: Path, run: str, claude: FakeClaude, notes: list[str]) -> None:
    """Build the running feature in its session, go idle, and check once."""
    window = list(claude.sessions)[-1]
    claude.build(window)
    claude.hook(window, "Stop")
    check(repo, run, claude, notes)


def test_three_features_build_in_order_with_one_merge_each(repo: Path, claude: FakeClaude) -> None:
    for slug in ("alpha", "beta", "gamma"):
        make_feature(repo, slug)
    run = features.start(
        ["beta", "alpha", "gamma"], repo=repo, config=repo / "config", setup="true", terminal=claude
    )
    notes: list[str] = []

    for _ in range(3):
        finish(repo, run, claude, notes)

    prompts = " ".join(session["prompt"] for session in claude.sessions.values())
    assert re.findall(r"`feature/[^/]+/(\w+)`", prompts) == ["beta", "alpha", "gamma"]
    branch = features.run_branch(run)
    assert git(repo, "log", "--first-parent", "--format=%s", f"main..{branch}").splitlines() == [
        "Merge gamma: The gamma feature",
        "Merge alpha: The alpha feature",
        "Merge beta: The beta feature",
    ]
    assert git(repo, "rev-list", "--count", "--merges", f"main..{branch}") == "3"
    # Each feature starts from the run branch with the earlier features merged.
    assert git(repo, "show", f"{features.feature_branch(run, 'alpha')}:beta.txt") == "beta"
    assert git(repo, "show", f"{features.feature_branch(run, 'gamma')}:alpha.txt") == "alpha"
    text = record(repo, run)
    assert "- **Status:** done" in text
    for slug in ("alpha", "beta", "gamma"):
        assert re.search(rf"\| {slug} \| done \| \S+ \| w\d \| \d{{4}}-\S+ \S+ \| \d{{4}}-", text)
    assert len(notes) == 1


def test_a_merge_removes_the_implementer_worktrees_of_merged_branches(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    worktree = repo / ".claude" / "worktrees" / f"run-{run}"
    claude.build(window)
    implementers = worktree / ".claude" / "worktrees"
    git(worktree, "worktree", "add", "-q", "-b", "ticket-1", str(implementers / "t1"))
    git(worktree, "worktree", "add", "-q", "-b", "ticket-2", str(implementers / "t2"))
    git(implementers / "t2", "commit", "-q", "--allow-empty", "-m", "not merged")
    (implementers / "t1" / "untracked.txt").write_text("left over\n")
    git(worktree, "merge", "-q", "ticket-1")
    claude.hook(window, "Stop")

    check(repo, run, claude, [])

    assert not (implementers / "t1").exists()
    assert (implementers / "t2").is_dir()
    assert worktree.is_dir()


def assert_no_change(repo: Path) -> None:
    assert git(repo, "branch", "--list", "integration/*") == ""
    assert not (repo / ".claude" / "worktrees").exists()
    assert not (repo / ".scratch" / "runs").exists()


def test_start_checks_every_feature_and_stops_on_the_first_failure(
    repo: Path, claude: FakeClaude
) -> None:
    make_feature(repo, "alpha")
    make_feature(repo, "gamma")
    shutil.rmtree(repo / ".scratch" / "gamma" / "issues")

    with pytest.raises(features.RunError, match=r"missing: there is no spec"):
        features.start(
            ["alpha", "missing", "gamma"],
            repo=repo,
            config=repo / "config",
            setup="true",
            terminal=claude,
        )

    assert claude.sessions == {}
    assert_no_change(repo)


@pytest.mark.parametrize(
    ("settings", "starts"),
    [
        ({"autoContinueAtUsageLimit": False}, False),
        ({"autoContinueAtUsageLimit": True}, True),
        ({"model": "opus"}, True),
        (None, True),
    ],
)
def test_start_stops_when_claude_code_does_not_continue_after_a_usage_limit(
    repo: Path, claude: FakeClaude, settings: dict | None, starts: bool
) -> None:
    make_feature(repo, "alpha")
    config = repo / "config"
    config.mkdir()
    if settings is not None:
        (config / "settings.json").write_text(json.dumps(settings))

    def start() -> str:
        return features.start(["alpha"], repo=repo, config=config, setup="true", terminal=claude)

    if starts:
        start()
        assert len(claude.sessions) == 1
        return
    with pytest.raises(features.RunError, match=r"autoContinueAtUsageLimit.*settings\.json"):
        start()
    assert claude.sessions == {}
    assert_no_change(repo)


def test_two_runs_on_two_subscriptions_at_the_same_time_do_not_touch_each_other(
    repo: Path,
) -> None:
    make_feature(repo, "alpha")
    make_feature(repo, "beta")
    first, second = FakeClaude(), FakeClaude()
    with ThreadPoolExecutor() as pool:
        one = pool.submit(
            features.start,
            ["alpha"],
            repo=repo,
            config=repo / "claude",
            setup="true",
            terminal=first,
        )
        two = pool.submit(
            features.start,
            ["beta"],
            repo=repo,
            config=repo / "claude2",
            setup="true",
            terminal=second,
        )
        runs = [one.result(), two.result()]

    assert runs[0] != runs[1]
    [window_one], [window_two] = first.sessions, second.sessions
    first.build(window_one)
    second.build(window_two)
    second.hook(window_two, "Stop")
    notes: list[str] = []
    check(repo, runs[0], first, notes)
    check(repo, runs[1], second, notes)

    worktrees = [repo / ".claude" / "worktrees" / f"run-{run}" for run in runs]
    assert worktrees[0] != worktrees[1]
    assert first.sessions[window_one]["cwd"] == worktrees[0]
    assert second.sessions[window_two]["cwd"] == worktrees[1]
    assert (worktrees[0] / "alpha.txt").is_file()
    assert not (worktrees[0] / "beta.txt").exists()
    assert not (worktrees[1] / "alpha.txt").exists()
    assert first.sent == []
    assert second.sent == [(window_two, "/exit")]
    assert git(repo, "rev-parse", features.run_branch(runs[0])) == git(repo, "rev-parse", "main")
    assert git(repo, "show", f"{features.run_branch(runs[1])}:beta.txt") == "beta"
    assert set(git(repo, "branch", "--list", "feature/*", "--format=%(refname:short)").split()) == {
        features.feature_branch(runs[0], "alpha"),
        features.feature_branch(runs[1], "beta"),
    }
    one, two = record(repo, runs[0]), record(repo, runs[1])
    assert f"- **Config folder:** {repo / 'claude'}\n" in one
    assert f"- **Config folder:** {repo / 'claude2'}\n" in two
    assert "| alpha | running |" in one
    assert "beta" not in one
    assert "| beta | done |" in two
    assert "alpha" not in two
    assert state(repo, runs[0]) == "busy"
    assert state(repo, runs[1]) == "ended"


def set_supervisor_pid(repo: Path, run: str, pid: int) -> None:
    path = repo / ".scratch" / "runs" / f"{run}.md"
    path.write_text(re.sub(r"(Supervisor process:\*\* )\d+", rf"\g<1>{pid}", path.read_text()))


def dead_pid() -> int:
    process = subprocess.Popen(["true"])
    process.wait()
    return process.pid


def test_clean_refuses_while_the_supervisor_runs(repo: Path, claude: FakeClaude) -> None:
    run, _ = start_alpha(repo, claude)  # the record holds the pid of this live process

    with pytest.raises(features.RunError, match=rf"Run {run}: the supervisor still runs"):
        features.clean(run, repo=repo)

    assert (repo / ".claude" / "worktrees" / f"run-{run}").is_dir()


def test_clean_removes_the_run_worktree_and_keeps_the_run_branch(
    repo: Path, claude: FakeClaude
) -> None:
    run, _ = start_alpha(repo, claude)
    worktree = repo / ".claude" / "worktrees" / f"run-{run}"
    inner = worktree / ".claude" / "worktrees" / "impl"
    git(worktree, "worktree", "add", "-q", "-b", "impl", str(inner))
    set_supervisor_pid(repo, run, dead_pid())

    features.clean(run, repo=repo)

    assert not worktree.exists()
    listed = git(repo, "worktree", "list", "--porcelain")
    assert str(worktree) not in listed
    assert str(inner) not in listed
    assert git(repo, "branch", "--list", features.run_branch(run)) != ""
    assert (repo / ".scratch" / "runs" / f"{run}.md").is_file()


def test_a_crash_then_a_check_resumes_the_same_session(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    first = claude.sessions[window]
    claude.crash(window)
    notes: list[str] = []

    check(repo, run, claude, notes)

    [(new, session)] = [(w, s) for w, s in claude.sessions.items() if w != window]
    assert session["argv"][session["argv"].index("--resume") + 1] == first["id"]
    assert session["cwd"] == repo / ".claude" / "worktrees" / f"run-{run}"
    assert session["env"] == {"CLAUDE_CONFIG_DIR": str(repo / "config")}
    assert claude.sent == [(new, "continue")]
    assert re.search(rf"\| alpha \| running \| {first['id']} \| {new} \|", record(repo, run))


def test_a_resume_that_ends_at_once_starts_a_new_session_with_the_first_prompt(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    first = claude.sessions[window]
    claude.crash(window)
    claude.resumable = False

    check(repo, run, claude, [])

    assert len(claude.sessions) == 3
    newest = claude.sessions["w3"]
    assert "--resume" not in newest["argv"]
    assert newest["id"] != first["id"]
    assert newest["prompt"] == first["prompt"]
    assert claude.sent == []
    assert re.search(rf"\| alpha \| running \| {newest['id']} \| w3 \|", record(repo, run))


def resume(repo: Path, claude: FakeClaude, run: str | None = None) -> str:
    return features.resume(run, repo=repo, terminal=claude, resume_wait=0)


def test_resume_reconnects_to_a_live_window_and_opens_nothing_new(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    set_supervisor_pid(repo, run, dead_pid())

    assert resume(repo, claude) == run

    assert list(claude.sessions) == [window]
    assert claude.sent == []
    assert re.search(rf"\| alpha \| running \| \S+ \| {window} \|", record(repo, run))


def test_resume_opens_the_same_session_when_its_window_is_gone(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    first = claude.sessions[window]["id"]
    claude.crash(window)
    set_supervisor_pid(repo, run, dead_pid())

    resume(repo, claude, run)

    assert (
        claude.sessions["w2"]["argv"][claude.sessions["w2"]["argv"].index("--resume") + 1] == first
    )
    assert claude.sent == [("w2", "continue")]
    assert "| alpha | running |" in record(repo, run)


def test_resume_makes_a_stuck_feature_run_again(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    claude.build(window, finish=False)
    notes: list[str] = []
    for _ in range(2):
        claude.hook(window, "Stop")
        check(repo, run, claude, notes)
    assert "| alpha | stuck |" in record(repo, run)
    set_supervisor_pid(repo, run, dead_pid())

    resume(repo, claude, run)

    assert "| alpha | running |" in record(repo, run)
    claude.hook(window, "Stop")
    check(repo, run, claude, notes)
    assert claude.sent == [(window, "continue"), (window, "continue")]


def test_resume_refuses_while_a_supervisor_for_the_run_still_runs(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    claude.crash(window)
    supervisor = subprocess.Popen(["sleep", "30"])
    set_supervisor_pid(repo, run, supervisor.pid)

    with pytest.raises(features.RunError, match=rf"Run {run}: a supervisor still runs"):
        resume(repo, claude, run)
    supervisor.kill()

    assert list(claude.sessions) == [window]


def test_resume_without_a_run_id_continues_the_newest_run(repo: Path, claude: FakeClaude) -> None:
    run, _ = start_alpha(repo, claude)
    runs = repo / ".scratch" / "runs"
    older = (runs / f"{run}.md").read_text().replace(run, "2000-01-01-0000")
    (runs / "2000-01-01-0000.md").write_text(older)
    set_supervisor_pid(repo, run, dead_pid())

    assert resume(repo, claude) == run


def test_stop_ends_the_session_and_the_supervisor_and_writes_the_record(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    session = subprocess.Popen(["sleep", "30"])
    supervisor = orphan("sleep", "30")
    claude.sessions[window]["process"] = session
    set_supervisor_pid(repo, run, supervisor)

    assert features.stop(None, repo=repo, terminal=claude) == run

    assert session.wait(timeout=5) == -signal.SIGTERM
    wait_until_gone(supervisor)
    text = record(repo, run)
    assert "- **Status:** stopped\n" in text
    assert re.search(r"\| alpha \| stopped \| .* \| \d{4}-\d\d-\d\d.*: stopped by you \|", text)


def test_stop_names_the_run_and_leaves_other_runs_alone(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    other = repo / ".scratch" / "runs" / "2999-01-01-0000.md"
    other.write_text(record(repo, run).replace(run, "2999-01-01-0000"))
    session = subprocess.Popen(["sleep", "30"])
    claude.sessions[window]["process"] = session
    set_supervisor_pid(repo, run, dead_pid())

    features.stop(run, repo=repo, terminal=claude)

    assert session.wait(timeout=5) == -signal.SIGTERM
    assert "- **Status:** running\n" in other.read_text()


def test_stop_works_when_nothing_runs_any_more(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    claude.crash(window)
    set_supervisor_pid(repo, run, dead_pid())

    features.stop(run, repo=repo, terminal=claude)

    assert "| alpha | stopped |" in record(repo, run)


def test_resume_after_a_stop_continues_the_same_feature(repo: Path, claude: FakeClaude) -> None:
    run, window = start_alpha(repo, claude)
    first = claude.sessions[window]["id"]
    session = subprocess.Popen(["sleep", "30"])
    claude.sessions[window]["process"] = session
    set_supervisor_pid(repo, run, dead_pid())
    features.stop(run, repo=repo, terminal=claude)
    session.wait(timeout=5)  # SIGTERM takes a moment to end the program

    resume(repo, claude, run)

    argv = claude.sessions["w2"]["argv"]
    assert argv[argv.index("--resume") + 1] == first
    assert "- **Status:** running\n" in record(repo, run)
    assert re.search(r"\| alpha \| running \| ", record(repo, run))


def test_ctrl_c_on_the_supervisor_leaves_the_session_and_the_feature_running(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    make_feature(repo, "alpha")
    (repo / "config").mkdir()
    monkeypatch.chdir(repo)
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(repo / "config"))
    monkeypatch.setattr(features, "AppleScriptTerminal", lambda: claude)

    def interrupt(_seconds: float) -> None:
        raise KeyboardInterrupt

    monkeypatch.setattr(features.time, "sleep", interrupt)

    assert features.main(["start", "alpha", "--setup", "true"]) == 130

    [window] = claude.sessions
    assert claude.is_running(window)
    assert claude.sent == []
    assert "| alpha | running |" in record(
        repo, next(iter(features.runs_folder(repo).glob("*.md"))).stem
    )


@pytest.mark.parametrize("broken", ["spec", "issues", "settings"])
def test_resume_repeats_the_start_checks_and_notifies_on_a_failure(
    repo: Path, claude: FakeClaude, broken: str
) -> None:
    run, window = start_alpha(repo, claude)
    claude.crash(window)
    set_supervisor_pid(repo, run, dead_pid())
    alpha = repo / ".claude" / "worktrees" / f"run-{run}" / ".scratch" / "alpha"
    if broken == "spec":
        (alpha / "spec.md").unlink()
    elif broken == "issues":
        shutil.rmtree(alpha / "issues")
    else:
        (repo / "config").mkdir()
        (repo / "config" / "settings.json").write_text('{"autoContinueAtUsageLimit": false}')
    notes: list[str] = []

    with pytest.raises(features.RunError, match=r"alpha|autoContinueAtUsageLimit"):
        features.resume(run, repo=repo, terminal=claude, resume_wait=0, notify=notes.append)

    assert list(claude.sessions) == [window]
    assert len(notes) == 1
    assert run in notes[0]


def test_clean_without_a_run_id_cleans_the_newest_run(repo: Path, claude: FakeClaude) -> None:
    run, _ = start_alpha(repo, claude)
    set_supervisor_pid(repo, run, dead_pid())

    assert features.clean(None, repo=repo) == run

    assert not (repo / ".claude" / "worktrees" / f"run-{run}").exists()


def test_a_start_whose_setup_fails_leaves_a_failed_run_record_that_the_commands_read(
    repo: Path, claude: FakeClaude
) -> None:
    make_feature(repo, "alpha")
    with pytest.raises(subprocess.CalledProcessError):
        features.start(["alpha"], repo=repo, config=repo / "config", setup="false", terminal=claude)
    [path] = (repo / ".scratch" / "runs").glob("*.md")
    run = path.stem
    (path.parent / "9999-12-31-2359.md").touch()  # a claimed id with no record yet
    assert claude.sessions == {}
    text = record(repo, run)
    assert "- **Status:** failed\n" in text
    assert re.search(r"- \*\*Reason:\*\* \d{4}-.*false", text)
    set_supervisor_pid(repo, run, dead_pid())

    with pytest.raises(features.RunError, match=rf"Run {run} did not start"):
        resume(repo, claude)
    assert features.stop(None, repo=repo, terminal=claude) == run
    assert features.clean(None, repo=repo) == run

    assert not (repo / ".claude" / "worktrees" / f"run-{run}").exists()


@pytest.mark.parametrize(
    ("argv", "message"),
    [
        (["start", "alpha", "--setup", "false"], "returned non-zero exit status"),
        (["start", "missing", "--setup", "true"], "missing: there is no spec"),
        (["resume"], "There is no run record"),
        (["stop"], "There is no run record"),
        (["clean"], "There is no run record"),
    ],
)
def test_a_command_that_fails_prints_the_reason_and_no_traceback(
    repo: Path,
    claude: FakeClaude,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    argv: list[str],
    message: str,
) -> None:
    make_feature(repo, "alpha")
    monkeypatch.chdir(repo)
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(repo / "config"))
    monkeypatch.setattr(features, "AppleScriptTerminal", lambda: claude)
    monkeypatch.setattr(features, "notify", lambda _text: None)

    assert features.main(argv) == 1

    err = capsys.readouterr().err
    assert message in err
    assert "Traceback" not in err


def test_resume_after_a_failed_merge_retries_the_merge_and_opens_no_session(
    repo: Path, claude: FakeClaude
) -> None:
    run, window = start_alpha(repo, claude)
    worktree = repo / ".claude" / "worktrees" / f"run-{run}"
    for ticket in (worktree / ".scratch" / "alpha" / "issues").glob("*.md"):
        ticket.write_text("**Status:** done\n")
    claude.hook(window, "Stop")
    notes: list[str] = []
    with pytest.raises(subprocess.CalledProcessError):
        check(repo, run, claude, notes)
    claude.build(window)  # the developer makes the feature branch by hand
    set_supervisor_pid(repo, run, dead_pid())

    features.resume(run, repo=repo, terminal=claude, resume_wait=0, notify=notes.append)

    assert list(claude.sessions) == [window]
    assert claude.sent == [(window, "/exit")]
    assert git(repo, "log", "-1", "--format=%s", features.run_branch(run)) == (
        "Merge alpha: The alpha feature"
    )
    text = record(repo, run)
    assert "- **Status:** done\n" in text
    assert "| alpha | done |" in text


def failed_on_exit(repo: Path, claude: FakeClaude) -> tuple[str, str, list[str]]:
    """A run of alpha and beta that failed after /exit: alpha's session still runs."""
    run, window = finished_pair(repo, claude)
    claude.lost_exits = 2
    notes: list[str] = []
    with pytest.raises(features.RunError):
        check(repo, run, claude, notes)
    claude.sent.clear()
    set_supervisor_pid(repo, run, dead_pid())
    return run, window, notes


def test_resume_ends_a_live_old_session_before_it_merges(
    repo: Path, claude: FakeClaude, monkeypatch: pytest.MonkeyPatch
) -> None:
    run, window, notes = failed_on_exit(repo, claude)
    claude.lost_exits = 0
    running_at_merge: list[bool] = []
    real_merge = features.merge

    def spy(repo: Path, run: dict, slug: str) -> None:
        running_at_merge.append(claude.sessions[window]["running"])
        real_merge(repo, run, slug)

    monkeypatch.setattr(features, "merge", spy)

    features.resume(run, repo=repo, terminal=claude, resume_wait=0, notify=notes.append)

    assert running_at_merge == [False]  # the session ended before the merge

    assert claude.sent.count((window, "/exit")) == 1  # resume skips the first /exit
    assert not claude.sessions[window]["running"]
    assert list(claude.sessions) == [window, "w2"]
    text = record(repo, run)
    assert "| alpha | done |" in text
    assert "| beta | running |" in text


def test_resume_with_sigterm_necessary_merges_and_notes_it(repo: Path, claude: FakeClaude) -> None:
    run, window, notes = failed_on_exit(repo, claude)
    claude.ignores_exit = True
    session = subprocess.Popen(["sleep", "60"])
    claude.sessions[window]["process"] = session
    try:
        features.resume(
            run,
            repo=repo,
            terminal=claude,
            resume_wait=0,
            exit_wait=0,
            stop_wait=5,
            notify=notes.append,
        )
        assert session.wait(timeout=5) == -signal.SIGTERM
    finally:
        session.kill()
        session.wait()

    assert claude.sent.count((window, "/exit")) == 1  # resume skips the first /exit
    text = record(repo, run)
    assert re.search(r"\| alpha \| done \|.*: ended by SIGTERM after two /exit", text)
    assert "| beta | running |" in text


def test_resume_fails_when_the_old_session_survives_sigterm(repo: Path, claude: FakeClaude) -> None:
    run, window, notes = failed_on_exit(repo, claude)
    claude.ignores_exit = True

    with pytest.raises(features.RunError, match="did not end after /exit and SIGTERM"):
        features.resume(
            run,
            repo=repo,
            terminal=claude,
            resume_wait=0,
            exit_wait=0,
            stop_wait=0,
            notify=notes.append,
        )

    assert "did not end after /exit and SIGTERM." in record(repo, run)
    assert list(claude.sessions) == [window]


def test_the_setup_command_runs_in_a_shell(repo: Path, claude: FakeClaude) -> None:
    make_feature(repo, "alpha")

    run = features.start(
        ["alpha"],
        repo=repo,
        config=repo / "config",
        setup="true && echo shell > one && touch two",
        terminal=claude,
    )

    worktree = repo / ".claude" / "worktrees" / f"run-{run}"
    assert (worktree / "one").read_text() == "shell\n"
    assert (worktree / "two").is_file()


SLOW_SUPERVISOR = """
import pathlib, signal, sys, time
record, ready = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
held = record.read_text()
def end(*_):
    time.sleep(1)
    record.write_text(held)  # the supervisor writes the record as it ends
    sys.exit(0)
signal.signal(signal.SIGTERM, end)
ready.touch()
time.sleep(30)
"""


def orphan(*argv: str) -> int:
    """Start a process that is not a child of the test, so that it leaves no zombie."""
    return int(
        subprocess.run(
            ["sh", "-c", f'{shlex.join(argv)} >/dev/null 2>&1 & echo "$!"'],
            check=True,
            capture_output=True,
            text=True,
        ).stdout
    )


def test_stop_waits_for_the_supervisor_to_end_before_it_writes_the_record(
    repo: Path, claude: FakeClaude, tmp_path: Path
) -> None:
    run, _ = start_alpha(repo, claude)
    ready = tmp_path / "ready"
    pid = orphan(
        sys.executable,
        "-c",
        SLOW_SUPERVISOR,
        str(repo / ".scratch" / "runs" / f"{run}.md"),
        str(ready),
    )
    set_supervisor_pid(repo, run, pid)
    while not ready.exists():
        time.sleep(0.05)

    features.stop(run, repo=repo, terminal=claude)
    wait_until_gone(pid)

    assert "- **Status:** stopped\n" in record(repo, run)
    assert "| alpha | stopped |" in record(repo, run)


def wait_until_gone(pid: int) -> None:
    for _ in range(100):
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return
        time.sleep(0.05)
    raise AssertionError(f"process {pid} still runs")


@pytest.mark.parametrize("slug", ["../alpha", "a/b", "..", ".", ""])
def test_start_refuses_a_slug_that_is_not_a_plain_folder_name(
    repo: Path, claude: FakeClaude, slug: str
) -> None:
    make_feature(repo, "alpha")
    make_feature(repo / ".scratch", "alpha")  # so that "../alpha" has a spec

    with pytest.raises(features.RunError, match="plain folder name"):
        features.start([slug], repo=repo, config=repo / "config", setup="true", terminal=claude)

    assert claude.sessions == {}
    assert_no_change(repo)


@pytest.mark.parametrize("run", ["../runs/x", "a/b", ".."])
def test_the_run_commands_refuse_a_run_id_that_is_not_a_plain_name(
    repo: Path, claude: FakeClaude, run: str
) -> None:
    with pytest.raises(features.RunError, match="plain folder name"):
        features.stop(run, repo=repo, terminal=claude)


@pytest.mark.parametrize("change", ["remove", "rename"])
def test_a_run_record_with_a_missing_or_unknown_label_is_a_run_error(
    repo: Path, claude: FakeClaude, change: str
) -> None:
    run, _ = start_alpha(repo, claude)
    path = repo / ".scratch" / "runs" / f"{run}.md"
    line = re.search(r"^- \*\*Config folder:\*\*.*\n", path.read_text(), re.M)
    assert line
    new = "" if change == "remove" else line[0].replace("Config folder", "Settings")
    path.write_text(path.read_text().replace(line[0], new))
    set_supervisor_pid(repo, run, dead_pid())

    with pytest.raises(features.RunError, match=rf"Run {run}: the run record .*Config folder"):
        features.clean(run, repo=repo)
