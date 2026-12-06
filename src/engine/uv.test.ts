/**
 * Getting the `uv` Captain Grid builds with: which wheel, what is in it, and every
 * way fetching it can end, over a fake network and a fake disk, and then over
 * the real disk.
 *
 * What this layer can be wrong about is the reason: each way `uv` can be
 * unusable has to arrive as words that say what to do next, because the
 * output channel and the setup card are the only places a user will
 * see them.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { deflateRawSync } from "node:zlib";
import {
  UV_ARCHIVES,
  UV_VERSION,
  Unreachable,
  checkUv,
  describeInstaller,
  describeUv,
  extractMember,
  obtainUv,
  uvPath,
  uvTarget,
} from "./uv.ts";
import type { GivenUvSources } from "./uv.ts";
import { commandRunner, PROBE_TIMEOUT_MS } from "./probe.ts";
import type { Run } from "./probe.ts";
import type { StepEvent } from "./setup.ts";
import type { Cancellation } from "./supervise.ts";

const STORAGE = "/storage";

/** The lines the status-bar tooltip shows for `events`, each once, as it shows them. */
function said(events: StepEvent[]): string[] {
  const lines: string[] = [];
  for (const event of events) {
    const line = describeInstaller(event);
    if (line !== undefined && line !== lines.at(-1)) {
      lines.push(line);
    }
  }
  return lines;
}

/** Each installer step's state, in the order reported, a run of one state said once. */
function states(events: StepEvent[]): string[] {
  return events
    .map(({ state }) => state)
    .filter((state, at, all) => at === 0 || state !== all[at - 1]);
}

/** A `Run` that answers `uv --version` with exactly what it was built with. */
function answering(stdout: string, code = 0, stderr = ""): Run {
  return async () => ({ code, stdout, stderr });
}

const PINNED = answering(`uv ${UV_VERSION} (3c979abda 2026-09-04 aarch64-apple-darwin)\n`);

/**
 * A zip, as a wheel is one: each entry deflated unless it asks to be stored,
 * with a local header before its data and a central directory at the end.
 */
function zip(entries: Record<string, { data: Uint8Array; stored?: boolean }>): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, { data, stored }] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name);
    const body = stored ? Buffer.from(data) : deflateRawSync(data);
    const method = stored ? 0 : 8;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, body);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centrals.length / 2, 8);
  end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

const BINARY = new Uint8Array(Buffer.from("the uv binary"));

/** uv's wheel for a machine, laid out as PyPI serves it. */
function wheel(exe = "uv"): Uint8Array {
  return zip({
    [`uv-${UV_VERSION}.data/scripts/${exe}`]: { data: BINARY },
    [`uv-${UV_VERSION}.data/scripts/uvx`]: { data: new Uint8Array([1]) },
    [`uv-${UV_VERSION}.dist-info/licenses/LICENSE-MIT`]: {
      data: new Uint8Array([2]),
    },
  });
}

function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** A switch the test flips, shaped like the host's token. */
function switchable(): Cancellation & { cancel(): void } {
  const listeners = new Set<() => void>();
  let cancelled = false;
  return {
    get cancelled() {
      return cancelled;
    },
    onCancel(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    cancel() {
      cancelled = true;
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

/**
 * A machine with a disk held in a map, whose network serves `served` for every
 * URL — or, given a list, its entries in turn and then the last one again — and
 * whose pinned archives are at `hosts`, each with the checksum of `pinned`:
 * what it was asked is written down as it is asked.
 */
function machine(
  options: {
    served?: Uint8Array | Error | (Uint8Array | Error)[];
    pinned?: Uint8Array;
    disk?: Map<string, Uint8Array>;
    run?: Run;
    platform?: string;
    arch?: string;
    hosts?: string[];
  } = {},
) {
  const disk = options.disk ?? new Map<string, Uint8Array>();
  const served = [options.served ?? wheel()].flat();
  const pinned = options.pinned ?? wheel();
  const downloads: string[] = [];
  const modes = new Map<string, number>();
  const platform = options.platform ?? "darwin";
  const arch = options.arch ?? "arm64";
  const sources: GivenUvSources = {
    platform,
    arch,
    musl: false,
    archives: {
      [`${platform}-${arch}`]: (options.hosts ?? ["pypi.test"]).map((host) => ({
        url: `https://${host}/uv.whl`,
        sha256: sha256(pinned),
        member: `uv-${UV_VERSION}.data/scripts/${platform === "win32" ? "uv.exe" : "uv"}`,
      })),
    },
    download: async (url) => {
      downloads.push(url);
      const answer = served.length > 1 ? served.shift()! : served[0];
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    },
    exists: (path) => disk.has(path),
    executable: (path) => disk.has(path) && ((modes.get(path) ?? 0) & 0o111) !== 0,
    write: async (path, data, mode) => {
      disk.set(path, data);
      modes.set(path, mode);
    },
    rename: async (from, to) => {
      const data = disk.get(from);
      assert.ok(data, `nothing at ${from} to rename`);
      disk.set(to, data);
      modes.set(to, modes.get(from) ?? 0);
      disk.delete(from);
    },
    remove: async (path) => {
      disk.delete(path);
    },
    run: options.run ?? PINNED,
  };
  return { sources, disk, downloads, modes };
}

describe("uvTarget", () => {
  test("names the VS Code target for each machine Captain Grid runs on", () => {
    assert.equal(uvTarget("darwin", "arm64", false), "darwin-arm64");
    assert.equal(uvTarget("darwin", "x64", false), "darwin-x64");
    assert.equal(uvTarget("win32", "x64", false), "win32-x64");
    assert.equal(uvTarget("win32", "arm64", false), "win32-arm64");
    assert.equal(uvTarget("linux", "x64", false), "linux-x64");
    assert.equal(uvTarget("linux", "arm64", false), "linux-arm64");
  });

  test("tells musl from glibc", () => {
    assert.equal(uvTarget("linux", "x64", true), "alpine-x64");
    assert.equal(uvTarget("linux", "arm64", true), "alpine-arm64");
  });

  test("pins uv's release and its wheel for every target, and none for 32-bit ARM", () => {
    assert.deepEqual(Object.keys(UV_ARCHIVES).sort(), [
      "alpine-arm64",
      "alpine-x64",
      "darwin-arm64",
      "darwin-x64",
      "linux-arm64",
      "linux-x64",
      "win32-arm64",
      "win32-x64",
    ]);
    const version = UV_VERSION.replaceAll(".", "\\.");
    for (const [target, [release, wheel]] of Object.entries(UV_ARCHIVES)) {
      const exe = target.startsWith("win32") ? "uv.exe" : "uv";
      assert.match(
        release.url,
        new RegExp(
          `^https://github\\.com/astral-sh/uv/releases/download/${version}/uv-[^/]+\\.(tar\\.gz|zip)$`,
        ),
      );
      assert.match(
        wheel.url,
        new RegExp(
          `^https://files\\.pythonhosted\\.org/packages/.+/uv-${version}-py3-none-.+\\.whl$`,
        ),
      );
      assert.ok(release.member === exe || release.member.endsWith(`/${exe}`), release.member);
      assert.equal(wheel.member, `uv-${UV_VERSION}.data/scripts/${exe}`);
      for (const { sha256: digest } of [release, wheel]) {
        assert.match(digest, /^[0-9a-f]{64}$/);
      }
    }
    assert.equal(UV_ARCHIVES[uvTarget("linux", "arm", false)], undefined);
  });
});

describe("uvPath", () => {
  test("is under the storage directory, by version", () => {
    assert.equal(uvPath(STORAGE, "darwin"), join(STORAGE, "uv", UV_VERSION, "uv"));
  });

  test("is uv.exe on Windows", () => {
    assert.match(uvPath(STORAGE, "win32"), /uv[\\/][\d.]+[\\/]uv\.exe$/);
  });
});

describe("extractMember", () => {
  test("reads a deflated entry", () => {
    const data = new Uint8Array(Buffer.from("deflated ".repeat(100)));
    const archive = zip({
      "a/one": { data: new Uint8Array([9]) },
      "b/two": { data },
    });
    assert.deepEqual(extractMember(archive, "b/two"), data);
  });

  test("reads a stored entry", () => {
    const data = new Uint8Array([1, 2, 3]);
    assert.deepEqual(extractMember(zip({ kept: { data, stored: true } }), "kept"), data);
  });

  test("reads an entry from a gzipped tar, as uv's releases are outside Windows", (t) => {
    if (process.platform === "win32") {
      return t.skip("builds the archive with tar");
    }
    const directory = mkdtempSync(join(tmpdir(), "captain-grid-tar-"));
    mkdirSync(join(directory, "uv-aarch64-apple-darwin"));
    writeFileSync(join(directory, "uv-aarch64-apple-darwin", "uvx"), "the uvx binary");
    writeFileSync(join(directory, "uv-aarch64-apple-darwin", "uv"), BINARY);
    execFileSync("tar", ["czf", "uv.tar.gz", "uv-aarch64-apple-darwin"], {
      cwd: directory,
    });
    const archive = new Uint8Array(readFileSync(join(directory, "uv.tar.gz")));
    assert.deepEqual(extractMember(archive, "uv-aarch64-apple-darwin/uv"), BINARY);
    assert.equal(extractMember(archive, "uv-aarch64-apple-darwin/uvw"), undefined);
  });

  test("finds nothing for a name the archive does not hold, or in what is not a zip", () => {
    assert.equal(extractMember(zip({ here: { data: BINARY } }), "there"), undefined);
    assert.equal(extractMember(new Uint8Array(Buffer.from("not a zip")), "here"), undefined);
  });
});

describe("obtainUv", () => {
  test("downloads the pinned wheel and puts its uv in storage, executable", async () => {
    const { sources, disk, downloads, modes } = machine();
    const reported: StepEvent[] = [];
    const uv = await obtainUv(STORAGE, sources, (event) => reported.push(event));
    const path = uvPath(STORAGE, "darwin");
    assert.deepEqual(uv, { found: true, path, version: UV_VERSION });
    assert.deepEqual(downloads, ["https://pypi.test/uv.whl"]);
    assert.deepEqual(disk.get(path), BINARY);
    assert.equal((modes.get(path) ?? 0) & 0o111, 0o111);
    assert.deepEqual([...disk.keys()], [path]);
    assert.deepEqual(said(reported), [`Downloading uv ${UV_VERSION} from pypi.test`]);
  });

  test("reports the installer step going now and then done, with the bytes of its download", async () => {
    const { sources } = machine();
    const served = sources.download!;
    const reported: StepEvent[] = [];
    await obtainUv(
      STORAGE,
      {
        ...sources,
        download: async (url, cancellation, arrived) => {
          arrived?.(6_100_000, 17_238_363);
          return served(url, cancellation);
        },
      },
      (event) => reported.push(event),
    );
    assert.ok(reported.every(({ step }) => step === "installer"));
    assert.deepEqual(states(reported), ["now", "done"]);
    assert.ok(
      reported.some(({ received, total }) => received === 6_100_000 && total === 17_238_363),
    );
  });

  test("a uv that cannot be had fails the installer step", async () => {
    const { sources } = machine({ served: new Error("the server answered 404 Not Found") });
    const reported: StepEvent[] = [];
    await obtainUv(STORAGE, sources, (event) => reported.push(event));
    assert.deepEqual(states(reported), ["now", "failed"]);
  });

  test("takes uv.exe out of a Windows wheel", async () => {
    const { sources, disk } = machine({
      served: wheel("uv.exe"),
      pinned: wheel("uv.exe"),
      platform: "win32",
      arch: "x64",
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, true);
    assert.deepEqual(disk.get(uvPath(STORAGE, "win32")), BINARY);
  });

  test("uses the uv already in storage without downloading", async () => {
    const path = uvPath(STORAGE, "darwin");
    const { sources, downloads, modes } = machine({
      disk: new Map([[path, BINARY]]),
    });
    modes.set(path, 0o755);
    const reported: StepEvent[] = [];
    const uv = await obtainUv(STORAGE, sources, (event) => reported.push(event));
    assert.equal(uv.found, true);
    assert.deepEqual(downloads, []);
    assert.deepEqual(said(reported), []);
    assert.deepEqual(states(reported), ["now", "done"]);
  });

  test("downloads again over a uv in storage that does not answer as the pinned one", async () => {
    const path = uvPath(STORAGE, "darwin");
    let calls = 0;
    const { sources, downloads, modes } = machine({
      disk: new Map([[path, new Uint8Array([0])]]),
      // The damaged one says nothing useful; the fresh one answers.
      run: async () =>
        calls++ === 0
          ? { code: 1, stdout: "", stderr: "Exec format error" }
          : { code: 0, stdout: `uv ${UV_VERSION}\n`, stderr: "" },
    });
    modes.set(path, 0o755);
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, true);
    assert.equal(downloads.length, 1);
  });

  test("refuses a download whose checksum is not the pinned one, and keeps none of it", async () => {
    const { sources, disk } = machine({
      served: wheel(),
      pinned: new Uint8Array([7]),
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, false);
    assert.match(describeUv(uv), /checksum/);
    assert.match(describeUv(uv), /https:\/\/pypi\.test\/uv\.whl/);
    assert.equal(disk.size, 0);
  });

  test("says what to do when the network cannot be reached, after trying three times", async () => {
    const { sources, downloads } = machine({
      served: new Unreachable("getaddrinfo ENOTFOUND pypi.test"),
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, false);
    assert.equal(uv.found === false && uv.offline, true);
    assert.equal(downloads.length, 3);
    const line = describeUv(uv);
    assert.match(line, new RegExp(`uv ${UV_VERSION.replaceAll(".", "\\.")}`));
    assert.match(line, /3 tries/);
    assert.match(line, /ENOTFOUND/);
    assert.match(line, /online/);
    assert.match(line, /proxy/);
  });

  test("tries a download that stalled again, and keeps the one that arrives", async () => {
    const reports: StepEvent[] = [];
    const { sources, disk, downloads } = machine({
      served: [new Unreachable("nothing arrived for 30 seconds"), wheel()],
    });
    const uv = await obtainUv(STORAGE, sources, (event) => reports.push(event));
    assert.equal(uv.found, true);
    assert.equal(downloads.length, 2);
    assert.deepEqual(disk.get(uvPath(STORAGE, "darwin")), BINARY);
    assert.deepEqual(said(reports), [
      `Downloading uv ${UV_VERSION} from pypi.test`,
      `Downloading uv ${UV_VERSION} from pypi.test, try 2 of 3`,
    ]);
  });

  test("carries what the server said when it answered with an error, and asks it once", async () => {
    const { sources, downloads } = machine({
      served: new Error("the server answered 404 Not Found"),
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, false);
    assert.equal(downloads.length, 1);
    assert.match(describeUv(uv), /404 Not Found/);
    assert.doesNotMatch(describeUv(uv), /online/);
  });

  test("says how much of the wheel has arrived, once per tenth of a megabyte", async () => {
    const reports: StepEvent[] = [];
    const { sources } = machine();
    const served = sources.download!;
    await obtainUv(
      STORAGE,
      {
        ...sources,
        download: async (url, cancellation, arrived) => {
          arrived?.(1_000, 17_238_363);
          arrived?.(2_000, 17_238_363);
          arrived?.(6_100_000, 17_238_363);
          return served(url, cancellation);
        },
      },
      (event) => reports.push(event),
    );
    assert.deepEqual(said(reports), [
      `Downloading uv ${UV_VERSION} from pypi.test`,
      `Downloading uv ${UV_VERSION} from pypi.test (0.0 of 17.2 MB)`,
      `Downloading uv ${UV_VERSION} from pypi.test (6.1 of 17.2 MB)`,
    ]);
  });

  test("says how much has arrived when the server does not say how much is coming", async () => {
    const reports: StepEvent[] = [];
    const { sources } = machine();
    const served = sources.download!;
    await obtainUv(
      STORAGE,
      {
        ...sources,
        download: async (url, cancellation, arrived) => {
          arrived?.(6_100_000, undefined);
          return served(url, cancellation);
        },
      },
      (event) => reports.push(event),
    );
    assert.deepEqual(said(reports), [
      `Downloading uv ${UV_VERSION} from pypi.test`,
      `Downloading uv ${UV_VERSION} from pypi.test (6.1 MB)`,
    ]);
  });

  test("takes uv from the next host when the first answers with an error", async () => {
    const reports: StepEvent[] = [];
    const { sources, disk, downloads } = machine({
      hosts: ["github.test", "pypi.test"],
      served: [new Error("the server answered 404 Not Found"), wheel()],
    });
    const uv = await obtainUv(STORAGE, sources, (event) => reports.push(event));
    assert.equal(uv.found, true);
    assert.deepEqual(downloads, ["https://github.test/uv.whl", "https://pypi.test/uv.whl"]);
    assert.deepEqual(disk.get(uvPath(STORAGE, "darwin")), BINARY);
    assert.deepEqual(said(reports), [
      `Downloading uv ${UV_VERSION} from github.test`,
      `Downloading uv ${UV_VERSION} from pypi.test, try 2 of 3`,
    ]);
  });

  test("takes uv from the next host when the first serves something else", async () => {
    const { sources, downloads } = machine({
      hosts: ["github.test", "pypi.test"],
      served: [new Uint8Array([7]), wheel()],
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, true);
    assert.equal(downloads.length, 2);
  });

  test("goes between hosts while connections fail, and says so after three tries", async () => {
    const { sources, downloads } = machine({
      hosts: ["github.test", "pypi.test"],
      served: new Unreachable("nothing arrived for 30 seconds"),
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, false);
    assert.deepEqual(downloads, [
      "https://github.test/uv.whl",
      "https://pypi.test/uv.whl",
      "https://github.test/uv.whl",
    ]);
    assert.match(describeUv(uv), /3 tries/);
  });

  test("stops once every host has answered with an error", async () => {
    const { sources, downloads } = machine({
      hosts: ["github.test", "pypi.test"],
      served: new Error("the server answered 404 Not Found"),
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, false);
    assert.equal(downloads.length, 2);
    assert.match(describeUv(uv), /404 Not Found/);
  });

  test("names the machine it has no uv for, without downloading", async () => {
    const { sources, downloads } = machine();
    const uv = await obtainUv(STORAGE, {
      ...sources,
      platform: "linux",
      arch: "arm",
    });
    assert.equal(uv.found, false);
    assert.match(describeUv(uv), /linux-arm/);
    assert.deepEqual(downloads, []);
  });

  test("says so when the wheel holds no uv", async () => {
    const empty = zip({ other: { data: BINARY } });
    const { sources, disk } = machine({ served: empty, pinned: empty });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, false);
    assert.match(describeUv(uv), /holds no/);
    assert.equal(disk.size, 0);
  });

  test("stops when cancelled during the download, tries no more, and keeps nothing", async () => {
    const cancellation = switchable();
    const { sources, disk } = machine();
    let tries = 0;
    const reported: StepEvent[] = [];
    const uv = await obtainUv(
      STORAGE,
      {
        ...sources,
        download: async () => {
          tries++;
          cancellation.cancel();
          throw new Unreachable("aborted");
        },
      },
      (event) => reported.push(event),
      cancellation,
    );
    assert.equal(uv.found, false);
    assert.equal(tries, 1);
    assert.equal(disk.size, 0);
    // A cancel is how setup ended, not a failure of this step.
    assert.deepEqual(states(reported), ["now"]);
  });

  test("hands the cancellation to the download so it can abort the request", async () => {
    const cancellation = switchable();
    let handed: Cancellation | undefined;
    const { sources } = machine();
    await obtainUv(
      STORAGE,
      {
        ...sources,
        download: async (_url, given) => {
          handed = given;
          return wheel();
        },
      },
      undefined,
      cancellation,
    );
    assert.equal(handed, cancellation);
  });

  test("says why a downloaded uv did not run", async () => {
    const { sources } = machine({
      run: answering("", 1, "cannot execute binary file"),
    });
    const uv = await obtainUv(STORAGE, sources);
    assert.equal(uv.found, false);
    assert.match(describeUv(uv), /cannot execute binary file/);
  });
});

describe("describeUv", () => {
  test("reports the version and where it is", () => {
    assert.equal(
      describeUv({
        found: true,
        path: "/storage/uv/0.12.10/uv",
        version: "0.12.10",
      }),
      "uv 0.12.10 at /storage/uv/0.12.10/uv",
    );
  });
});

describe("checkUv over the real disk", () => {
  const run = commandRunner(PROBE_TIMEOUT_MS, tmpdir());

  /** A storage directory with a file where uv goes, made by `place`. */
  function stored(place: (path: string) => void): string {
    const storage = mkdtempSync(join(tmpdir(), "captain-grid-uv-"));
    const path = uvPath(storage);
    mkdirSync(dirname(path), { recursive: true });
    place(path);
    return path;
  }

  test("runs the uv this repo develops with and reads its version", async (t) => {
    let onPath: string;
    try {
      onPath = execFileSync(process.platform === "win32" ? "where" : "which", ["uv"], {
        encoding: "utf8",
      }).split(/\r?\n/)[0];
    } catch {
      return t.skip("no uv on PATH");
    }
    const uv = await checkUv(
      stored((path) => symlinkSync(onPath, path)),
      { run },
    );
    assert.equal(uv.found, true);
    assert.match(uv.found ? uv.version : "", /^\d+\.\d+\.\d+/);
  });

  test("finds a file without its executable bit and says so", async (t) => {
    if (process.platform === "win32") {
      return t.skip("Windows has no executable bit");
    }
    const path = stored((at) => writeFileSync(at, "#!/bin/sh\necho uv 0.0.0\n", { mode: 0o644 }));
    assert.match(describeUv(await checkUv(path, { run })), /not executable/);
  });

  test("says why a binary for another machine did not run", async (t) => {
    if (process.platform === "win32") {
      return t.skip("Windows has no executable bit");
    }
    // An ELF header on a Mac, or a Mach-O one on Linux: not this machine's.
    const foreign = process.platform === "darwin" ? "\x7fELF\x02\x01\x01" : "\xcf\xfa\xed\xfe";
    const line = describeUv(
      await checkUv(
        stored((path) => writeFileSync(path, foreign, { mode: 0o755 })),
        { run },
      ),
    );
    assert.match(line, /did not run/);
    assert.doesNotMatch(line, /no output/);
  });

  test("does not take something that is not uv for uv", async () => {
    const uv = await checkUv("/anywhere/uv", {
      exists: () => true,
      executable: () => true,
      run: answering("hello\n"),
    });
    assert.equal(uv.found, false);
    assert.match(describeUv(uv), /hello/);
  });
});
