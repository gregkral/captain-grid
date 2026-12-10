"""`scripts/publish.sh` as the maintainer runs it, in a temporary git repo.

The repo has a bare `origin`. Fake `gh`, `npm`, `make` and `open` on PATH log
each call to one file. Only what shows from outside is checked: the exit code,
the output, the git state and the order of the calls.
"""

import json
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "publish.sh"
# These two are the contract of the script (the spec names them), so the test
# states them as literals. A test that read them from the script could not fail.
PAGE = "https://marketplace.visualstudio.com/manage"
REPO = "gregkral/captain-grid"
PUBLISHER = "acme"

# Each fake logs its name and arguments. FAIL_* makes the call fail.
NPM = (
    "node -e \"const p=require('./package.json'),v=p.version.split('.').map(Number),"
    "i=['major','minor','patch'].indexOf(process.argv[1]);v[i]++;v.fill(0,i+1);p.version=v.join('.');"
    "require('fs').writeFileSync('package.json',JSON.stringify(p));"
    "require('fs').writeFileSync('package-lock.json',JSON.stringify({version:p.version}))\" \"$2\""
)
MAKE = (
    '[ -z "$FAIL_PACKAGE" ] || exit 1\n'
    'if [ "$1" = package ]; then v=$(node -p "require(\'./package.json\').version"); '
    ': > "captain-grid-$v.vsix"; fi'
)
FAKES = {
    "gh": (
        'if [ "$1 $2" = "auth status" ]; then [ -z "$FAIL_GH_AUTH" ]; exit; fi\n'
        # The sha that origin's main has when the release is made.
        'git --git-dir "$ORIGIN" rev-parse main > "$LOG.origin_main"\n'
        '[ -z "$FAIL_RELEASE" ]'
    ),
    "npm": NPM,
    "make": MAKE,
    "open": 'exit "${FAIL_OPEN:-0}"',
}


def run(cmd, cwd, env=None):
    return subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, check=False)


def git(cwd, *args):
    return run(["git", *args], cwd).stdout.strip()


def configure(repo):
    for k, v in (("user.name", "t"), ("user.email", "t@t")):
        git(repo, "config", k, v)


@dataclass
class World:
    repo: Path
    origin: Path
    fake: Path
    real: Path
    log: Path
    tmp: Path


@pytest.fixture
def world(tmp_path):
    """A repo on main, its bare origin, and the fake tools."""
    origin, repo, fake, real = (tmp_path / n for n in ("origin.git", "repo", "fake", "real"))
    fake.mkdir()
    real.mkdir()
    for tool in ("git", "node"):
        (real / tool).symlink_to(shutil.which(tool))
    for name, body in FAKES.items():
        f = fake / name
        f.write_text(f'#!/bin/bash\necho "{name} $*" >> "$LOG"\n{body}\n')
        f.chmod(0o755)
    run(["git", "init", "--bare", "-b", "main", str(origin)], tmp_path)
    run(["git", "init", "-b", "main", str(repo)], tmp_path)
    configure(repo)
    (repo / "package.json").write_text(
        json.dumps({"name": "captain-grid", "publisher": PUBLISHER, "version": "1.0.0"})
    )
    (repo / "package-lock.json").write_text("{}")
    git(repo, "add", ".")
    git(repo, "commit", "-m", "init")
    git(repo, "remote", "add", "origin", str(origin))
    git(repo, "push", "-u", "origin", "main")
    return World(repo, origin, fake, real, tmp_path / "log", tmp_path)


def publish(w, **env):
    e = {
        "PATH": f"{w.fake}:{w.real}",
        "LOG": str(w.log),
        "ORIGIN": str(w.origin),
        "HOME": str(w.tmp),
        **env,
    }
    return run(["/bin/bash", str(SCRIPT)], w.repo, e)


def calls(w):
    return w.log.read_text().splitlines() if w.log.exists() else []


def version(w):
    return json.loads((w.repo / "package.json").read_text())["version"]


def origin_main_at_release(w):
    return Path(f"{w.log}.origin_main").read_text().strip()


def assert_stopped(w, r, message):
    """The script stopped at a check: the bump did not run."""
    assert r.returncode != 0
    assert message in r.stderr + r.stdout
    assert version(w) == "1.0.0"
    assert not any(c.startswith("npm version") for c in calls(w))


def test_stops_when_not_on_main(world):
    git(world.repo, "checkout", "-b", "feature")
    assert_stopped(world, publish(world), "not main")


def test_stops_when_the_tree_is_dirty(world):
    lock = world.repo / "package-lock.json"
    lock.write_text("{ }")
    assert_stopped(world, publish(world), "not clean")
    assert lock.read_text() == "{ }"  # the dirty file is the maintainer's: it stays


def test_stops_when_main_is_ahead_of_origin(world):
    git(world.repo, "commit", "--allow-empty", "-m", "local")
    assert_stopped(world, publish(world), "ahead")


def test_stops_when_main_is_behind_origin(world):
    other = world.tmp / "other"
    run(["git", "clone", str(world.origin), str(other)], world.tmp)
    configure(other)
    git(other, "commit", "--allow-empty", "-m", "remote")
    git(other, "push")
    assert_stopped(world, publish(world), "behind")


def test_stops_when_gh_is_not_logged_in(world):
    assert_stopped(world, publish(world, FAIL_GH_AUTH="1"), "gh auth login")


def test_release_goes_out_in_order_with_the_bump_commit(world):
    r = publish(world)
    assert r.returncode == 0, r.stderr
    vsix = world.repo / "captain-grid-1.0.1.vsix"
    sha = git(world.repo, "rev-parse", "HEAD")
    assert git(world.repo, "log", "-1", "--format=%s") == "Release v1.0.1"
    assert git(world.origin, "rev-parse", "main") == sha
    assert origin_main_at_release(world) == sha  # the push came before the release
    assert git(world.repo, "show", "--name-only", "--format=", "HEAD").split() == [
        "package-lock.json",
        "package.json",
    ]
    cs = calls(world)
    assert [c for c in cs if c.startswith(("npm", "make"))] == [
        "npm version patch --no-git-tag-version",
        "make package",
    ]
    release = next(c for c in cs if c.startswith("gh release create"))
    assert release.startswith(f"gh release create v1.0.1 {vsix.name} ")
    assert f"--target {sha}" in release
    assert cs[-3:] == [release, f"open {PAGE}", f"open -R {vsix}"]
    assert cs.index("make package") < cs.index(release)
    assert str(vsix) in r.stdout
    assert PAGE in r.stdout
    assert f"Captain Grid row of the {PUBLISHER} publisher" in r.stdout


def test_the_make_from_the_environment_builds_the_package(world):
    other = world.tmp / "gmake"
    other.write_text(f'#!/bin/bash\necho "gmake $*" >> "$LOG"\n{MAKE}\n')
    other.chmod(0o755)
    r = publish(world, MAKE=str(other))
    assert r.returncode == 0, r.stderr
    assert "gmake package" in calls(world)
    assert "make package" not in calls(world)


def test_bump_is_passed_through(world):
    r = publish(world, BUMP="minor")
    assert r.returncode == 0, r.stderr
    assert "npm version minor --no-git-tag-version" in calls(world)
    assert version(world) == "1.1.0"


def test_the_notes_list_the_prs_below_the_maintainers_text(world):
    r = publish(world, NOTES="Faster load.")
    assert r.returncode == 0, r.stderr
    release = next(c for c in calls(world) if c.startswith("gh release create"))
    assert "--generate-notes" in release
    notes = "--notes Faster load.\n\nInstall: code --install-extension captain-grid-1.0.1.vsix"
    assert notes in world.log.read_text()


def test_without_notes_the_install_line_comes_first(world):
    r = publish(world)
    assert r.returncode == 0, r.stderr
    assert (
        "--notes Install: code --install-extension captain-grid-1.0.1.vsix" in world.log.read_text()
    )


def test_a_failed_package_says_how_to_restore_the_files(world):
    r = publish(world, FAIL_PACKAGE="1")
    assert r.returncode != 0
    assert "git checkout -- package.json package-lock.json" in r.stderr
    assert not any(c.startswith("gh release") for c in calls(world))


def test_a_failed_push_says_to_push_and_then_make_the_release(world):
    hook = world.origin / "hooks" / "pre-receive"
    hook.write_text("#!/bin/sh\nexit 1\n")
    hook.chmod(0o755)
    r = publish(world)
    sha = git(world.repo, "rev-parse", "HEAD")
    assert r.returncode != 0
    assert "git push" in r.stderr
    assert f"--target {sha}" in r.stderr
    assert not any(c.startswith("gh release") for c in calls(world))


def test_failed_release_prints_the_command_and_does_not_bump_again(world):
    r = publish(world, FAIL_RELEASE="1")
    sha = git(world.repo, "rev-parse", "HEAD")
    assert r.returncode != 0
    again = f"gh release create v1.0.1 captain-grid-1.0.1.vsix --repo {REPO} --target {sha}"
    assert again in r.stdout + r.stderr
    assert "--title 'Captain Grid extension for Visual Studio Code'" in r.stderr
    assert "\\" not in r.stderr  # no backslash escapes: the line reads as it pastes
    assert git(world.origin, "rev-parse", "main") == sha
    assert sum(c.startswith("npm version") for c in calls(world)) == 1


def test_a_missing_open_does_not_fail_the_release(world):
    (world.fake / "open").unlink()
    r = publish(world)
    assert r.returncode == 0, r.stderr
    assert str(world.repo / "captain-grid-1.0.1.vsix") in r.stdout
    assert not any(c.startswith("open") for c in calls(world))


def test_a_failed_open_does_not_fail_the_release(world):
    assert publish(world, FAIL_OPEN="1").returncode == 0
