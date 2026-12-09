"""`scripts/publish.sh` as the maintainer runs it, in a temporary git repo.

The repo has a bare `origin`. Fake `gh`, `npm`, `npx`, `make` and `open` on
PATH log each call to one file. Only what shows from outside is checked: the
exit code, the output, the git state and the order of the calls.
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "publish.sh"
PAGE = "https://marketplace.visualstudio.com/manage"

# Each fake logs its name and arguments. FAIL_* makes the call fail.
NPM = (
    "node -e \"const p=require('./package.json'),v=p.version.split('.').map(Number),"
    "i=['major','minor','patch'].indexOf(process.argv[1]);v[i]++;v.fill(0,i+1);p.version=v.join('.');"
    "require('fs').writeFileSync('package.json',JSON.stringify(p));"
    "require('fs').writeFileSync('package-lock.json',JSON.stringify({version:p.version}))\" \"$2\""
)
MAKE = (
    'if [ "$1" = package ]; then v=$(node -p "require(\'./package.json\').version"); '
    ': > "captain-grid-$v.vsix"; fi'
)
FAKES = {
    "gh": (
        'if [ "$1 $2" = "auth status" ]; then [ -z "$FAIL_GH_AUTH" ]; exit; fi\n'
        '[ -z "$FAIL_RELEASE" ]'
    ),
    "npm": NPM,
    "npx": "true",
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
        json.dumps({"name": "captain-grid", "publisher": "p", "version": "1.0.0"})
    )
    (repo / "package-lock.json").write_text("{}")
    git(repo, "add", ".")
    git(repo, "commit", "-m", "init")
    git(repo, "remote", "add", "origin", str(origin))
    git(repo, "push", "-u", "origin", "main")
    return {
        "repo": repo,
        "origin": origin,
        "fake": fake,
        "real": real,
        "log": tmp_path / "log",
        "tmp": tmp_path,
    }


def publish(w, with_open=True, **env):
    fakes = w["fake"]
    if not with_open:  # the same fakes, without `open`
        fakes = w["tmp"] / "noopen"
        fakes.mkdir()
        for n in FAKES:
            if n != "open":
                (fakes / n).symlink_to(w["fake"] / n)
    e = {"PATH": f"{fakes}:{w['real']}", "LOG": str(w["log"]), "HOME": str(w["tmp"]), **env}
    return run(["/bin/bash", str(SCRIPT)], w["repo"], e)


def calls(w):
    return w["log"].read_text().splitlines() if w["log"].exists() else []


def version(w):
    return json.loads((w["repo"] / "package.json").read_text())["version"]


def assert_stopped(w, r, message):
    assert r.returncode != 0
    assert message in r.stderr + r.stdout
    assert version(w) == "1.0.0"
    assert (w["repo"] / "package-lock.json").read_text() in (
        "{}",
        "{ }",
    )  # the fake npm writes the lock only after the bump
    assert not any(c.startswith("npm version") for c in calls(w))


def test_stops_when_not_on_main(world):
    git(world["repo"], "checkout", "-b", "feature")
    assert_stopped(world, publish(world), "not main")


def test_stops_when_the_tree_is_dirty(world):
    (world["repo"] / "package-lock.json").write_text("{ }")
    assert_stopped(world, publish(world), "not clean")


def test_stops_when_main_is_ahead_of_origin(world):
    git(world["repo"], "commit", "--allow-empty", "-m", "local")
    assert_stopped(world, publish(world), "ahead")


def test_stops_when_main_is_behind_origin(world):
    other = world["tmp"] / "other"
    run(["git", "clone", str(world["origin"]), str(other)], world["tmp"])
    configure(other)
    git(other, "commit", "--allow-empty", "-m", "remote")
    git(other, "push")
    assert_stopped(world, publish(world), "behind")


def test_stops_when_gh_is_not_logged_in(world):
    assert_stopped(world, publish(world, FAIL_GH_AUTH="1"), "gh auth login")


def test_release_goes_out_in_order_with_the_bump_commit(world):
    r = publish(world)
    assert r.returncode == 0, r.stderr
    vsix = world["repo"] / "captain-grid-1.0.1.vsix"
    sha = git(world["repo"], "rev-parse", "HEAD")
    assert git(world["repo"], "log", "-1", "--format=%s") == "Release v1.0.1"
    assert git(world["origin"], "rev-parse", "main") == sha
    assert git(world["repo"], "show", "--name-only", "--format=", "HEAD").split() == [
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


def test_bump_is_passed_through(world):
    r = publish(world, BUMP="minor")
    assert r.returncode == 0, r.stderr
    assert "npm version minor --no-git-tag-version" in calls(world)
    assert version(world) == "1.1.0"


def test_failed_release_prints_the_command_and_does_not_bump_again(world):
    r = publish(world, FAIL_RELEASE="1")
    sha = git(world["repo"], "rev-parse", "HEAD")
    assert r.returncode != 0
    again = "gh release create v1.0.1 captain-grid-1.0.1.vsix --repo gregkral/captain-grid"
    again += f" --target {sha}"
    assert again in r.stdout + r.stderr
    assert git(world["origin"], "rev-parse", "main") == sha
    assert sum(c.startswith("npm version") for c in calls(world)) == 1


def test_a_missing_open_does_not_fail_the_release(world):
    r = publish(world, with_open=False)
    assert r.returncode == 0, r.stderr
    assert str(world["repo"] / "captain-grid-1.0.1.vsix") in r.stdout
    assert not any(c.startswith("open") for c in calls(world))


def test_a_failed_open_does_not_fail_the_release(world):
    assert publish(world, FAIL_OPEN="1").returncode == 0
