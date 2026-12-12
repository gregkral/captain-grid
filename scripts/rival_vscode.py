"""The VS Code contenders of the [[rival benchmark]] (ADR-0119): a tool in the real VS Code.

`rival_bench.py` (the runner) starts one Playwright run of `e2e/rival-bench.spec.ts` for each
job, in one window, on a profile of its own. The spec drives the tool, writes the times it
measured, and gives the runner the pids of the tool's process (Captain Grid's engine, a
Data Wrangler kernel), so the runner watches that tree and not the whole of VS Code.

    command(job, tool="captain-grid", task="open")   # the argv and env of one job; task "warm" too
    setup(host)      # once: the .vsix packaged, the profile's managed environment built
    missing(host)    # why it cannot run here
    versions()       # {"VS Code": "1.107.0"}

Nothing here imports the runner, so the runner imports this.
"""

import functools
import hashlib
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import polars as pl

ROOT = Path(__file__).resolve().parent.parent
PACKAGE = json.loads((ROOT / "package.json").read_text())
VSIX = ROOT / f"captain-grid-{PACKAGE['version']}.vsix"
"""What `make package` writes, as the Makefile names it."""

SPEC = "e2e/rival-bench.spec.ts"
CONFIG = "e2e/playwright.config.ts"

PROFILE = Path(
    os.environ.get("RIVAL_PROFILE")
    or Path(tempfile.gettempdir()) / f"cg-rival-{hashlib.sha256(bytes(ROOT)).hexdigest()[:8]}"
)
"""The rival benchmark's own VS Code profile (`E2E_PROFILE` of `e2e/vscode.ts`), apart from the
UI suite's, so that neither run changes the other's. Short, as VS Code's socket path must be.
``RIVAL_PROFILE`` moves it: the rival image puts it on the Docker volume, so that it is kept."""

ENVIRONMENT = (
    PROFILE / "data" / "User" / "globalStorage"
    / f"{PACKAGE['publisher']}.{PACKAGE['name']}".lower() / "environment"
)  # fmt: skip
"""The managed environment (ADR-0034) that the UI suite's setup test builds in the profile."""


def image() -> Path | None:
    """The rival image's own folder (``RIVAL_IMAGE``, `e2e/container/rival.Dockerfile`) when this
    runs in the Docker VS Code, else None. It holds what the image installed: Data Wrangler's
    .vsix files and its venv."""
    folder = os.environ.get("RIVAL_IMAGE")
    return Path(folder) if folder else None


def code() -> Path:
    """The VS Code that the spec runs, as `e2e/vscode.ts` finds it: ``CODE=`` or the default."""
    if chosen := os.environ.get("CODE"):
        return Path(chosen)
    if sys.platform == "darwin":
        return Path("/Applications/Visual Studio Code.app")
    return Path("/usr/share/code")


def missing(host: bool) -> str | None:
    """Why the VS Code contenders cannot run here, or None when they can."""
    if not host and image() is None:
        return "VS Code runs only on the host (make rival-bench) or in Docker (DOCKER=1)"
    if not code().exists():
        return "VS Code not found"
    if shutil.which("npx") is None or not (ROOT / "node_modules" / "@playwright").exists():
        return "Playwright not found: run npm ci"
    return None


def versions() -> dict[str, str]:
    """The version of the VS Code that the spec runs."""
    plist = code() / "Contents" / "Info.plist"
    if plist.exists():
        return {"VS Code": plistlib.loads(plist.read_bytes())["CFBundleShortVersionString"]}
    package = code() / "resources" / "app" / "package.json"
    if package.exists():
        return {"VS Code": json.loads(package.read_text())["version"]}
    return {}


def _environment(job_file: Path | None = None) -> dict[str, str]:
    """What each Playwright run is given: the .vsix, this profile, and the job."""
    env = {"VSIX": str(VSIX), "E2E_PROFILE": str(PROFILE)}
    if job_file is not None:
        # The profile is kept: the global setup installs the .vsix into it, and builds nothing.
        env.update(REUSE="1", RIVAL_JOB=str(job_file))
    return env


@functools.cache
def setup(host: bool) -> None:
    """Package the extension, and build the profile's managed environment when it has none.

    Once for each run, however many VS Code contenders it has, before the first job, so that
    no job's time holds either. The build is the UI suite's setup test, which opens one window.
    In the image, `make rival-bench` packaged the extension on the host before the container
    started, and the image has no make."""
    if image() is None:
        subprocess.run(["make", "package"], cwd=ROOT, check=True)  # noqa: S607
    if ENVIRONMENT.exists():
        return
    print(f"rival benchmark: building the managed environment in {PROFILE}", flush=True)
    subprocess.run(  # noqa: S603
        ["npx", "playwright", "test", "-c", CONFIG, "--project", "setup", "--workers", "1"],  # noqa: S607
        cwd=ROOT,
        env={**os.environ, **_environment()},
        check=True,
    )


def last_id(file: Path) -> int:
    """The ``id`` of the file's last row: a scroll to the end has drawn it."""
    scan = pl.scan_parquet(file) if file.suffix == ".parquet" else pl.scan_csv(file)
    return int(scan.select(pl.col("id").last()).collect().item())


def command(job: Any, tool: str, task: str, **more: str) -> tuple[list[str], dict[str, str]]:
    """The argv and the environment of one Playwright run of ``task`` by ``tool`` on ``job``
    (a `rival_bench.Job`). It writes the job file that the spec reads (`e2e/rival.ts`), with
    ``more`` in it: what one tool needs, such as Data Wrangler's ``python``."""
    job_file = job.folder / "job.json"
    job_file.write_text(
        json.dumps(
            {
                "tool": tool,
                "task": task,
                "rows": job.rows,
                "format": job.format,
                "left": str(job.left),
                "right": str(job.right),
                "last_id": last_id(job.left),
                "seconds": job.seconds,
                "measures": str(job.measures),
                "pids": str(job.pids),
                "marks": str(job.marks),
                "scroll": job.scroll,
                **more,
            },
            indent=2,
        )
    )
    argv = [
        *("npx", "playwright", "test", "-c", CONFIG, "--project", "ui", "--no-deps"),
        *("--workers", "1", "--retries", "0", "--reporter", "list"),
        *("--output", str(job.folder / "playwright"), SPEC),
    ]
    return argv, _environment(job_file)
