# uv is downloaded by the first build, not shipped in the package

ADR-0034 bundled `uv`: one `.vsix` per VS Code target, each carrying that target's binary at `bin/uv`. **That section is superseded. Captain Grid ships one platform-independent package with no `uv` in it, and the first build of the [[managed environment]] downloads the pinned `uv` into the extension's global storage before it runs it.** The rest of ADR-0034 (the environment Captain Grid owns, the pins, no escape-hatch interpreter) stands.

## What bundling cost

Eight packages, each 16–21 MB, where there had been one of 128 KB, and a build matrix to make them. And a binary Captain Grid redistributes is a binary whose licence Captain Grid has to carry: uv is MIT OR Apache-2.0, so each package had to ship uv's licence texts, its SBOM of 558 crates and a notices file written from it, and the question of how complete those notices had to be stayed open.

## Why the objection to fetching no longer holds

ADR-0034 rejected a fetched `uv` because it would be "a bootstrap that fails before there is anything to report it through", with its own code path, its own message and its own retry. That is only true if the fetch happens outside the build. **It happens inside it:** fetching `uv` is the first step of the build, in the same progress notification, under the same lock across windows, cancelled by the same button, and its failures come back as the build's `failed` with a sentence, so they reach the same log, the same error notification and the same Retry. There is no second failure surface, only one more step in the first.

The offline argument never favoured bundling. ADR-0034 said so itself: the first build downloads a CPython from GitHub and polars from PyPI whatever we do, so a machine that cannot reach the network has no working Captain Grid either way. `uv` adds 17–23 MB to a first build that already downloads about 73 MB.

## How

- **From PyPI, as a wheel.** *(Superseded by [ADR-0036](0036-uv-comes-from-github-first.md): uv's GitHub release is asked first, and the wheel second.)* `uv.ts` pins, for each of the eight targets, the URL of uv's wheel on `files.pythonhosted.org` and its sha256. The binary inside each wheel is byte for byte the one in uv's GitHub release archive for that target (checked for all eight at 0.12.10). A wheel is a zip on every platform, so the extension opens one format with a small reader over `zlib`, rather than zip on Windows and tar.gz everywhere else. PyPI is also a host the build must reach anyway for polars.
- **Over `node:https`**, which VS Code routes through the user's proxy settings.
- **Into `<globalStorage>/uv/<version>/`**, written under a temporary name and renamed into place, so an interrupted download never leaves a `uv` that half-runs. One already there is used if `uv --version` answers as the pinned version, and downloaded again otherwise. A Captain Grid that moves the pin fetches the new `uv` beside the old one.
- **Only by a build.** A machine whose environment is already current never downloads `uv`, and activation no longer looks for it.

Because the user's machine downloads uv from PyPI, where Astral publishes it with its licences and SBOM, Captain Grid no longer redistributes it, and the package carries no notices for it.

**Considered Options**: keep bundling with notices (rejected: eight packages and licence upkeep in return for an offline first run that bundling never delivered); fetch uv's GitHub release archives (rejected: two archive formats to open, and GitHub is a different host from the one polars comes from); use a `uv` already on `PATH` when there is one (rejected: an unpinned `uv` is the unpinned-tool problem ADR-0034 exists to remove); drop `uv` and fetch a standalone CPython and use its own `pip` (rejected: it reimplements the Python download and the lock install that `uv` already does, as more code to own).

**Consequences**: `make package` builds one `.vsix` again, and `scripts/uv.py`, `make uv` and the per-target `package-%` targets are gone. The Extension Development Host needs no setup step, because it downloads uv like any install. A first build shows one more step, "Downloading uv 0.12.10". Moving uv's version now means editing `UV_VERSION` and the eight wheel pins in `src/engine/uv.ts`.
