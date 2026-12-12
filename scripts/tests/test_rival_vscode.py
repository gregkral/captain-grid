"""Where the VS Code contenders of the [[rival benchmark]] run: on the host, or in the Docker image.

No VS Code opens here. `RIVAL_IMAGE` is what the rival image of `e2e/container/` sets.
"""

from pathlib import Path

import pytest

import rival_vscode


@pytest.fixture
def code_here(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A VS Code is where the spec looks for it."""
    monkeypatch.setenv("CODE", str(tmp_path))


def test_off_the_host_and_out_of_the_image_vscode_does_not_run(
    monkeypatch: pytest.MonkeyPatch, code_here: None
) -> None:
    monkeypatch.delenv("RIVAL_IMAGE", raising=False)
    assert rival_vscode.missing(host=False) == (
        "VS Code runs only on the host (make rival-bench) or in Docker (DOCKER=1)"
    )


def test_in_the_image_vscode_runs_off_the_host(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, code_here: None
) -> None:
    monkeypatch.setenv("RIVAL_IMAGE", str(tmp_path))
    assert rival_vscode.missing(host=False) is None


def test_in_the_image_the_setup_does_not_package_the_extension_again(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # `make rival-bench` packaged it on the host before the container started, and the image
    # has no make.
    monkeypatch.setenv("RIVAL_IMAGE", str(tmp_path))
    monkeypatch.setattr(rival_vscode, "ENVIRONMENT", tmp_path)  # the profile has one
    ran: list[list[str]] = []
    monkeypatch.setattr(rival_vscode.subprocess, "run", lambda argv, **_: ran.append(argv))
    rival_vscode.setup.__wrapped__(False)
    assert ran == []
