/**
 * Taking a [[snapshot]]: one DataFrame in a running Python, written to a
 * parquet for a [[viewer]] to open.
 *
 * **The engine never runs in the program.** What runs there is one expression,
 * evaluated in the session the snapshot is taken in, that writes the variable
 * to a parquet and says what it was; the viewer is then an ordinary one,
 * opened on that file by its own engine. So looking at the data cannot slow or
 * crash the program beyond the write, and the tab outlives the session — the
 * file is all it holds.
 *
 * **A copy taken at one moment**, as the glossary has it: stepping does not
 * change it, and a refresh is another snapshot, taken in the same session —
 * refused when it cannot evaluate, and turned off by the host once that
 * session has ended.
 *
 * **Taken in a session**, of whichever kind (ADR-0051): anything that
 * evaluates one expression and hands back the text it returned, and says
 * where it is. The expression, what each of its answers becomes and every
 * refusal's sentence are here, shared by every kind; how a kind reaches its
 * Python is its adapter's business — `debug-session.ts` for a paused debug
 * session. A test hands in a fake.
 */
import type { ComparisonPaths } from "./engine/comparison.ts";

/** What a snapshot is taken in: a session that runs Python, of whichever kind. */
export interface SnapshotSession {
  /**
   * The text `expression` returned. A rejection is Python's message, or a
   * `Refusal` when the session would not evaluate at all.
   */
  evaluate(expression: string): Promise<string>;
  /** Where the snapshot is from — `compare.py:92` — or nothing if the session cannot say. */
  place(): Promise<string | undefined>;
}

/**
 * Where a snapshot is taken, and taken again: a session made when one is
 * asked for, told the folder on this machine it will write in, and the moment
 * it ends, after which it is not taken again.
 */
export type SnapshotOrigin = {
  session(folder: string): Promise<SnapshotSession>;
  onEnded(listener: () => void): { dispose(): void };
};

/** The variable right-clicked in a Variables pane, as VS Code hands it to the menu's command. */
export type Variable = { name: string; evaluateName?: string };

/** A snapshot written: where, and what its tab is called. */
export type Snapshot = { path: string; title: string };

/** A debug session with nothing paused, so no frame to evaluate in. What a refresh after the run meets. */
export const NOT_PAUSED = "not_paused";
/** A notebook with no running kernel, or one that has ended. */
export const NO_KERNEL = "no_kernel";
/** A kernel running a cell, which a snapshot would wait behind: refused at once rather than queued. */
export const KERNEL_BUSY = "kernel_busy";
/** A kernel on another machine, which cannot write where Captain Grid reads. */
export const KERNEL_REMOTE = "kernel_remote";
/** The user did not allow Captain Grid access to Jupyter kernels. */
export const KERNEL_ACCESS_DENIED = "kernel_access_denied";
/** The variable is not something a snapshot writes: not a polars frame or Series, nor a pandas frame. */
export const UNSUPPORTED_VARIABLE = "unsupported_variable";
/** A pandas DataFrame in a program whose environment cannot import polars to write it. */
export const POLARS_MISSING = "polars_missing";
/** The program raised while writing, or the session rejected the evaluate. */
export const EVALUATE_FAILED = "evaluate_failed";

/** Why a session would not evaluate at all, which its adapter says and this module words. */
export type RefusalCode =
  | typeof NOT_PAUSED
  | typeof NO_KERNEL
  | typeof KERNEL_BUSY
  | typeof KERNEL_REMOTE
  | typeof KERNEL_ACCESS_DENIED;

export type SnapshotErrorCode =
  | RefusalCode
  | typeof UNSUPPORTED_VARIABLE
  | typeof POLARS_MISSING
  | typeof EVALUATE_FAILED;

/** A snapshot that could not be taken, by a name the host can branch on and a sentence to show. */
export class SnapshotError extends Error {
  code: SnapshotErrorCode;

  constructor(code: SnapshotErrorCode, message: string) {
    super(message);
    this.name = "SnapshotError";
    this.code = code;
  }
}

/**
 * A session's refusal to evaluate, by code alone: the sentence names the
 * variable, which the session is not told, so it is worded here.
 */
export class Refusal extends Error {
  code: RefusalCode;

  constructor(code: RefusalCode) {
    super(code);
    this.name = "Refusal";
    this.code = code;
  }
}

/** Each refusal's sentence, about the variable `name`. */
const REFUSED: Record<RefusalCode, (name: string) => string> = {
  [NOT_PAUSED]: (name) =>
    `No debug session is paused, so there is nothing to take a snapshot of ${name} in.`,
  [NO_KERNEL]: (name) =>
    `The notebook has no running kernel, so there is nothing to take a snapshot of ${name} in. Run a cell to start one.`,
  [KERNEL_BUSY]: (name) =>
    `The notebook's kernel is running a cell, so a snapshot of ${name} is not taken now. ` +
    `Take it again once the cell has finished.`,
  [KERNEL_REMOTE]: (name) =>
    `The notebook's kernel runs on another machine, so it cannot write a snapshot of ${name} where Captain Grid can read it. ` +
    `Captain Grid takes snapshots in a kernel on this machine only.`,
  [KERNEL_ACCESS_DENIED]: (name) =>
    `Captain Grid was not allowed access to Jupyter kernels, so it cannot take a snapshot of ${name}. ` +
    `Allow it with the command Jupyter: Manage Access To Jupyter Kernels.`,
};

/**
 * Write `variable`, as `session` has it, to the parquet at `path`.
 *
 * A polars DataFrame is written as it is, a Series as a one-column DataFrame,
 * and a pandas DataFrame through `pl.from_pandas`, which leaves its index
 * behind. A LazyFrame is collected and the result written: asking to see it
 * is asking for its plan to run, in the program, and the variable stays
 * the LazyFrame it was.
 *
 * The title is the variable's name and where it was taken — `op · compare.py:92`
 * — so a tab says which moment it holds; a snapshot the session cannot place
 * is titled by the name alone rather than not opened.
 */
export async function takeSnapshot(
  session: SnapshotSession,
  variable: Variable,
  path: string,
): Promise<Snapshot> {
  const kind = await evaluate(session, variable, path);
  if (kind === NO_POLARS) {
    throw new SnapshotError(
      POLARS_MISSING,
      `${variable.name} is a pandas DataFrame, which is written through polars, and polars is not ` +
        `installed in the Python it lives in. Install polars in that environment to take a snapshot of it.`,
    );
  }
  if (!WRITTEN.has(kind)) {
    const type = kind.startsWith(UNSUPPORTED) ? kind.slice(UNSUPPORTED.length) : kind;
    throw new SnapshotError(
      UNSUPPORTED_VARIABLE,
      `${variable.name} is a ${type}, not a polars DataFrame, Series or LazyFrame, nor a pandas DataFrame.`,
    );
  }
  const place = await session.place();
  return { path, title: place ? `${variable.name} · ${place}` : variable.name };
}

/**
 * Whether `name`, as `session` has it, is a variable a snapshot is taken of:
 * a polars DataFrame, Series or LazyFrame, or a pandas DataFrame. Asked
 * without writing anything, importing anything or collecting a LazyFrame, so
 * it can be asked before the user has asked for the snapshot; a name the
 * session lacks is not one. A session that would not evaluate is a `Refusal`,
 * passed on: it says nothing about the variable, and the asker decides.
 */
export async function snapshotable(session: SnapshotSession, name: string): Promise<boolean> {
  try {
    return (await session.evaluate(asking(name))) === "True";
  } catch (failure) {
    if (failure instanceof Refusal) {
      throw failure;
    }
    return false;
  }
}

/**
 * Two snapshots as a comparison: the one selected first is the left [[pane]],
 * as a file selected for compare is, and each side is named by its title,
 * since a snapshot's file name says nothing.
 */
export function snapshotPair(selected: Snapshot, taken: Snapshot): ComparisonPaths {
  return {
    left: selected.path,
    right: taken.path,
    names: { left: selected.title, right: taken.title },
    snapshots: { left: true, right: true },
  };
}

/**
 * The one evaluate of the expression, answered as the text it returned. A
 * session's refusal is worded with the variable's name; any other rejection —
 * the program raised, or the session would not evaluate — is Python's message.
 */
async function evaluate(
  session: SnapshotSession,
  variable: Variable,
  path: string,
): Promise<string> {
  try {
    return await session.evaluate(writing(variable.evaluateName || variable.name, path));
  } catch (failure) {
    if (failure instanceof Refusal) {
      throw new SnapshotError(failure.code, REFUSED[failure.code](variable.name));
    }
    const said = failure instanceof Error ? failure.message : String(failure);
    throw new SnapshotError(
      EVALUATE_FAILED,
      `Could not take a snapshot of ${variable.name}: ${said}`,
    );
  }
}

/** What the expression answers when it wrote the parquet, one per route. */
const DATAFRAME = "DataFrame";
const SERIES = "Series";
const PANDAS = "pandas";
const COLLECTED = "collected";
const WRITTEN = new Set([DATAFRAME, SERIES, PANDAS, COLLECTED]);
/** A pandas DataFrame, not written, because polars cannot be imported. */
const NO_POLARS = "no_polars";
const UNSUPPORTED = "unsupported:";

/**
 * The one Python expression that writes `target` to `path` and says what it was.
 *
 * An expression rather than statements, so the frame's locals are left as they
 * were: the target is evaluated in the frame as the lambda's argument, and the
 * lambda's own names go with it. polars and pandas are looked up among the
 * modules the program has already imported rather than imported, so asking
 * of a program that never loaded polars or pandas loads nothing into it — its
 * variable cannot be one of theirs, and says what it is instead. The one import
 * is polars, for a pandas frame, and only once the spec finds it installed, so
 * its absence is an answer rather than an ImportError.
 *
 * `path` is written as a JSON string, whose escapes Python reads the same way.
 */
function writing(target: string, path: string): string {
  const file = JSON.stringify(path);
  return (
    `(lambda v, pl, pd: ` +
    `(v.write_parquet(${file}), '${DATAFRAME}')[1] if pl is not None and isinstance(v, pl.DataFrame) ` +
    `else (v.to_frame().write_parquet(${file}), '${SERIES}')[1] if pl is not None and isinstance(v, pl.Series) ` +
    `else (v.collect().write_parquet(${file}), '${COLLECTED}')[1] if pl is not None and isinstance(v, pl.LazyFrame) ` +
    `else ('${NO_POLARS}' if __import__('importlib.util').util.find_spec('polars') is None ` +
    `else (__import__('polars').from_pandas(v).write_parquet(${file}), '${PANDAS}')[1]) ` +
    `if pd is not None and isinstance(v, pd.DataFrame) ` +
    `else '${UNSUPPORTED}' + type(v).__module__ + '.' + type(v).__qualname__)` +
    `((${target}), *map(__import__('sys').modules.get, ('polars', 'pandas')))`
  );
}

/**
 * The Python expression that answers `True` when `target` is of a type
 * `writing` writes, looked up among the modules already imported as it does.
 */
function asking(target: string): string {
  return (
    `(lambda v, pl, pd: ` +
    `pl is not None and isinstance(v, (pl.DataFrame, pl.Series, pl.LazyFrame)) ` +
    `or pd is not None and isinstance(v, pd.DataFrame))` +
    `((${target}), *map(__import__('sys').modules.get, ('polars', 'pandas')))`
  );
}

/** A Python `repr` of a str, as a session answers an expression that returned one, back to the text. */
export function unquoted(result: unknown): string {
  const text = typeof result === "string" ? result : "";
  return /^(['"]).*\1$/s.test(text) ? text.slice(1, -1) : text;
}
