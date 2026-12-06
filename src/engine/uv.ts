/**
 * The `uv` Captain Grid builds with: which one, fetching it, and whether it runs.
 *
 * ADR-0035 downloads `uv` rather than shipping it inside the package. It is
 * fetched by the first build that needs it, as one more step of that build, so
 * a download that fails is told the way the rest of the build's failures are —
 * on the setup card, in the log, with a retry — and a machine whose
 * environment is already built never fetches it at all.
 *
 * It comes from uv's GitHub release, and from its PyPI wheel when GitHub will
 * not give it, each pinned by URL and checksum (ADR-0036): the binary in each
 * wheel is the one in the matching release archive byte for byte, so either
 * host gives the same uv. It lands under the extension's global storage, by
 * version, so a Captain Grid that moves the pin fetches the new one beside the old.
 *
 * Every reason it can be unusable is written as what to do next rather than as
 * what went wrong, because the log and the setup card are all a user will
 * ever see of it.
 */
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync } from "node:fs";
import { chmod, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { get } from "node:https";
import { dirname, join } from "node:path";
import { gunzipSync, inflateRawSync } from "node:zlib";
import type { Run } from "./probe.ts";
import type { ReportStep, StepProgress } from "./setup.ts";
import type { Cancellation } from "./supervise.ts";

/** The uv every build runs. Moving it means new archives below, checked as these were. */
export const UV_VERSION = "0.12.10";

/** Where an archive holding uv is, what it must hash to, and uv's path inside it. */
export type Archive = { url: string; sha256: string; member: string };

/**
 * uv's GitHub release archive for a Rust target triple: a zip on Windows and a
 * gzipped tar elsewhere, with the checksum from the `.sha256` beside it.
 */
function release(triple: string, sha256: string): Archive {
  const windows = triple.endsWith("-windows-msvc");
  return {
    url: `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-${triple}.${windows ? "zip" : "tar.gz"}`,
    sha256,
    member: windows ? "uv.exe" : `uv-${triple}/uv`,
  };
}

/** uv's PyPI wheel at `url`, which keeps the binary among the wheel's scripts. */
function wheel(url: string, sha256: string): Archive {
  const exe = url.includes("-win_") ? "uv.exe" : "uv";
  return { url, sha256, member: `uv-${UV_VERSION}.data/scripts/${exe}` };
}

/**
 * VS Code target -> where its uv is, in the order they are asked: uv's GitHub
 * release, then its wheel from https://pypi.org/pypi/uv/0.12.10/json.
 *
 * GitHub comes first because PyPI's file host can crawl where GitHub does not:
 * on the dev machine's connection (2026-09-22) four of six fetches of the
 * darwin-arm64 wheel got under 1 MB in 20 seconds while GitHub gave the whole
 * archive in under a second four times out of four.
 *
 * alpine-arm64 takes the one aarch64 wheel that is also tagged musllinux, and
 * linux-arm64 the manylinux_2_28 one: each holds the same binary as uv's own
 * release archive for that target. There is none for 32-bit ARM, where polars
 * publishes no wheel either (ADR-0034).
 */
export const UV_ARCHIVES: Readonly<Record<string, readonly Archive[]>> = {
  "darwin-arm64": [
    release(
      "aarch64-apple-darwin",
      "51c6170e8e3a01cef9f33b94f582b7b81ac65046f55d40afb35f9cff5a68c179",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/04/2e/5614e9a940fe1bf291342410b2cde9fe35a1430135ae7434ea8fd67033f8/uv-0.12.10-py3-none-macosx_11_0_arm64.whl",
      "5dc26c73826d2119292d49d71c5a9d5ba9dd97dd02459d816b8226f47f3dc6bd",
    ),
  ],
  "darwin-x64": [
    release(
      "x86_64-apple-darwin",
      "5296d5aa2b9143360405eea866f8ef4d5dc8986b164eb0dc35e8f876a9304d30",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/ab/4d/ef846ec0a4dfa8d4f47b96a87a1e331143be5a045c28c8b4b0374946455f/uv-0.12.10-py3-none-macosx_10_12_x86_64.whl",
      "7e3a70d9dff95481afccd7d41e7ec42fdc230d53487b3e7e633f9b35610401b5",
    ),
  ],
  "win32-arm64": [
    release(
      "aarch64-pc-windows-msvc",
      "ee985c51c0c9c1f82267a5d80f959b34a7ff888c109182bd3b2b35c4661bbcde",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/84/10/fa542546044f783060d09a624f9964b595c0a0713cf2d89ade69c6667d8b/uv-0.12.10-py3-none-win_arm64.whl",
      "4f097c6b7f63eceb3faf5102009f9a8cc22fd7d8a341858d2fd540f46a592f7a",
    ),
  ],
  "win32-x64": [
    release(
      "x86_64-pc-windows-msvc",
      "f65744f94072152b1f86ba2aace4d01f1124d9a8ecb235805039e3718c36cac2",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/a6/88/e980985d93283c546374b6b9dfa486a28091c4c056226711e31bb0f722d1/uv-0.12.10-py3-none-win_amd64.whl",
      "2ad71395c31b5db20c56327f62ee0299f75833308d4413284aba87324d092afa",
    ),
  ],
  "linux-arm64": [
    release(
      "aarch64-unknown-linux-gnu",
      "9ff6b9d4665edcdd3a88dcc73cd1eb641754deb927f14e8c62ebfde6bf4f5f5e",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/7a/20/acebfb5fc01b29cce5e68b4824fa451d5fb1e569bb2579bcc7233583a894/uv-0.12.10-py3-none-manylinux_2_28_aarch64.whl",
      "5c0bcf0598742eb417f1aa41ec82f0d89bd7b7f42d0a519bea495a9419d8d8ee",
    ),
  ],
  "linux-x64": [
    release(
      "x86_64-unknown-linux-gnu",
      "173d95a0c32d18c896c46ba6fafbf3cf9c14ab74b033f81b76c883ef492a976b",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/f0/41/f0e14ba1f881f7126152dcaf04119b3a2bd7566ba1cac1d22834bd134cbf/uv-0.12.10-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl",
      "f7d6248ad9f2d282fea795f248da8fa666ab382df50d8385bd98e01049440a0c",
    ),
  ],
  "alpine-arm64": [
    release(
      "aarch64-unknown-linux-musl",
      "3983cb642fae84eab33756109bb266f126eb61763d8d220dd662af589c5b3da5",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/d1/03/e71936935b8ac26390b280e102b9db823e90adb1134f7e226538054fdece/uv-0.12.10-py3-none-manylinux_2_17_aarch64.manylinux2014_aarch64.musllinux_1_1_aarch64.whl",
      "bd0afae6918795c6a61a649e64d735e339f3d62f8310235da6f19eb3f66f323b",
    ),
  ],
  "alpine-x64": [
    release(
      "x86_64-unknown-linux-musl",
      "848d0e261119e5b8f35db10164635e46a48bec29ceb1f8ec14a6fc76004973ee",
    ),
    wheel(
      "https://files.pythonhosted.org/packages/98/3e/991f08fcab1706175ae30eda6ef483223511679c56fe1032b919ca3ea391/uv-0.12.10-py3-none-musllinux_1_1_x86_64.whl",
      "a34e1be296e6e30fdbfee9b84a45d082ce7df4dd4e588ebcfc44249505c10f02",
    ),
  ],
};

/** A `uv` that runs, or where one was looked for and why it cannot be used. */
export type Uv =
  | { found: true; path: string; version: string }
  /** `offline`: it could not reach the internet to download uv. */
  | { found: false; path: string; reason: string; offline?: true };

/** The machine as VS Code names its targets: Linux on musl is `alpine`. */
export function uvTarget(platform: string, arch: string, musl: boolean): string {
  return `${platform === "linux" && musl ? "alpine" : platform}-${arch}`;
}

/** Where the pinned `uv` lives under the extension's global storage. */
export function uvPath(storage: string, platform: string = process.platform): string {
  return join(storage, "uv", UV_VERSION, platform === "win32" ? "uv.exe" : "uv");
}

/**
 * A request that never reached the server — refused, unresolved, timed out, or
 * stopped by a proxy — as opposed to a server that answered with an error.
 */
export class Unreachable extends Error {}

/** Bytes received so far, and the whole if the server said how much was coming. */
export type Arrived = (received: number, total: number | undefined) => void;

/** Everything `obtainUv` asks of the machine, so a test can answer instead. */
export type UvSources = {
  download: (url: string, cancellation?: Cancellation, arrived?: Arrived) => Promise<Uint8Array>;
  exists: (path: string) => boolean;
  executable: (path: string) => boolean;
  /** Write `data` at `path` with `mode`, making its directory if need be. */
  write: (path: string, data: Uint8Array, mode: number) => Promise<void>;
  rename: (from: string, to: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
  run: Run;
  platform: string;
  arch: string;
  musl: boolean;
  archives: Readonly<Record<string, readonly Archive[]>>;
};

/**
 * What a caller gives `obtainUv`: at least how to run a command, which starts in
 * the caller's own folder (ADR-0104). The rest comes from the machine.
 */
export type GivenUvSources = Partial<UvSources> & Pick<UvSources, "run">;

/**
 * Whether this Node runs on musl: glibc reports its version and musl reports
 * none, which is how Node's own tooling tells them apart.
 */
function onMusl(): boolean {
  if (process.platform !== "linux") {
    return false;
  }
  const report = process.report?.getReport() as {
    header?: { glibcVersionRuntime?: string };
  };
  return !report?.header?.glibcVersionRuntime;
}

/** How long a download may go without a byte before it is given up as unreachable. */
const DOWNLOAD_IDLE_MS = 30_000;

/** How many redirects a download follows: GitHub sends a release asset on by one. */
const DOWNLOAD_HOPS = 5;

/**
 * Fetch `url` whole, over `node:https` because that is what VS Code routes
 * through the user's proxy settings. A redirect is followed to another https
 * URL, as GitHub's release downloads are; any other answer but 200 is an error.
 */
export function httpsDownload(
  url: string,
  cancellation?: Cancellation,
  arrived?: Arrived,
  hops = DOWNLOAD_HOPS,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const request = get(url, (response) => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (status >= 300 && status < 400 && location && hops > 0) {
        response.resume();
        const next = new URL(location, url);
        if (next.protocol !== "https:") {
          reject(
            new Error(`the server sent the download on to ${next.origin}, which is not https`),
          );
          return;
        }
        httpsDownload(next.href, cancellation, arrived, hops - 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(
          new Error(
            `the server answered ${response.statusCode} ${response.statusMessage ?? ""}`.trim(),
          ),
        );
        return;
      }
      const length = Number(response.headers["content-length"]);
      const total = Number.isFinite(length) ? length : undefined;
      const chunks: Buffer[] = [];
      let received = 0;
      response.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        received += chunk.length;
        arrived?.(received, total);
      });
      response.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
      response.on("error", (failure) => reject(new Unreachable(failure.message)));
    });
    request.on("error", (failure) => reject(new Unreachable(failure.message)));
    // A connection that goes quiet is one that will not finish: say so rather
    // than leave setup spinning until someone cancels it.
    request.setTimeout(DOWNLOAD_IDLE_MS, () =>
      request.destroy(new Error(`nothing arrived for ${DOWNLOAD_IDLE_MS / 1000} seconds`)),
    );
    const stopListening = cancellation?.onCancel(() => request.destroy(new Error("cancelled")));
    request.on("close", () => stopListening?.());
    if (cancellation?.cancelled) {
      request.destroy(new Error("cancelled"));
    }
  });
}

const MACHINE: Omit<UvSources, "run"> = {
  download: httpsDownload,
  exists: existsSync,
  executable: (path) => {
    try {
      accessSync(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  },
  write: async (path, data, mode) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
    // Set after writing, not left to the umask: the bit is what makes it run.
    await chmod(path, mode);
  },
  rename,
  remove: (path) => rm(path, { force: true }),
  platform: process.platform,
  arch: process.arch,
  musl: onMusl(),
  archives: UV_ARCHIVES,
};

/**
 * The bytes of `name` inside `archive`, or nothing if it holds none: a gzipped
 * tar is told by gzip's first two bytes, and anything else is read as a zip.
 */
export function extractMember(archive: Uint8Array, name: string): Uint8Array | undefined {
  const bytes = Buffer.from(archive.buffer, archive.byteOffset, archive.byteLength);
  return bytes[0] === 0x1f && bytes[1] === 0x8b ? fromTarGz(bytes, name) : fromZip(bytes, name);
}

/**
 * `name` from a gzipped tar, as uv's releases are outside Windows. Just enough
 * of the format for them: 512-byte headers, each followed by its file padded
 * to 512, the name in the header's first 100 bytes after a ustar prefix if
 * there is one, and the size in octal.
 */
function fromTarGz(archive: Buffer, name: string): Uint8Array | undefined {
  let tar: Buffer;
  try {
    tar = gunzipSync(archive);
  } catch {
    return undefined;
  }
  const text = (from: number, length: number) =>
    tar.toString("utf8", from, from + length).replace(/\0.*$/s, "");
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const prefix = text(at + 257, 6).startsWith("ustar") ? text(at + 345, 155) : "";
    const path = prefix ? `${prefix}/${text(at, 100)}` : text(at, 100);
    const size = Number.parseInt(text(at + 124, 12).trim() || "0", 8);
    if (path === name) {
      return new Uint8Array(tar.subarray(at + 512, at + 512 + size));
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return undefined;
}

/**
 * `name` from a zip, as a wheel and uv's Windows releases are. Just enough of
 * the format for them: the central directory is found from the end record, and
 * an entry is either stored or deflated. uv's are tens of megabytes, far from
 * the sizes that need zip64.
 */
function fromZip(zip: Buffer, name: string): Uint8Array | undefined {
  // The end record is 22 bytes, followed by a comment of at most 65535.
  let end = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - 0xffff); at--) {
    if (zip.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) {
    return undefined;
  }
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let entry = 0; entry < count; entry++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) {
      return undefined;
    }
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extra = zip.readUInt16LE(at + 30);
    const comment = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    if (zip.toString("utf8", at + 46, at + 46 + nameLength) === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(start, start + size);
      if (method === 0) {
        return new Uint8Array(body);
      }
      return method === 8 ? new Uint8Array(inflateRawSync(body)) : undefined;
    }
    at += 46 + nameLength + extra + comment;
  }
  return undefined;
}

/**
 * How many times a download that never reached the server, or stopped arriving,
 * is started. A slow connection that goes quiet for the idle timeout now and
 * then is not an offline one: 17 MB took 38 - 100 seconds on the dev machine's
 * (2026-09-22), and one of three fetches waited 19 seconds to connect.
 */
const DOWNLOAD_TRIES = 3;

/** What the status-bar tooltip says of `received` bytes out of `total`: a tenth of a megabyte. */
function megabytes(received: number, total: number | undefined): string {
  const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1);
  return total === undefined ? `${mb(received)} MB` : `${mb(received)} of ${mb(total)} MB`;
}

/**
 * The status-bar tooltip for the installer step: which host, which try, and
 * how much has arrived. A uv already in place downloads nothing and has no line.
 */
export function describeInstaller({
  from,
  attempt = 1,
  received,
  total,
}: StepProgress): string | undefined {
  if (from === undefined) {
    return undefined;
  }
  const download = `Downloading uv ${UV_VERSION} from ${from}`;
  const doing = attempt === 1 ? download : `${download}, try ${attempt} of ${DOWNLOAD_TRIES}`;
  return received === undefined ? doing : `${doing} (${megabytes(received, total)})`;
}

/** The end of every reason trying again might not cure. */
const AGAIN = "if it happens again, report it with this log.";

/** `uv --version` prints `uv 0.12.10 (3c979abda 2026-09-04 aarch64-apple-darwin)`. */
const VERSION = /^uv (\d+\.\d+\.\d+\S*)/;

/**
 * The `uv` at `path`, run once to prove it runs. Three ways it can be unusable
 * are told apart because each has its own fix: not there, there but not
 * executable, and there but not running as `uv` — a binary for another
 * machine, or a damaged one, which uv's own words say.
 */
export async function checkUv(
  path: string,
  sources: Partial<Pick<UvSources, "exists" | "executable">> & Pick<UvSources, "run">,
): Promise<Uv> {
  const { exists, executable, run } = { ...MACHINE, ...sources };
  if (!exists(path)) {
    return { found: false, path, reason: "uv is not there." };
  }
  // Windows has no executable bit, and `accessSync` there says only that the
  // file exists, so this can only ever fail where there is a bit to lose.
  if (!executable(path)) {
    return {
      found: false,
      path,
      reason: `uv is not executable, so Captain Grid cannot run it; ${AGAIN}`,
    };
  }
  const finished = await run(path, ["--version"]);
  const version = VERSION.exec(finished.stdout.trim());
  if (finished.code !== 0 || !version) {
    const said = (finished.stderr.trim() || finished.stdout.trim() || "no output").split(
      /\r?\n/,
    )[0];
    return { found: false, path, reason: `uv did not run (${said}); ${AGAIN}` };
  }
  return { found: true, path, version: version[1] };
}

/** uv's binary out of one archive, or why that archive did not give it. */
type Fetched = { binary: Uint8Array } | { reason: string; unreachable: boolean };

/**
 * Download `archive`, check it against its checksum, and take uv out of it.
 * Only a connection that failed is `unreachable`: a host that answered has
 * said what it will say again.
 */
async function fetchUv(
  archive: Archive,
  sources: UvSources,
  arrived: Arrived,
  cancellation?: Cancellation,
): Promise<Fetched> {
  let data: Uint8Array;
  try {
    data = await sources.download(archive.url, cancellation, arrived);
  } catch (failure) {
    const reason = failure instanceof Error ? failure.message : String(failure);
    return failure instanceof Unreachable
      ? { reason, unreachable: true }
      : {
          reason: `uv ${UV_VERSION} could not be downloaded from ${archive.url}: ${reason}. Try again; ${AGAIN}`,
          unreachable: false,
        };
  }
  if (createHash("sha256").update(data).digest("hex") !== archive.sha256) {
    return {
      reason:
        `the download from ${archive.url} does not match the checksum Captain Grid pins, ` +
        `so it is not the uv ${UV_VERSION} Captain Grid was tested with. Try again; ${AGAIN}`,
      unreachable: false,
    };
  }
  const binary = extractMember(data, archive.member);
  return binary
    ? { binary }
    : {
        reason: `the archive at ${archive.url} holds no ${archive.member}; ${AGAIN}`,
        unreachable: false,
      };
}

/**
 * The pinned `uv`, from storage if it is there and answers as the pinned
 * version, and otherwise downloaded, checked against its checksum, and put
 * there. `report` hears the installer step start, each download begin and how
 * much of it has arrived, and the step end: done, or failed with the reason
 * that the answer carries. A uv already in place goes from now to done with
 * no download.
 *
 * The hosts are asked in turn. One that answered with an error, or with the
 * wrong bytes, is not asked again; one whose connection failed goes to the
 * back of the line, until `DOWNLOAD_TRIES` downloads have been started.
 *
 * The binary is written beside where it goes and renamed into place, so a
 * download interrupted anywhere leaves no uv that half-runs. A cancel aborts
 * the request; the caller reads the cancellation to know that is why.
 */
export async function obtainUv(
  storage: string,
  given: GivenUvSources,
  report: ReportStep = () => {},
  cancellation?: Cancellation,
): Promise<Uv> {
  report({ step: "installer", state: "now" });
  const uv = await obtain(storage, { ...MACHINE, ...given }, report, cancellation);
  // A cancel is not a failure of this step: how setup ended says it stopped.
  if (uv.found || !cancellation?.cancelled) {
    report({ step: "installer", state: uv.found ? "done" : "failed" });
  }
  return uv;
}

/** `obtainUv` between the installer step's start and its end. */
async function obtain(
  storage: string,
  sources: UvSources,
  report: ReportStep,
  cancellation?: Cancellation,
): Promise<Uv> {
  const { platform, arch, musl, archives } = sources;
  const path = uvPath(storage, platform);
  const target = uvTarget(platform, arch, musl);
  const hosts = [...(archives[target] ?? [])];
  if (hosts.length === 0) {
    return {
      found: false,
      path,
      reason: `uv publishes no build Captain Grid can use on ${target}, so Captain Grid cannot run on this machine.`,
    };
  }
  if (sources.exists(path)) {
    const present = await checkUv(path, sources);
    if (present.found && present.version === UV_VERSION) {
      return present;
    }
  }

  let binary: Uint8Array | undefined;
  for (let attempt = 1; !binary; attempt++) {
    const archive = hosts.shift()!;
    const from = new URL(archive.url).host;
    report({ step: "installer", state: "now", from, attempt });
    const fetched = await fetchUv(
      archive,
      sources,
      (received, total) =>
        report({ step: "installer", state: "now", from, attempt, received, total }),
      cancellation,
    );
    if ("binary" in fetched) {
      binary = fetched.binary;
      break;
    }
    if (fetched.unreachable) {
      hosts.push(archive);
    }
    if (hosts.length === 0 || attempt >= DOWNLOAD_TRIES || cancellation?.cancelled) {
      return fetched.unreachable
        ? {
            found: false,
            path,
            reason:
              `it needs to download uv ${UV_VERSION} and the connection failed ` +
              `(${attempt} tries, the last: ${fetched.reason}). ` +
              "Check this machine is online, or set up a proxy VS Code can use, and try again.",
            offline: true,
          }
        : { found: false, path, reason: fetched.reason };
    }
  }
  const partial = `${path}.download`;
  try {
    await sources.write(partial, binary, 0o755);
    await sources.rename(partial, path);
  } catch (failure) {
    await sources.remove(partial).catch(() => {});
    const said = failure instanceof Error ? failure.message : String(failure);
    return {
      found: false,
      path,
      reason: `uv could not be written to ${path}: ${said}.`,
    };
  }
  return checkUv(path, sources);
}

/** The line the output channel gets. */
export function describeUv(uv: Uv): string {
  return uv.found
    ? `uv ${uv.version} at ${uv.path}`
    : `Captain Grid's uv at ${uv.path}: ${uv.reason}`;
}
