# uv comes from its GitHub release first, and from PyPI when GitHub will not give it

ADR-0035 downloads the pinned `uv` from its PyPI wheel. **The first build now asks uv's GitHub release archive for the target first and its PyPI wheel second, each pinned by URL and sha256, and takes uv from whichever gives it.** The rest of ADR-0035 (downloaded by the first build, into global storage, over `node:https`, written and renamed into place) stands.

## Why

On the dev machine's connection (2026-09-22), `files.pythonhosted.org` delivered the 17 MB darwin-arm64 wheel in under a second twice, then four fetches in a row got 0.15–0.86 MB in 20 seconds, and one left to run was unfinished after 400. The same moment GitHub gave the 16.5 MB release archive in under a second four times out of four. A first build that shows "Downloading uv" for minutes reads as broken, however much it says has arrived.

## How

- **Two archives per target, in order.** `UV_ARCHIVES` in `uv.ts` maps each VS Code target to uv's release archive, then its wheel, each with its sha256 (the release's from the `.sha256` Astral publishes beside it) and the path of `uv` inside it. The binary is the same either way: ADR-0035 checked each wheel's against the release's byte for byte.
- **Two formats.** The releases are gzipped tars, except Windows's, which are zips like a wheel. `extractMember` tells them apart by gzip's first two bytes and reads just enough of each.
- **Redirects followed.** GitHub sends a release download on to its asset host; `httpsDownload` follows a redirect to another https URL, up to five.
- **Asked in turn.** A host that answers with an error, or with bytes that do not match the pin, is not asked again. One whose connection failed or went quiet goes to the back of the line, until three downloads have been started. So an unreachable network still costs three tries, now alternating hosts.
- **The notification names the host**: "Downloading uv 0.12.10 from github.com (4.0 of 16.5 MB)", so a slow host is visible in the log.

**Considered Options**: Astral's install script (`curl … install.sh | sh`, `irm … install.ps1 | iex`; rejected: it installs into the user's `~/.local/bin` and edits their shell profile, runs whatever script is served at that moment instead of a pinned checksum, and its Windows form needs an execution-policy bypass that managed machines block. It downloads from GitHub anyway, so it would not have been faster than asking GitHub directly); GitHub only (rejected: PyPI stays as a second host for networks that block GitHub's asset host); keep PyPI first (rejected: the numbers above).

**Consequences**: Moving uv's version now means sixteen pins in `src/engine/uv.ts`, eight releases and eight wheels. The polars and fastexcel wheels the build installs through `uv` still come from `files.pythonhosted.org` (the CPython comes from GitHub), so on a connection like the one above that step is still slow.
