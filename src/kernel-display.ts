/**
 * The [[output viewer]]'s side of a notebook's kernel (ADR-0052): Captain Grid's
 * display hook installed, what an output and a comparison output carry, and
 * the expressions that reach the frame an output displayed.
 *
 * The hook is `engine/captain_grid_engine/kernel_display.py`, whose source the host
 * reads from the extension and hands in here; it runs in the kernel as a
 * module of its own, `_captain_grid_display`, so nothing is left among the user's
 * variables. Pure over the kernel as `kernel-session.ts` is: anything with
 * `executeCode`, so a test hands in a fake.
 */
import { execute } from "./kernel-session.ts";
import type { Kernel } from "./kernel-session.ts";
import type { ComparisonPaths } from "./engine/comparison.ts";
import { isAbsolute } from "node:path";
import { SIDES } from "./stale.ts";
import type { Side } from "./stale.ts";
import { COMPARE_OUTPUT } from "./view/messages.ts";
import { isFrame, sideName } from "./output-types.ts";
import type { CompareSide, FrameSide } from "./output-types.ts";

/** The module the hook runs as in the kernel. */
const MODULE = "_captain_grid_display";

/** What an output carries, as the hook answers it (`kernel_display.formatted`). */
export type FrameOutput = {
  /** The output's own id, which the kernel holds its frame under. */
  id: string;
  /** The kernel session it was displayed in: a restart since has lost the frame. */
  session: string;
  kind: "polars.DataFrame" | "polars.Series" | "pandas.DataFrame" | "pandas.Series";
  rows: number;
  columns: number;
  /** The cell's execution count as it was displayed, where the kernel said. */
  count: number | null;
};

const KINDS = new Set(["polars.DataFrame", "polars.Series", "pandas.DataFrame", "pandas.Series"]);

/** An id the hook makes: hex, so that it is safe in the Python the host sends back. */
const WORD = /^[0-9a-f]{1,64}$/;

/**
 * An output's data as a `FrameOutput`, or nothing when it is not one: it is
 * text a notebook file carried, which any program may have written.
 */
export function frameOutput(data: unknown): FrameOutput | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const { id, session, kind, rows, columns, count } = data as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    !WORD.test(id) ||
    typeof session !== "string" ||
    !WORD.test(session) ||
    typeof kind !== "string" ||
    !KINDS.has(kind) ||
    !Number.isSafeInteger(rows) ||
    !Number.isSafeInteger(columns) ||
    (count !== null && count !== undefined && !Number.isSafeInteger(count))
  ) {
    return undefined;
  }
  return {
    id,
    session,
    kind: kind as FrameOutput["kind"],
    rows: rows as number,
    columns: columns as number,
    count: (count as number | null | undefined) ?? null,
  };
}

/** The longest path a file side may carry: more than any OS takes. */
const LONGEST_PATH = 4096;

/** What a comparison output carries, as `kernel_display.compare` displays it. */
export type CompareOutput = {
  /** The output's own id: one per call, so two calls in a cell are two comparisons. */
  id: string;
  session: string;
  /** The cell's execution count as it ran, where the kernel said. */
  count: number | null;
  left: CompareSide;
  right: CompareSide;
};

/** A variable's name, as Python allows one: letters, digits and `_`, and not too long to title a tab. */
const NAME = /^[\p{L}\p{N}_]{1,128}$/u;

const COMPARED_KINDS = new Set([...KINDS, "polars.LazyFrame"]);

/** One side of a comparison output, or nothing when it is not what the hook writes. */
function compareSide(data: unknown): CompareSide | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const { frame, kind, name, path } = data as Record<string, unknown>;
  if (path !== undefined) {
    return typeof path === "string" &&
      isAbsolute(path) &&
      path.length <= LONGEST_PATH &&
      !path.includes("\0")
      ? { path }
      : undefined;
  }
  if (
    typeof frame !== "string" ||
    !WORD.test(frame) ||
    typeof kind !== "string" ||
    !COMPARED_KINDS.has(kind) ||
    (name !== null && (typeof name !== "string" || !NAME.test(name)))
  ) {
    return undefined;
  }
  return { frame, kind: kind as FrameSide["kind"], name };
}

/**
 * The data of an output as a `CompareOutput`, or nothing if it is not one.
 * A notebook file carried this text, and any program can write it, as for
 * a frame output (`frameOutput`).
 */
export function compareOutput(data: unknown): CompareOutput | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const { id, session, count, left, right } = data as Record<string, unknown>;
  const sides = { left: compareSide(left), right: compareSide(right) };
  if (
    typeof id !== "string" ||
    !WORD.test(id) ||
    typeof session !== "string" ||
    !WORD.test(session) ||
    (count !== null && count !== undefined && !Number.isSafeInteger(count)) ||
    !sides.left ||
    !sides.right
  ) {
    return undefined;
  }
  return {
    id,
    session,
    count: (count as number | null | undefined) ?? null,
    left: sides.left,
    right: sides.right,
  };
}

/**
 * A compare output as a comparison, with each side in the order of the call.
 * A frame side is its [[snapshot]] at `taken`. Its title is that of a notebook
 * snapshot: its variable, or the side if no variable was the frame, and then
 * `place` (the notebook and the count of the cell). A file side is the file,
 * with the title and the path field of any file side.
 */
export function comparedPaths(
  output: CompareOutput,
  taken: Partial<Record<Side, string>>,
  place: string,
): ComparisonPaths {
  const paths: Record<Side, string> = { left: "", right: "" };
  const names: Partial<Record<Side, string>> = {};
  const snapshots: Record<Side, boolean> = { left: false, right: false };
  for (const side of SIDES) {
    const one = output[side];
    if (!isFrame(one)) {
      paths[side] = one.path;
      continue;
    }
    const snapshot = taken[side];
    if (snapshot === undefined) {
      throw new Error(`Captain Grid has no snapshot of ${COMPARE_OUTPUT.frame(side)}.`);
    }
    paths[side] = snapshot;
    names[side] = `${sideName(one, side)} · ${place}`;
    snapshots[side] = true;
  }
  return snapshots.left || snapshots.right ? { ...paths, names, snapshots } : paths;
}

/** What the install prints in a kernel that cannot see Captain Grid's `probe` folder: one on another machine. */
const REMOTE = "remote";

/**
 * The statements that register `captain_grid` in the modules of the kernel
 * and print the id of the kernel session. With `frames`, they put the frame
 * formatter into the display formatters of IPython. Without `frames`
 * (`captainGrid.notebook.output` off), they take it out. A kernel on another
 * machine cannot see `probe`. There they put nothing in and say so, because
 * Captain Grid cannot read a snapshot that such a kernel writes. One request,
 * since the first cell run in a starting kernel follows it by milliseconds
 * (ADR-0052). The module is made from `source` unless the
 * kernel already has this version of it, whose held frames and session are
 * then kept. Run inside `exec` with a namespace of its own, so nothing is left
 * among the user's variables. A JSON string is a Python string literal too.
 */
export function installing(source: string, version: number, probe: string, frames = true): string {
  const body = [
    "import os, sys, types",
    `if not os.path.isdir(${JSON.stringify(probe)}):`,
    `    print(${JSON.stringify(REMOTE)}, end='')`,
    "else:",
    `    m = sys.modules.get(${JSON.stringify(MODULE)})`,
    `    if m is None or getattr(m, 'VERSION', None) != ${version}:`,
    `        m = types.ModuleType(${JSON.stringify(MODULE)})`,
    `        exec(compile(source, ${JSON.stringify(MODULE)}, 'exec'), m.__dict__)`,
    `        sys.modules[${JSON.stringify(MODULE)}] = m`,
    `    print(m.install(get_ipython(), ${frames ? "True" : "False"}), end='')`,
  ].join("\n");
  return `exec(${JSON.stringify(body)}, {'source': ${JSON.stringify(source)}, 'get_ipython': get_ipython})`;
}

/** The version of the hook's source this build installs: `kernel_display.VERSION`, read from the source. */
export function hookVersion(source: string): number {
  const found = /^VERSION = (\d+)$/m.exec(source);
  if (!found) {
    throw new Error("kernel_display.py does not say its VERSION.");
  }
  return Number(found[1]);
}

/**
 * Install the hook in `kernel`, with the frame formatter or without it
 * (`frames`). Answer with the id of the kernel session, or with nothing in a
 * kernel on another machine. Queued behind a cell the kernel is
 * running, which is when it would be asked for anyway: straight after one.
 */
export async function install(
  kernel: Kernel,
  source: string,
  probe: string,
  frames = true,
): Promise<string | undefined> {
  const session = await execute(kernel, installing(source, hookVersion(source), probe, frames));
  if (session === REMOTE) {
    return undefined;
  }
  if (!/^[0-9a-f]+$/.test(session)) {
    throw new Error(`Captain Grid's display hook did not install: ${session}`);
  }
  return session;
}

/** Where an output's frame is, as `kernel_display.state` answers, or `ended` when the kernel has no hook at all. */
export type FrameState = "held" | "gone" | "ended";

/**
 * The Python expression answering an output's `FrameState`: a kernel without
 * the module has been restarted since, or is not the one that displayed it.
 */
export function stateExpression(output: Held): string {
  return (
    `(lambda m: 'ended' if m is None else m.state(${JSON.stringify(output.id)}, ${JSON.stringify(output.session)}))` +
    `(__import__('sys').modules.get(${JSON.stringify(MODULE)}))`
  );
}

/** A frame the kernel holds: an output's, or a side of a comparison output's. */
export type Held = Pick<FrameOutput, "id" | "session">;

/**
 * The frames that the kernel must still hold to open `output` again: one for
 * each frame side, in the order of the call. A file side is the file, so it
 * needs nothing from the kernel.
 */
export function heldFrames(output: CompareOutput): Held[] {
  return SIDES.map((side) => output[side])
    .filter(isFrame)
    .map((one) => ({ id: one.frame, session: output.session }));
}

/** The Python expression that is the frame the kernel holds, as a snapshot writes it. */
export function heldExpression(output: Held): string {
  return `__import__('sys').modules[${JSON.stringify(MODULE)}].held(${JSON.stringify(output.id)}, ${JSON.stringify(output.session)})`;
}
