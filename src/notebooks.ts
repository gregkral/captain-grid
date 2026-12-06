/**
 * A notebook's DataFrame opened as a [[snapshot]] taken in its kernel
 * (ADR-0051): *Open 'df' with Captain Grid* on the status bar of a cell that ends
 * in a DataFrame's bare name, and the kernel a notebook variable's snapshot is
 * taken in, whichever view it was clicked in.
 *
 * The kernel is reached through the Jupyter extension's public API, a soft
 * dependency: without `ms-toolsai.jupyter` nothing here is registered and
 * nothing is said, and it is registered once that extension is installed
 * later in the window's life. The host's viewer does the rest, as it does for
 * a breakpoint's snapshot; this file only finds the variable and the kernel,
 * and says when the kernel's session ends: it restarts, it shuts down, or its
 * notebook closes.
 */
import * as vscode from "vscode";
import { cellVariable } from "./cell-variable.ts";
import type { NotebookReference } from "./clicked-variable.ts";
import { kernelSession } from "./kernel-session.ts";
import type { Kernel } from "./kernel-session.ts";
import { KERNEL_ACCESS_DENIED, KERNEL_BUSY, Refusal, snapshotable } from "./snapshot.ts";
import type { SnapshotOrigin } from "./snapshot.ts";

const JUPYTER = "ms-toolsai.jupyter";

/** The notebook types the Jupyter extension runs: `.ipynb` files and the Interactive window. */
const NOTEBOOK_TYPES = ["jupyter-notebook", "interactive"];

/** The snapshot command, which the cell's status bar item runs as a variables view's menu does. */
const OPEN = "captainGrid.snapshotViewer";

/** A kernel as the Jupyter extension's API hands it out, which says each change of its status. */
export type JupyterKernel = Kernel & { onDidChangeStatus: vscode.Event<string> };

/** The part of the Jupyter extension's exports this file uses. */
export type Jupyter = {
  kernels: { getKernel(uri: vscode.Uri): Thenable<JupyterKernel | undefined> };
};

/**
 * The statuses a kernel's session ends at: a restart loses every variable, and
 * a shutdown the kernel itself (the Jupyter extension 2025.9's `KernelStatus`).
 */
export const ENDING = new Set(["restarting", "autorestarting", "terminating", "dead"]);

/**
 * What the cell's status bar item hands its command: the shape VS Code's
 * Notebook Variables view hands it, the notebook's URI as text and the name.
 */
type NotebookVariable = { source: string; name: string };

/** The notebook route: its status bar item, and the kernel a notebook variable's snapshot is taken in. */
export type Notebooks = vscode.Disposable & {
  /** The kernel of the notebook `notebook` names; nothing without the Jupyter extension. */
  origin(notebook: NotebookReference): SnapshotOrigin | undefined;
};

/** Registers the notebook route once the Jupyter extension is installed, now or later. */
export function registerNotebooks(): Notebooks {
  const registered: vscode.Disposable[] = [];
  const register = () => {
    const jupyter = installedJupyter();
    if (!jupyter || registered.length) {
      return;
    }
    const provider = new CellVariables(jupyter);
    registered.push(
      provider,
      ...NOTEBOOK_TYPES.map((type) =>
        vscode.notebooks.registerNotebookCellStatusBarItemProvider(type, provider),
      ),
    );
  };
  register();
  const installed = vscode.extensions.onDidChange(register);
  return {
    origin(notebook) {
      const jupyter = installedJupyter();
      return jupyter && kernelOrigin(jupyter, notebookUri(notebook));
    },
    dispose() {
      installed.dispose();
      registered.forEach((one) => one.dispose());
    },
  };
}

/** What fetches the Jupyter extension's API, activating it first; nothing if it is not installed. */
export function installedJupyter(): (() => Promise<Jupyter>) | undefined {
  const extension = vscode.extensions.getExtension<Jupyter>(JUPYTER);
  if (!extension) {
    return undefined;
  }
  return async () => (extension.isActive ? extension.exports : extension.activate());
}

/**
 * The notebook `notebook` names: its URI, the open notebook whose file is at
 * its path, as Data Wrangler finds the Jupyter pane's, or the one in front
 * when it names none. A path no open notebook has is nothing, rather than the
 * notebook in front, whose kernel may hold another variable of that name.
 */
function notebookUri(notebook: NotebookReference): vscode.Uri | undefined {
  if ("uri" in notebook) {
    return vscode.Uri.parse(notebook.uri);
  }
  if ("path" in notebook) {
    return vscode.workspace.notebookDocuments.find((one) => one.uri.path === notebook.path)?.uri;
  }
  return vscode.window.activeNotebookEditor?.notebook.uri;
}

/**
 * *Open '<name>' with Captain Grid* on a Python cell that has run and whose last
 * line is the bare name of a variable a snapshot is taken of.
 *
 * The type is asked of the kernel, writing nothing, so an int or a string gets
 * no item; the kernel the cell ran in is the only one asked. Asked again each
 * time a cell's run is recorded, and of the text as it ran, so the item
 * follows the cell's latest run rather than an edit not yet run. Where Captain Grid
 * was not allowed access to the kernel the type cannot be asked, and the item
 * is offered anyway, for its click to say why it cannot be taken. A kernel
 * still running a cell is asked once it has finished.
 *
 * Withdrawn from a notebook's cells when its kernel restarts or shuts down,
 * whose variables are gone, until each cell is run again.
 */
class CellVariables implements vscode.NotebookCellStatusBarItemProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCellStatusBarItems = this.changed.event;
  /** Each cell's text as it last ran in this window's kernel, by the notebook's URI, then the cell's. */
  private readonly ranText = new Map<string, Map<string, string>>();
  private readonly ran = vscode.workspace.onDidChangeNotebookDocument((change) => {
    const runs = change.cellChanges.filter((one) => one.executionSummary);
    for (const { cell } of runs) {
      const notebook = cell.notebook.uri.toString();
      const cells = this.ranText.get(notebook) ?? new Map<string, string>();
      this.ranText.set(notebook, cells.set(cell.document.uri.toString(), cell.document.getText()));
    }
    if (runs.length) {
      this.changed.fire();
    }
  });
  /** Each notebook an item was asked of, its kernel followed to its end. */
  private readonly followed = new Map<string, vscode.Disposable>();

  private readonly jupyter: () => Promise<Jupyter>;

  constructor(jupyter: () => Promise<Jupyter>) {
    this.jupyter = jupyter;
  }

  async provideCellStatusBarItems(
    cell: vscode.NotebookCell,
    token: vscode.CancellationToken,
  ): Promise<vscode.NotebookCellStatusBarItem[]> {
    const run = cell.executionSummary;
    if (
      cell.kind !== vscode.NotebookCellKind.Code ||
      cell.document.languageId !== "python" ||
      run?.executionOrder === undefined ||
      run.success === false
    ) {
      return [];
    }
    const text = this.ranText.get(cell.notebook.uri.toString())?.get(cell.document.uri.toString());
    const name = text === undefined ? undefined : cellVariable(text);
    if (!name) {
      return [];
    }
    const kernel = await (await this.jupyter()).kernels.getKernel(cell.notebook.uri);
    if (!kernel) {
      return [];
    }
    this.follow(kernel, cell.notebook.uri);
    if (!(await offered(kernel, notebookName(cell.notebook.uri), name, token))) {
      return [];
    }
    const item = new vscode.NotebookCellStatusBarItem(
      `Open '${name}' with Captain Grid`,
      vscode.NotebookCellStatusBarAlignment.Left,
    );
    const clicked: NotebookVariable = { source: cell.notebook.uri.toString(), name };
    item.command = {
      command: OPEN,
      title: "Open with Captain Grid",
      arguments: [clicked],
    };
    item.tooltip = `Open a snapshot of ${name} in a Captain Grid viewer`;
    return [item];
  }

  /** Forget what ran in `notebook` when `kernel`, its kernel, restarts or shuts down, or it closes. */
  private follow(kernel: JupyterKernel, notebook: vscode.Uri) {
    const key = notebook.toString();
    if (this.followed.has(key)) {
      return;
    }
    const ending = kernelEnded(kernel, notebook, () => {
      ending.dispose();
      this.followed.delete(key);
      if (this.ranText.delete(key)) {
        this.changed.fire();
      }
    });
    this.followed.set(key, ending);
  }

  dispose() {
    this.ran.dispose();
    this.followed.forEach((one) => one.dispose());
    this.changed.dispose();
  }
}

/**
 * Whether `name` gets the item: a variable a snapshot is taken of, or one
 * Captain Grid may not ask about. Asked again each time a busy `kernel` finishes
 * what it is running — the cell whose run asked, as often as not, whose
 * kernel says it is idle only after VS Code has recorded the run.
 */
async function offered(
  kernel: JupyterKernel,
  notebook: string,
  name: string,
  token: vscode.CancellationToken,
): Promise<boolean> {
  for (;;) {
    try {
      return await snapshotable(kernelSession(kernel, notebook), name);
    } catch (failure) {
      const code = failure instanceof Refusal ? failure.code : undefined;
      if (code !== KERNEL_BUSY) {
        return code === KERNEL_ACCESS_DENIED;
      }
    }
    if (!(await finished(kernel, token))) {
      return false;
    }
  }
}

/** Once `kernel` says it is anything but busy: true, or false if `token` gives up waiting first. */
export function finished(kernel: JupyterKernel, token: vscode.CancellationToken): Promise<boolean> {
  if (kernel.status !== "busy") {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const done = (answer: boolean) => {
      status.dispose();
      cancelled.dispose();
      resolve(answer);
    };
    const status = kernel.onDidChangeStatus((now) => {
      if (now !== "busy") {
        done(true);
      }
    });
    const cancelled = token.onCancellationRequested(() => done(false));
  });
}

/**
 * The kernel of the notebook at `uri` as a source of snapshots: whichever
 * kernel it has when one is taken, told the folder the snapshot is written in,
 * and ended when that kernel restarts or shuts down, or the notebook closes —
 * a kernel started since holds none of the variables the snapshot was of.
 * Without a notebook it has no kernel, and a snapshot is refused as one is in
 * a notebook whose kernel is not running.
 */
function kernelOrigin(
  jupyter: () => Promise<Jupyter>,
  uri: vscode.Uri | undefined,
): SnapshotOrigin {
  const kernelOf = async () => (uri ? (await jupyter()).kernels.getKernel(uri) : undefined);
  return {
    session: async (folder) =>
      kernelSession(await kernelOf(), uri ? notebookName(uri) : "", folder),
    onEnded: (listener) => {
      let followed: vscode.Disposable | undefined;
      let over = false;
      void (async () => {
        const kernel = await kernelOf();
        if (over) {
          return;
        }
        if (!kernel || !uri || ENDING.has(kernel.status)) {
          over = true;
          return listener();
        }
        followed = kernelEnded(kernel, uri, () => {
          followed?.dispose();
          over = true;
          listener();
        });
      })();
      return new vscode.Disposable(() => {
        over = true;
        followed?.dispose();
      });
    },
  };
}

/**
 * Call `listener` when the session of `kernel`, the kernel of the notebook at
 * `uri`, ends: the kernel restarts or shuts down, or the notebook closes. It
 * may be called more than once, until the returned disposable is disposed.
 */
export function kernelEnded(
  kernel: JupyterKernel,
  uri: vscode.Uri,
  listener: () => void,
): vscode.Disposable {
  const followed = [
    kernel.onDidChangeStatus((status) => {
      if (ENDING.has(status)) {
        listener();
      }
    }),
    vscode.workspace.onDidCloseNotebookDocument((notebook) => {
      if (notebook.uri.toString() === uri.toString()) {
        listener();
      }
    }),
  ];
  return new vscode.Disposable(() => followed.forEach((one) => one.dispose()));
}

/** The notebook's file name, `analysis.ipynb`, as a snapshot's title names it. */
export function notebookName(uri: vscode.Uri): string {
  return uri.path.split("/").pop() || uri.path;
}
