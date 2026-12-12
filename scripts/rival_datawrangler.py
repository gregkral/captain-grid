"""Data Wrangler in the [[rival benchmark]] (ADR-0119): the rival of the *Open and scroll* table.

Data Wrangler runs in the rival benchmark's VS Code (`rival_vscode.py`), on a Python of its
own: a uv venv made from `scripts/datawrangler/` (Python and pandas pinned in its `uv.lock`),
apart from the engine's. The spec (`e2e/rival-bench.spec.ts`, tool ``datawrangler``) installs
the extensions pinned in `scripts/datawrangler/extensions.txt` into the profile, and points Data
Wrangler at the venv's Python. Its kernel is the process that the runner watches.

    setup(host)      # once: the VS Code setup, then the venv
    missing(host)    # why it cannot run here
    versions()       # {"Data Wrangler": "1.24.3", "pandas": "3.1.2", ...}
    python()         # the venv's Python, which the job file names
    vsix()           # in the rival image, the .vsix files that the image downloaded
"""

import functools
import json
import os
import subprocess
from pathlib import Path

import rival_vscode

ROOT = rival_vscode.ROOT
PROJECT = ROOT / "scripts" / "datawrangler"
"""The uv project of Data Wrangler's Python: `pyproject.toml`, `.python-version`, `uv.lock`."""

EXTENSIONS = PROJECT / "extensions.txt"
"""The Marketplace extensions that the spec installs into the profile, each ``id@version``, and
what they depend on: the one file to change on purpose, so that a rerun does not quietly measure
a newer version."""

VENV = ROOT / "tmp" / "rival-bench" / "datawrangler-venv"
"""Where the venv is made, kept between runs: ``uv sync`` changes only what the lock changed."""

NAMES = {
    "ms-toolsai.datawrangler": "Data Wrangler",
    "ms-toolsai.jupyter": "Jupyter extension",
    "ms-python.python": "Python extension",
}
"""A reader's name for each pinned extension, in the results' versions."""


def pinned(text: str | None = None) -> dict[str, str]:
    """The pinned extensions, ``{id: version}``, from ``text`` (the file by default). A line
    that is empty or starts with ``#`` says nothing."""
    text = EXTENSIONS.read_text() if text is None else text
    pins = {}
    for line in text.splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            extension, _, version = line.strip().partition("@")
            pins[extension] = version
    return pins


def extensions() -> str:
    """The pinned extensions as the job file gives them to the spec: each ``id@version``,
    between commas."""
    return ",".join(f"{extension}@{version}" for extension, version in pinned().items())


def python() -> Path:
    """The venv's Python, which Data Wrangler runs its kernel on. In the rival image, the venv
    that the image made."""
    image = rival_vscode.image()
    return (image / "venv" if image else VENV) / "bin" / "python"


def vsix() -> str | None:
    """In the rival image, the folder of the pinned extensions' .vsix files, and of what they
    depend on, that the image downloaded: the spec installs these, with no network. None off
    the image, where the spec downloads the pins itself."""
    image = rival_vscode.image()
    return str(image / "vsix") if image else None


def user_extensions() -> Path:
    """Where the user's own VS Code keeps its extensions (``VSCODE_EXTENSIONS`` moves it)."""
    return Path(os.environ.get("VSCODE_EXTENSIONS", Path.home() / ".vscode" / "extensions"))


def missing(host: bool) -> str | None:
    """Why Data Wrangler cannot run here, or None. It runs only where the user installed it in
    their own VS Code, so that the rival benchmark never puts a rival on a machine that did not
    have it, or in the rival image, which downloaded it. The rival benchmark's profile gets the
    pinned version, not the user's."""
    if reason := rival_vscode.missing(host):
        return reason
    where = Path(found) if (found := vsix()) else user_extensions()
    if not any(where.glob("ms-toolsai.datawrangler-*")):
        return "Data Wrangler not found"
    return None


@functools.cache
def setup(host: bool) -> None:
    """The VS Code setup (`rival_vscode.setup`, once for each run), then the venv, made from the
    lock as it is: a lock that is behind its ``pyproject.toml`` fails here. The rival image made
    its venv when it was built."""
    rival_vscode.setup(host)
    if rival_vscode.image() is not None:
        return
    subprocess.run(  # noqa: S603
        ["uv", "sync", "--locked", "--project", str(PROJECT)],  # noqa: S607
        env={**os.environ, "UV_PROJECT_ENVIRONMENT": str(VENV)},
        check=True,
    )


VERSIONS = (
    "import json, platform, pandas;"
    " print(json.dumps([platform.python_version(), pandas.__version__]))"
)
"""What the venv's Python runs to report its own version and its pandas's."""


def versions() -> dict[str, str]:
    """The pinned extensions that a reader knows by name (``NAMES``; what they depend on is pinned
    in the same file), and the Python and pandas of the venv, as the venv reports them."""
    pins = pinned()
    found = {name: pins[extension] for extension, name in NAMES.items() if extension in pins}
    ran = subprocess.run(  # noqa: S603
        [python(), "-c", VERSIONS], capture_output=True, text=True, check=True
    )
    python_version, pandas_version = json.loads(ran.stdout)
    return {**found, "Data Wrangler's Python": python_version, "pandas": pandas_version}
