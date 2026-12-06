/**
 * The host's side of the [[output viewer]] (ADR-0052): Captain Grid's display hook
 * kept in each notebook's kernel, and each output's grid relayed to an engine
 * over the renderer's messaging.
 *
 * **The hook is installed the first time a kernel is seen**, because the
 * moment it starts is not ours to hear (`kernels.onDidStart` is Microsoft's):
 * after a cell has run in it, or when an output asks. A kernel that restarts
 * is installed into again as soon as it is idle, so the first cell run after
 * a restart has it. A kernel on another machine gets nothing: the snapshot it
 * would lead to cannot be written where Captain Grid reads. When
 * `captainGrid.notebook.output` is off, the frame formatter goes out of each
 * kernel, and the kernel releases the frames that it displayed. The rest of
 * the hook stays: `import captain_grid` is not a way to draw an output, so it
 * works with the setting on or off (ADR-0085).
 *
 * **A comparison that a cell asks for opens as the cell runs**
 * (`captain_grid.compare`). For each side, its output carries a frame that the
 * kernel holds, or the path of a file. The tab opens at once, with its ghost.
 * When the cell ends, each frame is taken as a [[snapshot]], and then the tab
 * reads. The **Open comparison** button of the output opens it again while
 * the kernel holds its frames. A notebook opened again opens nothing by itself.
 *
 * **Each output costs nothing until it is on screen, and then as little as it
 * can.** The renderer builds an output's grid when it first scrolls into view,
 * and the grid's `ready` is what takes the [[snapshot]] — once per output,
 * from the frame the kernel holds for it, into a temp folder that is the
 * output's own, waiting out a cell the kernel is running. Its engine is then
 * the pool's (`output-pool.ts`): closed when three others are used more
 * recently or it has been left alone, and opened again on the snapshot by the
 * next thing its grid asks, with no kernel involved.
 *
 * **What a drawing of an output holds goes when it does:** the renderer says so
 * when VS Code disposes the output — the cell ran again, its output was
 * cleared — and every drawing of a notebook goes when the notebook closes.
 * Two drawings of one output (the notebook open in two editors) are two
 * viewers over one snapshot, since each grid numbers its own requests.
 */
import { homedir } from "node:os";
import { dirname } from "node:path";
import * as vscode from "vscode";
import { cellVariable } from "./cell-variable.ts";
import type { Viewer, Viewers } from "./engine/viewer.ts";
import { CANCELLED, EngineError, sentence } from "./engine/errors.ts";
import {
  compareOutput,
  comparedPaths,
  frameOutput,
  heldExpression,
  heldFrames,
  install,
  stateExpression,
} from "./kernel-display.ts";
import type { CompareOutput, FrameOutput, FrameState, Held } from "./kernel-display.ts";
import { COMPARE_MIME, FRAME_MIME, isFrame } from "./output-types.ts";
import type { FrameSide } from "./output-types.ts";
import { pairLabel } from "./engine/comparison.ts";
import type { ComparisonPaths } from "./engine/comparison.ts";
import type { Cancellation } from "./engine/supervise.ts";
import { SIDES } from "./stale.ts";
import type { Side } from "./stale.ts";
import { kernelSession } from "./kernel-session.ts";
import { ENDING, finished, notebookName } from "./notebooks.ts";
import type { Jupyter, JupyterKernel } from "./notebooks.ts";
import { OutputPool } from "./output-pool.ts";
import type { Member } from "./output-pool.ts";
import type { FromHost, ToHost } from "./renderer/main.ts";
import { KERNEL_BUSY, NO_KERNEL, Refusal, SnapshotError, takeSnapshot } from "./snapshot.ts";
import type { Variable } from "./snapshot.ts";
import type { SaveHost, SaveTab } from "./view/save-flow.ts";
import { ViewerRelay } from "./view/viewer-relay.ts";
import type { SetupShowing } from "./engine/setup.ts";
import { COMPARE_OUTPUT, unheld } from "./view/messages.ts";
import type { FromView, ToView } from "./view/messages.ts";

/** The renderer's id in the manifest. */
export const RENDERER = "captainGrid.frame";

/** The notebook types the Jupyter extension runs: `.ipynb` files and the Interactive window. */
const NOTEBOOK_TYPES = new Set(["jupyter-notebook", "interactive"]);

/** Where one output's snapshots are written: a temp folder of its own. */
export type OutputFolder = { path: string; next(): string; remove(): void };

/** What the output viewers need of the rest of the extension. */
export type OutputHost = {
  /** The Jupyter extension's API, or nothing without it. */
  jupyter(): (() => Promise<Jupyter>) | undefined;
  /** `kernel_display.py`'s source, as the extension ships it. */
  hook: string;
  viewers: Viewers;
  /** A temp folder on this machine, for one output's snapshots. */
  folder(): OutputFolder;
  /** A folder a kernel on this machine can see, and one on another cannot. */
  probe: string;
  log(line: string): void;
  /** Where a [[save as]] asks and tells, which keeps the last choice of each tab kind. */
  saves: SaveHost;
  /**
   * Open a comparison of `paths` at once, with its ghost, for frames that a
   * cell compared. The [[snapshot]] sides are not written yet: `take` writes
   * them, and the tab reads only after that. `take` gets the cancellation of
   * the tab (its Cancel, or the tab closing). `folder` holds the snapshots and
   * goes with the tab. Fails, and closes the tab, if `take` fails.
   */
  compare(
    paths: ComparisonPaths,
    folder: OutputFolder,
    take: (cancellation: Cancellation) => Promise<void>,
  ): Promise<unknown>;
  /** The one [[setup]] of the window, whose card an output shows while its open waits on it (ADR-0080). */
  setup: {
    /** Show on `output` each move of the setup its open waits on. Answers with the way to stop. */
    follow(output: SetupShowing): () => void;
    /**
     * Keep the setup card on `output`, whose open failed because the setup it
     * waited on stopped or failed, with `again` for its Retry. Answers whether it did.
     */
    held(failure: unknown, output: SetupShowing, again: () => Promise<unknown>): boolean;
  };
};

/** Whether the setting puts the frame formatter into kernels. */
function enabled(): boolean {
  return vscode.workspace.getConfiguration("captainGrid").get<boolean>("notebook.output", true);
}

export function registerNotebookOutputs(host: OutputHost): vscode.Disposable {
  const hooks = new Hooks(host);
  const pool = new OutputPool<OutputViewer>();
  const snapshots = new Snapshots(host);
  /** Cancelled with the extension: stops a comparison still waiting on its cell. */
  const stop = new vscode.CancellationTokenSource();
  /** Every drawing of an output, by the view id its renderer gave it. */
  const drawings = new Map<string, OutputViewer>();
  const messaging = vscode.notebooks.createRendererMessaging(RENDERER);

  const received = messaging.onDidReceiveMessage(({ editor, message }) => {
    const said = message as ToHost;
    if (typeof said?.view !== "string") {
      return;
    }
    if ("gone" in said) {
      drawings.get(said.view)?.dispose();
      drawings.delete(said.view);
      return;
    }
    if ("open" in said) {
      const output = compareOutput(said.output);
      if (output) {
        const tell = (line: string) => {
          const sent: FromHost = { view: said.view, unheld: line };
          void messaging.postMessage(sent, editor);
        };
        compareAgain(host, hooks, editor.notebook, output, tell, stop.token).catch((failure) =>
          host.log(`[compare] ${sentence(failure)}`),
        );
      }
      return;
    }
    let drawing = drawings.get(said.view);
    if (!drawing) {
      // Usually a grid's first `ready`; but a grid that outlived the extension
      // host restarting asks for a window of what it already drew, and is
      // answered from a snapshot taken for it then.
      const output = frameOutput(said.output);
      if (!output || typeof said.message?.type !== "string") {
        return;
      }
      const tell = (toView: ToView) => {
        const sent: FromHost = { view: said.view, message: toView };
        return messaging.postMessage(sent, editor);
      };
      drawing = new OutputViewer(host, hooks, pool, snapshots, editor.notebook, output, tell);
      drawings.set(said.view, drawing);
    }
    void drawing.asked(said.message);
  });

  const closed = vscode.workspace.onDidCloseNotebookDocument((notebook) => {
    hooks.forget(notebook.uri);
    for (const [view, drawing] of drawings) {
      if (drawing.notebook === notebook) {
        drawing.dispose();
        drawings.delete(view);
      }
    }
  });

  const ran = vscode.workspace.onDidChangeNotebookDocument((change) => {
    if (!NOTEBOOK_TYPES.has(change.notebook.notebookType)) {
      return;
    }
    if (change.cellChanges.some((one) => one.executionSummary)) {
      void hooks.seen(change.notebook.uri);
    }
    if (change.cellChanges.some((one) => one.outputs)) {
      sweep(change.notebook);
    }
    for (const one of change.cellChanges) {
      if (one.outputs) {
        compared(change.notebook, one.cell, one.outputs).catch((failure) =>
          host.log(`[compare] ${sentence(failure)}`),
        );
      }
    }
  });

  /** Each comparison output opened, by its id: once each, whatever changes its cell's outputs again. */
  const opened = new Set<string>();

  /**
   * Open each compare output among `outputs` (now in `cell` of `notebook`)
   * that a cell run in this window made.
   *
   * How the host knows this: the output carries the session of the kernel
   * that displayed it (`kernel_display.SESSION`, new at each start of a
   * kernel). The host opens it only if that is the session that Captain Grid
   * installed the hook into, in the kernel of the notebook now. A notebook
   * loaded from a file holds outputs of sessions that have ended. Also,
   * loading a notebook changes no outputs. If an output that a cell made here
   * comes back (an undo of *Clear All Outputs*, a revert), it is in `opened`
   * already.
   */
  async function compared(
    notebook: vscode.NotebookDocument,
    cell: vscode.NotebookCell,
    outputs: readonly vscode.NotebookCellOutput[],
  ): Promise<void> {
    for (const output of itemsOf(outputs, COMPARE_MIME, compareOutput)) {
      if (opened.has(output.id)) {
        continue;
      }
      opened.add(output.id);
      if ((await hooks.seen(notebook.uri)) === output.session) {
        void compareFrames(host, notebook, cell, output, stop.token);
      }
    }
  }

  /**
   * Let go of every drawing of an output `notebook` no longer holds. The
   * renderer says so itself as it takes the output down, but not from a
   * webview torn down whole, whose drawings would otherwise keep their
   * snapshots until the notebook closed.
   */
  function sweep(notebook: vscode.NotebookDocument): void {
    let held: Set<string> | undefined;
    for (const [view, drawing] of drawings) {
      if (drawing.notebook !== notebook) {
        continue;
      }
      held ??= outputIds(notebook);
      if (!held.has(drawing.output.id)) {
        drawing.dispose();
        drawings.delete(view);
      }
    }
  }

  const configured = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration("captainGrid.notebook.output")) {
      void hooks.settingChanged();
    }
    if (
      event.affectsConfiguration("captainGrid.rowNumbers") ||
      event.affectsConfiguration("captainGrid.firstRowNumber")
    ) {
      for (const drawing of drawings.values()) {
        drawing.renumber();
      }
    }
  });

  return new vscode.Disposable(() => {
    for (const drawing of drawings.values()) {
      drawing.dispose();
    }
    drawings.clear();
    pool.dispose();
    snapshots.dispose();
    hooks.dispose();
    stop.cancel();
    [received, closed, ran, configured, stop].forEach((one) => one.dispose());
  });
}

/**
 * The hook in each kernel: installed once per kernel session, and again after
 * a restart, from the moment Captain Grid first sees the kernel.
 */
class Hooks {
  #host: OutputHost;
  /** Each kernel's session id once installed, or nothing where it could not be. */
  #sessions = new WeakMap<JupyterKernel, Promise<string | undefined>>();
  /** Each kernel followed through its restarts, by the notebook it was seen in. */
  #kernels = new Map<string, { kernel: JupyterKernel; followed: vscode.Disposable }>();

  constructor(host: OutputHost) {
    this.#host = host;
  }

  /** A cell ran in `notebook`, or one of its outputs asked: install into its kernel if it lacks the hook. */
  async seen(notebook: vscode.Uri): Promise<string | undefined> {
    let kernel: JupyterKernel | undefined;
    try {
      kernel = await kernelOf(this.#host, notebook);
    } catch (failure) {
      this.#host.log(`[output] no kernel for ${notebookName(notebook)}: ${sentence(failure)}`);
      return undefined;
    }
    if (!kernel) {
      return undefined;
    }
    this.#follow(notebook, kernel);
    return this.#ensure(kernel);
  }

  #ensure(kernel: JupyterKernel): Promise<string | undefined> {
    if (ENDING.has(kernel.status)) {
      return Promise.resolve(undefined);
    }
    let session = this.#sessions.get(kernel);
    if (!session) {
      session = this.#install(kernel);
      this.#sessions.set(kernel, session);
    }
    return session;
  }

  async #install(kernel: JupyterKernel): Promise<string | undefined> {
    try {
      return await this.#installing(kernel);
    } catch (failure) {
      // Access refused, a kernel that ended, a Python that would not run it:
      // the output falls back to the other renderers, and a later sighting
      // tries again.
      this.#host.log(`[output] the display hook was not installed: ${sentence(failure)}`);
      this.#sessions.delete(kernel);
      return undefined;
    }
  }

  /**
   * Install into `kernel`, which may still be starting and so have no
   * connection to take code on: tried every `RETRY_MS` until it has one.
   *
   * It cannot beat the cell whose run started the kernel. The Jupyter
   * extension queues that cell before the kernel exists and sends it first,
   * whatever is asked of the kernel meanwhile (measured: Captain Grid's request,
   * made 1.5s before the kernel was up, ran straight after the cell). So the
   * first cell run in a fresh kernel is drawn without Captain Grid's type, and
   * every one after it with; and `import captain_grid` works from the second
   * cell on.
   *
   * With the frame formatter or without it, as the setting says when it goes
   * in. If the setting changed while the install ran, it installs again.
   */
  async #installing(kernel: JupyterKernel): Promise<string | undefined> {
    const deadline = Date.now() + START_MS;
    for (;;) {
      try {
        const frames = enabled();
        const session = await install(kernel, this.#host.hook, this.#host.probe, frames);
        if (enabled() === frames) {
          return session;
        }
        continue;
      } catch (failure) {
        const starting =
          failure instanceof Refusal &&
          failure.code === NO_KERNEL &&
          STARTING.has(kernel.status) &&
          Date.now() < deadline;
        if (!starting) {
          throw failure;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }

  /**
   * Follow `kernel`, `notebook`'s, through its restarts: a restart loses the
   * hook with every other module, so it is installed again once the kernel is
   * back and idle, before the user runs anything in it.
   */
  #follow(notebook: vscode.Uri, kernel: JupyterKernel): void {
    const key = notebook.toString();
    const known = this.#kernels.get(key);
    if (known?.kernel === kernel) {
      return;
    }
    known?.followed.dispose();
    let restarting = false;
    const followed = kernel.onDidChangeStatus((status) => {
      if (ENDING.has(status)) {
        restarting = true;
        this.#sessions.delete(kernel);
      } else if (restarting && status === "idle") {
        restarting = false;
        void this.#ensure(kernel);
      }
    });
    this.#kernels.set(key, { kernel, followed });
  }

  /** `notebook` has closed: stop following its kernel, which the next notebook to use it will find again. */
  forget(notebook: vscode.Uri): void {
    const key = notebook.toString();
    this.#kernels.get(key)?.followed.dispose();
    this.#kernels.delete(key);
  }

  /**
   * The setting changed. Install again in each kernel seen. This puts the
   * frame formatter in or takes it out, and keeps the session. Off, it also
   * releases the displayed frames. The compared frames stay.
   */
  async settingChanged(): Promise<void> {
    this.#sessions = new WeakMap();
    await Promise.all([...this.#kernels.values()].map(({ kernel }) => this.#ensure(kernel)));
  }

  dispose(): void {
    for (const { followed } of this.#kernels.values()) {
      followed.dispose();
    }
    this.#kernels.clear();
    this.#sessions = new WeakMap();
  }
}

/** The statuses of a kernel that cannot run anything yet. */
const STARTING = new Set(["starting", "unknown"]);

/** How long a starting kernel is tried before the hook gives up on it until it is next seen. */
const START_MS = 120_000;

/** How often a starting kernel is tried. */
const RETRY_MS = 25;

/**
 * One output's snapshot, as its drawings share it: the folder it is written
 * in, and the parquet a drawing opens.
 */
type Share = {
  folder: OutputFolder;
  path: Promise<string>;
  drawings: number;
  /** Cancelled when the last drawing lets go, which stops a take still waiting on the kernel. */
  stop: vscode.CancellationTokenSource;
  /** Its folder removed: by a failed take, and then again by nothing. */
  dropped?: boolean;
};

/**
 * Each output's snapshot, shared by the drawings of it and removed with the
 * last: taken once from the kernel, and read by any engine after that. The
 * take belongs to the share, not to the drawing that started it, so a
 * drawing closed while the kernel is busy takes nothing from the others.
 */
class Snapshots {
  #host: OutputHost;
  #held = new Map<string, Share>();

  constructor(host: OutputHost) {
    this.#host = host;
  }

  /**
   * A drawing's hold on `output`'s snapshot, taken by `take` into the folder
   * it is handed unless one already is being. A failed take is not kept: the
   * next drawing, or the next ask, takes it again.
   */
  of(
    output: FrameOutput,
    take: (share: Share, cancellation: vscode.CancellationToken) => Promise<string>,
  ): { share: Share; release: () => void } {
    let share = this.#held.get(output.id);
    if (!share) {
      const made: Share = {
        folder: this.#host.folder(),
        path: Promise.resolve(""),
        drawings: 0,
        stop: new vscode.CancellationTokenSource(),
      };
      made.path = take(made, made.stop.token);
      made.path.catch(() => this.#drop(output.id, made));
      this.#held.set(output.id, made);
      share = made;
    }
    const held = share;
    held.drawings += 1;
    let released = false;
    return {
      share: held,
      release: () => {
        if (released) {
          return;
        }
        released = true;
        held.drawings -= 1;
        if (held.drawings <= 0) {
          this.#drop(output.id, held);
        }
      },
    };
  }

  #drop(id: string, share: Share): void {
    if (this.#held.get(id) === share) {
      this.#held.delete(id);
    }
    if (share.dropped) {
      return;
    }
    share.dropped = true;
    share.stop.cancel();
    share.stop.dispose();
    share.folder.remove();
  }

  dispose(): void {
    for (const [id, share] of [...this.#held]) {
      this.#drop(id, share);
    }
  }
}

/**
 * Where a [[save as]] of an output is suggested: the notebook's folder, under
 * the variable's name, since the snapshot's own file is in Captain Grid's
 * storage and is never written over. A notebook with no file of its own (the
 * Interactive window) suggests the workspace's folder, or the home folder.
 */
function saveTo(
  notebook: vscode.NotebookDocument,
  name: string | undefined,
  snapshot: () => string,
): SaveTab {
  return {
    kind: "output",
    // The snapshot is never written over: the host refuses it as a tab's own file.
    own: () => [snapshot()].filter((path) => path !== ""),
    folder: () =>
      notebook.uri.scheme === "file"
        ? dirname(notebook.uri.fsPath)
        : (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? homedir()),
    stems: () => ({ shown: name ?? "output" }),
  };
}

/** An output whose frame the kernel no longer holds: said, and not asked again. */
class Unheld extends Error {
  readonly state: Exclude<FrameState, "held">;

  constructor(state: Exclude<FrameState, "held">) {
    super(unheld(state));
    this.state = state;
  }
}

/**
 * One drawing of one output: its grid's relay, its snapshot and, while the
 * pool lets it, its engine.
 */
class OutputViewer implements Member {
  readonly notebook: vscode.NotebookDocument;
  #host: OutputHost;
  #hooks: Hooks;
  #pool: OutputPool<OutputViewer>;
  #snapshots: Snapshots;
  #output: FrameOutput;
  #relay: ViewerRelay;
  #title: string;
  #name: string | undefined;
  /** This drawing's hold on the output's snapshot, while it has one. */
  #hold: { share: Share; release: () => void } | undefined;
  /** Why the frame cannot be drawn for good: its session ended, or the kernel let it go. */
  #failed: Unheld | undefined;
  /** Whether the grid has been told what opened: until it is, every open tells it, and says what failed. */
  #shown = false;
  #opening: Promise<Viewer | undefined> | undefined;
  #gone = new vscode.CancellationTokenSource();
  #cancelled = new Set<() => void>();

  constructor(
    host: OutputHost,
    hooks: Hooks,
    pool: OutputPool<OutputViewer>,
    snapshots: Snapshots,
    notebook: vscode.NotebookDocument,
    output: FrameOutput,
    tell: (message: ToView) => Thenable<boolean>,
  ) {
    this.#host = host;
    this.#hooks = hooks;
    this.#pool = pool;
    this.#snapshots = snapshots;
    this.notebook = notebook;
    this.#output = output;
    const cell = outputCell(notebook, output);
    this.#name = cell && cellVariable(cell.document.getText());
    // The count the cell shows, which is the one the user reads: the kernel's
    // own, as the hook saw it, is ahead of it by whatever else it ran.
    const count = cell?.executionSummary?.executionOrder ?? output.count;
    const place =
      count === null ? notebookName(notebook.uri) : `${notebookName(notebook.uri)} [${count}]`;
    this.#title = this.#name ? `${this.#name} · ${place}` : place;
    const title = this.#title;
    this.#relay = new ViewerRelay(
      {
        tell,
        title,
        named: true,
        saves: host.saves,
        saveTo: saveTo(notebook, this.#name, () => this.#relay.path),
      },
      "",
      {
        revive: () => this.#open(false),
        use: (viewer) => (viewer === this.#relay.viewer ? this.#pool.use(this) : () => {}),
      },
    );
    this.#gone.token.onCancellationRequested(() => {
      for (const listener of [...this.#cancelled]) {
        listener();
      }
    });
  }

  get output(): FrameOutput {
    return this.#output;
  }

  /** What the grid asked: its first `ready` starts the snapshot and the engine. */
  async asked(message: FromView): Promise<void> {
    await this.#relay.asked(message);
    if (message.type === "ready" && !this.#hold && !this.#failed) {
      // What went wrong is said in the output by the open itself.
      this.#open(true).catch(() => {});
    }
  }

  /** `captainGrid.rowNumbers` or `firstRowNumber` has changed (`ViewerRelay.renumber`). */
  renumber(): void {
    this.#relay.renumber();
  }

  /** The pool closes the engine: the rows drawn stay, and the next ask reopens it. */
  close(): void {
    const viewer = this.#relay.viewer;
    this.#relay.attach(undefined);
    viewer?.close();
  }

  dispose(): void {
    this.#gone.cancel();
    this.#pool.remove(this);
    this.close();
    this.#hold?.release();
    this.#hold = undefined;
  }

  /**
   * An engine on this output's snapshot, taking the snapshot first if none
   * has been: `first` for the grid's first open, which is told what opened; a
   * reopening for an ask is not, since its rows are the same file's.
   */
  #open(first: boolean): Promise<Viewer | undefined> {
    this.#opening ??= this.#opened(first).finally(() => {
      this.#opening = undefined;
    });
    return this.#opening;
  }

  async #opened(first: boolean): Promise<Viewer | undefined> {
    // A grid that has seen only a failure is told what opens at last.
    first ||= !this.#shown;
    if (this.#gone.token.isCancellationRequested) {
      return undefined;
    }
    let path: string;
    try {
      path = await this.#snapshotted();
    } catch (failure) {
      if (first) {
        this.#relay.report(sentence(failure));
      }
      throw failure;
    }
    let viewer: Viewer;
    const cancellation = this.#cancellation();
    // The output's card has no Cancel: a tab's Cancel stops the setup they share.
    const shower: SetupShowing = {
      setup: (progress) => this.#relay.setup(progress),
      onSetupPressed: (listener) => this.#relay.onSetupPressed(listener),
      get closed() {
        return cancellation.cancelled;
      },
      cancellation,
    };
    const unfollow = this.#host.setup.follow(shower);
    try {
      viewer = await this.#host.viewers.open(path, { cancellation });
    } catch (failure) {
      const again = () => {
        this.#relay.retrying();
        return this.#open(true).catch(() => {});
      };
      if (this.#host.setup.held(failure, shower, again)) {
        return undefined;
      }
      if (failure instanceof EngineError && failure.code === CANCELLED) {
        return undefined;
      }
      this.#host.log(`[${this.#title}] ${sentence(failure)}`);
      this.#relay.report(sentence(failure));
      throw failure;
    } finally {
      unfollow();
    }
    if (this.#gone.token.isCancellationRequested) {
      viewer.close();
      return undefined;
    }
    viewer.onCrash((reason) => {
      if (this.#relay.viewer !== viewer) {
        return;
      }
      // The next ask opens a new engine on the same snapshot.
      this.#pool.remove(this);
      this.#relay.attach(undefined);
      this.#relay.report(`The Captain Grid engine ${reason}. Scroll or sort to open it again.`);
    });
    this.#relay.attach(viewer, first);
    this.#shown = true;
    this.#pool.add(this);
    return viewer;
  }

  /**
   * The snapshot this drawing reads: shared with any other drawing of the
   * output. A frame that is gone stays gone; any other failure lets go, so
   * the next ask takes it again.
   */
  async #snapshotted(): Promise<string> {
    if (this.#failed) {
      throw this.#failed;
    }
    this.#hold ??= this.#snapshots.of(this.#output, (share, cancellation) =>
      this.#take(share, cancellation),
    );
    const hold = this.#hold;
    try {
      const path = await hold.share.path;
      this.#relay.path = path;
      return path;
    } catch (failure) {
      if (this.#hold === hold) {
        hold.release();
        this.#hold = undefined;
      }
      if (failure instanceof Unheld) {
        this.#failed = failure;
      }
      throw failure;
    }
  }

  /**
   * The frame the kernel holds for this output, written into `share`'s
   * folder: once the kernel is not running a cell, and only if the frame is
   * still there. Given up when every drawing of the output has gone.
   */
  async #take(share: Share, cancellation: vscode.CancellationToken): Promise<string> {
    const kernel = await kernelOf(this.#host, this.notebook.uri);
    const state = kernel
      ? await heldState(this.#hooks, this.notebook, kernel, this.#output, cancellation)
      : "ended";
    if (state !== "held" || !kernel) {
      throw new Unheld(state === "held" ? "ended" : state);
    }
    return takeHeld(
      kernel,
      this.notebook,
      this.#variable(),
      share.folder,
      share.folder.next(),
      cancellation,
      "The output was closed before its snapshot was taken.",
    );
  }

  /** The frame as a snapshot names it and reaches it. */
  #variable(): Variable {
    return {
      name: this.#name ?? "this output",
      evaluateName: heldExpression(this.#output),
    };
  }

  /** A cancellation that fires when this drawing is gone. */
  #cancellation() {
    const token = this.#gone.token;
    const listeners = this.#cancelled;
    return {
      get cancelled() {
        return token.isCancellationRequested;
      },
      onCancel(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
  }
}

/**
 * The state of the frame `held` in `kernel`, the kernel of `notebook`. The
 * frame is of an output, or a side of a compare output. Asked when the kernel
 * is free to answer.
 */
async function heldState(
  hooks: Hooks,
  notebook: vscode.NotebookDocument,
  kernel: JupyterKernel,
  held: Held,
  cancellation: vscode.CancellationToken,
): Promise<FrameState> {
  void hooks.seen(notebook.uri);
  for (;;) {
    try {
      const said = await kernelSession(kernel, notebookName(notebook.uri)).evaluate(
        stateExpression(held),
      );
      return said === "held" || said === "gone" ? said : "ended";
    } catch (failure) {
      if (failure instanceof Refusal && failure.code !== KERNEL_BUSY) {
        // No kernel, no access, another machine: the snapshot is refused
        // the same way, and says so in the words it has for each.
        return "held";
      }
      if (!(failure instanceof Refusal)) {
        return "ended";
      }
    }
    if (!(await finished(kernel, cancellation))) {
      return "ended";
    }
  }
}

/**
 * The cell `output` is one of, whose last line names what it is called and
 * whose count says when: nothing for an output no cell holds any more.
 */
function outputCell(
  notebook: vscode.NotebookDocument,
  output: FrameOutput,
): vscode.NotebookCell | undefined {
  return notebook.getCells().find((cell) => cellOutputs(cell).some((one) => one.id === output.id));
}

/** The id of every Captain Grid output `notebook` holds. */
function outputIds(notebook: vscode.NotebookDocument): Set<string> {
  return new Set(notebook.getCells().flatMap((cell) => cellOutputs(cell).map((one) => one.id)));
}

/** The Captain Grid frame outputs `cell` holds. */
function cellOutputs(cell: vscode.NotebookCell): FrameOutput[] {
  return itemsOf(cell.outputs, FRAME_MIME, frameOutput);
}

/** Each item of type `mime` among `outputs`, as `read` takes its JSON: what it does not take is left out. */
function itemsOf<T>(
  outputs: readonly vscode.NotebookCellOutput[],
  mime: string,
  read: (data: unknown) => T | undefined,
): T[] {
  const decoder = new TextDecoder();
  const found: T[] = [];
  for (const shown of outputs) {
    for (const item of shown.items) {
      if (item.mime !== mime) {
        continue;
      }
      try {
        const output = read(JSON.parse(decoder.decode(item.data)));
        if (output) {
          found.push(output);
        }
      } catch {
        // Not ours to read: another output of the type, written by something else.
      }
    }
  }
  return found;
}

/**
 * Open again the comparison that `output` asks for, from its **Open
 * comparison** button, as the run of the cell opened it. Each frame side comes
 * from the frame that the kernel of `notebook` still holds. Each file side is
 * the file. If the kernel no longer holds a frame (after a restart, in a
 * notebook opened again with a new kernel, or after more compared frames),
 * nothing opens. Then `tell` gives the output the line for frames that are gone.
 */
async function compareAgain(
  host: OutputHost,
  hooks: Hooks,
  notebook: vscode.NotebookDocument,
  output: CompareOutput,
  tell: (line: string) => void,
  cancellation: vscode.CancellationToken,
): Promise<void> {
  const kernel = await kernelOf(host, notebook.uri);
  for (const held of heldFrames(output)) {
    const state = kernel ? await heldState(hooks, notebook, kernel, held, cancellation) : "ended";
    if (state !== "held") {
      tell(unheld(state, "comparison"));
      return;
    }
  }
  const cell = notebook
    .getCells()
    .find((one) =>
      itemsOf(one.outputs, COMPARE_MIME, compareOutput).some((it) => it.id === output.id),
    );
  await compareFrames(host, notebook, cell, output, cancellation);
}

/**
 * Open the comparison that `output` asks for. The tab opens at once, with its
 * ghost. Each frame side is taken as a [[snapshot]] from the kernel when
 * `cell` ends, into a temp folder that goes with the tab. Then the tab reads.
 * A failure is said as for a snapshot from a menu.
 */
async function compareFrames(
  host: OutputHost,
  notebook: vscode.NotebookDocument,
  cell: vscode.NotebookCell | undefined,
  output: CompareOutput,
  cancellation: vscode.CancellationToken,
): Promise<void> {
  const name = notebookName(notebook.uri);
  // The count that the cell shows, as in the title of an output viewer.
  const count = cell?.executionSummary?.executionOrder ?? output.count;
  const place = count === null ? name : `${name} [${count}]`;
  const folder = host.folder();
  // The path of each snapshot is known before it is written, so the tab can open first.
  const planned: Partial<Record<Side, string>> = {};
  for (const side of SIDES) {
    if (isFrame(output[side])) {
      planned[side] = folder.next();
    }
  }
  const paths = comparedPaths(output, planned, place);
  let closed = false;
  const take = async (tab: Cancellation): Promise<void> => {
    const stop = new vscode.CancellationTokenSource();
    const stopped = () => {
      closed = true;
      stop.cancel();
    };
    const listening = [
      tab.onCancel(stopped),
      cancellation.onCancellationRequested(() => stop.cancel()),
    ] as const;
    if (tab.cancelled) {
      stopped();
    }
    try {
      for (const side of SIDES) {
        const one = output[side];
        const path = planned[side];
        if (isFrame(one) && path !== undefined) {
          await takeFrame(host, notebook, output.session, one, side, folder, path, stop.token);
        }
      }
    } finally {
      listening[0]();
      listening[1].dispose();
      stop.dispose();
    }
  };
  try {
    await host.compare(paths, folder, take);
  } catch (failure) {
    folder.remove();
    if (closed || cancellation.isCancellationRequested) {
      return;
    }
    host.log(`[${pairLabel(paths)}] ${sentence(failure)}`);
    void vscode.window.showErrorMessage(sentence(failure));
  }
}

/** Take the frame `one`, the `side` of a compare output of `session`, to `path` when the kernel is not running a cell. */
async function takeFrame(
  host: OutputHost,
  notebook: vscode.NotebookDocument,
  session: string,
  one: FrameSide,
  side: Side,
  folder: OutputFolder,
  path: string,
  cancellation: vscode.CancellationToken,
): Promise<string> {
  const variable: Variable = {
    name: one.name ?? COMPARE_OUTPUT.frame(side),
    evaluateName: heldExpression({ id: one.frame, session }),
  };
  return takeHeld(
    await kernelOf(host, notebook.uri),
    notebook,
    variable,
    folder,
    path,
    cancellation,
    COMPARE_OUTPUT.stopped,
  );
}

/** The kernel of `notebook`, or nothing without the Jupyter extension or a kernel. */
async function kernelOf(
  host: OutputHost,
  notebook: vscode.Uri,
): Promise<JupyterKernel | undefined> {
  const jupyter = host.jupyter();
  return jupyter ? (await jupyter()).kernels.getKernel(notebook) : undefined;
}

/**
 * Write the frame that `variable` reaches to `path` in `folder`, when `kernel`
 * is not running a cell. The frame is of an output viewer, or a side of a
 * comparison that a cell asked for. If `cancellation` fires first, it gives up
 * and says `stopped`.
 */
async function takeHeld(
  kernel: JupyterKernel | undefined,
  notebook: vscode.NotebookDocument,
  variable: Variable,
  folder: OutputFolder,
  path: string,
  cancellation: vscode.CancellationToken,
  stopped: string,
): Promise<string> {
  for (;;) {
    try {
      const taken = await takeSnapshot(
        kernelSession(kernel, notebookName(notebook.uri), folder.path),
        variable,
        path,
      );
      return taken.path;
    } catch (failure) {
      if (!(kernel && failure instanceof SnapshotError && failure.code === KERNEL_BUSY)) {
        throw failure;
      }
    }
    if (!(await finished(kernel, cancellation))) {
      throw new Error(stopped);
    }
  }
}
