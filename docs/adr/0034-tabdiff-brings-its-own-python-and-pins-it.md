# Captain Grid brings its own Python, and pins it

ADR-0011 chose to reuse the user's own interpreter — discovered "through the `ms-python.python` extension's active-environment API" — and listed "bundling our own Python runtime or venv" among the rejected options, *for now*, to be revisited "if support burden demands it". It has. **Captain Grid now builds and owns a private Python environment that nothing else uses — the [[managed environment]]: one pinned CPython, one pinned polars, one pinned fastexcel, built by `uv`, used for every engine process and for nothing else.** That part of ADR-0011 is superseded; the rest of it stands.

## A guest cannot pin

`pyproject.toml` asks for `polars>=1.37.1` and that floor is not carelessness — it is the only honest thing a guest can ask for. `install.ts` installs the engine's dependencies *into the environment the user selected*, so `polars==1.42.2` written there would downgrade or break work that has nothing to do with Captain Grid. A floor is what is left, and a floor means the engine has to work on every polars above it.

The rent is visible in the repo. `make test-polars` fetches the last ten polars releases from PyPI and runs the whole suite against each, with `make test_polars_one_version` beside it to chase a single one and a comment recording that 1.36.1 does not work. `engine/tabdiff_engine/proposal.py:56` carries `_HAS_NATIVE_IS_SORTED`, one branch for new polars and one for old, and `engine/tests/test_scaling.py:485` a `horizontal_extend` try/except of the same kind. And CLAUDE.md instructs every contributor to keep writing more of them, forever.

**Owning the environment is what makes a pin honest.** The versions the engine runs on become the versions it was tested on, exactly, on every machine. One polars, one code path, one sweep.

## The larger half is that the user brings nothing

`uv` fetches a standalone CPython itself, so the pin is not the whole prize. ADR-0011 accepted "a whole failure surface it did not have — no interpreter, wrong version, missing packages, an environment the user changes underneath a running comparison", and observed that this surface "is what every new user meets first". Most of it stops being reachable. The three states `environment.ts` enumerates — `no-interpreter`, `unsupported-version`, `missing-packages` — describe an environment Captain Grid does not build; the environment Captain Grid does build has the packages because building it is installing them, and has the version because the version is written down. What is left is one state, in one place: the environment is not built yet, or could not be.

## Which Python, which polars

**Python 3.14, polars 1.44.2, fastexcel 0.21.0.** The Python follows `.python-version` rather than sitting a minor behind, and the reason is that on this stack the interpreter minor constrains almost nothing. Asked on 2026-09-21, PyPI says:

| package | latest | wheels |
|---|---|---|
| `polars` | 1.44.2 | `py3-none-any` — pure Python, over `polars-runtime-32` |
| `polars-runtime-32` | 1.44.2 | one `cp310-abi3` wheel per platform, 43.3–51.3 MB |
| `fastexcel` | 0.21.0 | one `cp310-abi3` wheel per platform, 3.0–4.0 MB |
| `pyarrow` | 25.0.1 | one wheel per platform **per interpreter minor**, `cp310` through `cp314`, 27.8–53.2 MB |

polars' binary and fastexcel are both `abi3` from 3.10 up: a single wheel serves every CPython from 3.10 to 3.14 and to whatever comes next, so the choice of minor buys no wheel availability and costs none. pyarrow is the one package keyed to the minor, and it publishes `cp314` wheels for every platform it publishes for at all. Nothing argues for 3.13, so the shipped environment is the one the repo develops on.

**The pinned manifest holds polars and fastexcel, and not pyarrow.** `pyarrow` is in `pyproject.toml`'s dependencies and in `REQUIRED_PACKAGES`, and nothing imports it: no module under `engine/` does, and outside those two lists the repo names it only in `uv.lock` and a docstring in `errors.py`. Checked rather than assumed — in a 3.14 virtualenv holding polars 1.44.2 and fastexcel 0.21.0 and nothing else, `pytest engine/tests` reports **708 passed, 1 failed, 4 skipped**, and the one failure is `test_the_handshake_names_the_versions_a_front_end_has_to_check`, which reads `tabdiff-engine`'s own distribution metadata and finds none because that run put the engine on `PYTHONPATH` without installing it. Nothing to do with pyarrow.

Dropping it is worth more than the 36 MB a wheel weighs. **pyarrow publishes no `win_arm64` wheel at any interpreter version**, where polars and fastexcel both do; a manifest that keeps pyarrow is a manifest that cannot be built on Windows on ARM, which is the platform ADR-0011 went out of its way to say the move to Python had won back. Ticket 02 writes the manifest; this is the evidence it writes it from.

## Bundled `uv`, one VSIX per target

> **Superseded by [ADR-0035](0035-uv-is-downloaded-not-bundled.md):** uv is downloaded by the first build, and one platform-independent package ships.

VS Code has looked for a package matching the current platform since 1.61, and `vsce package --target` builds one; the nine desktop targets are `win32-x64`, `win32-arm64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, `linux-arm64`, `linux-armhf`, `alpine-x64` and `alpine-arm64`. So bundling means one `uv` per package, not all of them. **Measured on 2026-09-21:**

| | size |
|---|---|
| today's `.vsix` (platform-independent) | 128.18 KB, 25 files |
| `uv` 0.12.10, darwin-arm64, on disk | 36.30 MB |
| the same binary, deflated into a zip as a VSIX holds it | 16.34 MB |
| upstream `uv` 0.12.17 release archives, across the nine targets | 16.9–22.6 MB |

A darwin-arm64 VSIX therefore goes from 0.13 MB to about 16.5 MB, and the user downloads one of them rather than nine. `uvx` is not bundled; only `uv` is, and only the `uv` the release was built and tested with.

**What bundling does not buy is an offline first run**, and saying so is the point. The environment itself is fetched whatever we do: on darwin-arm64 the first build downloads a 26.5 MB standalone CPython 3.14.7 from `astral-sh/python-build-standalone`, a 43.3 MB `polars-runtime-32` wheel and a 3.3 MB fastexcel wheel — roughly 73 MB — and leaves 68 MB of interpreter and a 169 MB environment on disk, of which 152 MB is polars' Rust core. A network that cannot reach GitHub releases and PyPI has no working Captain Grid either way.

So bundling is decided on a different argument: **a fetched `uv` is a bootstrap that fails before there is anything to report it through.** A download that fails while building the environment is the state this ADR leaves in place, with a name, a message and a retry. A download that fails while acquiring the tool that builds environments is a second, earlier failure of the same shape, with its own code path, its own message and its own retry — bought for 16 MB of a package the marketplace serves once. The bundled binary is also the same `uv` the release was tested with, which is the pin argument again, one level down.

`linux-armhf` gets no package: polars publishes no armv7 wheel, so there is nothing to build there. Whether a platform-independent VSIX still ships as a fallback — with no `uv` in it, and therefore a fetch — is packaging's question (ticket 03), not this ADR's. Ticket 03 settled it: **none ships.** `uv` 0.12.10 publishes a build for every one of the eight remaining targets, `win32-arm64` included, so there is no platform a fallback would serve.

## There is no setting that points Captain Grid at another interpreter

**The managed environment is the only environment.** No setting names an interpreter, and the `ms-python.python` active-environment API is not consulted, not as a default and not as an override.

An escape hatch would be cheap to add and is refused deliberately, because it is not cheap to keep. A user-chosen interpreter is an interpreter of unknown version holding an unknown polars, which is the whole of what this ADR is retiring: `python-extension.ts`, the version range in `environment.ts`, the `unsupported-version` and `missing-packages` states, the offer to install, the ten-release sweep and every `_HAS_NATIVE_IS_SORTED` would all stay alive to serve it — and they would be alive on a path almost nobody takes and nobody tests. A bug reproducible only under the escape hatch is a bug reported against a Captain Grid we did not ship.

This is the decision ticket 06 is shaped by: the version-range code is a deletion, not a branch that survives behind a flag.

## What is not superseded

ADR-0011 is overturned in one paragraph and stands in the rest. The engine is still a Python process speaking JSON-RPC over stdio in windows (ADR-0018), one process per comparison, dying with the tab. The engine still ships as **source on `PYTHONPATH`** rather than being installed into the environment — what moves is only which interpreter runs it, and the managed environment holds the engine's dependencies exactly as the user's did. The ban on per-row Python is untouched, as is everything ADR-0015 and ADR-0020 build on it.

**CLAUDE.md's multi-version polars instruction retires here**; the shims it produced retire in ticket 06. The two are separated on purpose, so that the instruction stops generating new ones the moment this is written down, without waiting for `_HAS_NATIVE_IS_SORTED` in `proposal.py` and the `horizontal_extend` try/except in `engine/tests/test_scaling.py` to be taken out. The rest of the Polars section — expressions over loops, the named function over the operators that spell it out — is unaffected.

**Considered Options**: keeping the guest arrangement and paying the floor (rejected — it is the cost this ADR exists to stop paying, and it grows with every polars release); a guest arrangement with a *narrow* range, say the last two minors (rejected — it is the same multi-version code with a shorter sweep, and it turns a user's working environment into an unsupported one on a schedule polars sets); vendoring a Python runtime in the VSIX rather than fetching one (rejected — a standalone CPython is 26 MB compressed and a polars runtime 43 MB more, against a `uv` that fetches both and is 16 MB; and a vendored runtime is a runtime we patch for CVEs ourselves); `pip` and `venv` from a system Python instead of `uv` (rejected — it needs a Python to exist before it can make one, which is the requirement being removed); a setting naming the user's own interpreter as an escape hatch (rejected above); fetching `uv` on first run (rejected above).

**Consequences**: `python-extension.ts` and the version-range half of `environment.ts` lose their reason to exist, and `install.ts`'s `pip install` into someone else's environment goes with them (ticket 06). `pyproject.toml`'s deliberately broad floor becomes a pin, and its comment explaining the floor becomes wrong (ticket 02). `make test-polars` and `make test_polars_one_version` have one version to sweep and so nothing to sweep. The build gains a matrix: nine packages where there was one, each carrying a binary, which is new work for release and new bytes for the marketplace. **The first comparison on a fresh install is slower than it has ever been** (amended by [ADR-0080](0080-setup-starts-when-the-extension-starts-and-shows-in-the-tab.md): setup now starts when the extension starts, and shows in the tab) — an environment has to be built before an engine can start — and that wait is a first-class state the user is told about rather than a hang; the stories in the spec turn on it. Captain Grid also gains something it did not have: a directory of its own on the user's disk, roughly 240 MB of interpreter and installed packages, which has to be found again on the next launch, rebuilt when the extension updates past it, and repaired when it is half-written (ticket 07). **This amends ADR-0018's closed set of error codes**: `interpreter` and `missing_package` name failures of an environment Captain Grid no longer borrows, and an environment that cannot be built or downloaded needs a code of its own. Which code, and whether the two old ones go or are renamed, is ticket 05's and 06's to settle. And `win32-arm64` becomes reachable in fact rather than in principle, provided the manifest does not carry pyarrow.
