/**
 * A [[snapshot]] taken in a notebook's kernel: the `SnapshotSession` over the
 * Jupyter extension's public API (ADR-0051).
 *
 * Pure over that API: the kernel is anything with `executeCode`, which the
 * API's `Kernel` has, so `extension.ts` hands in the Jupyter extension's and a
 * test hands in a fake. `executeCode` runs code without moving the execution
 * count or the history, but a result it displays still rebinds IPython's `_`
 * (ipykernel 7 over the Jupyter extension 2025.9); so the expression's answer
 * is printed and read back from stdout, which rebinds nothing, and the
 * kernel's variables are as they were.
 */
import {
  KERNEL_ACCESS_DENIED,
  KERNEL_BUSY,
  KERNEL_REMOTE,
  NO_KERNEL,
  Refusal,
} from "./snapshot.ts";
import type { SnapshotSession } from "./snapshot.ts";

/** One output of an execution, as the Jupyter API hands it back. */
export type Output = { items: { mime: string; data: Uint8Array }[] };

/** What a snapshot asks of a Jupyter kernel. */
export interface Kernel {
  /** `busy` while it runs a cell, as the kernel last said; `idle`, `restarting`, `dead` and the rest otherwise. */
  readonly status: string;
  executeCode(code: string, token: CancellationToken): AsyncIterable<Output>;
}

/** The part of VS Code's `CancellationToken` the API reads: an execution here is never cancelled. */
type CancellationToken = {
  isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
};
const NEVER: CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose() {} }),
};

const STDOUT = "application/vnd.code.notebook.stdout";
const ERROR = "application/vnd.code.notebook.error";

/** The name of the error `executeCode` rejects with when Captain Grid was not allowed access. */
const ACCESS_REVOKED = "vscode.jupyter.apiAccessRevoked";
/** What `executeCode` rejects with for a kernel that has ended: disposed, dead, or not connected. */
const ENDED = /^Kernel (is disposed|is dead|connection not available)/;

/**
 * The session a snapshot is taken in when `kernel` is the notebook's, `notebook`
 * its file name. `folder` is one Captain Grid made on this machine for the
 * snapshot to be written in: a kernel that cannot see it runs on another
 * machine, and is refused before the expression runs. Without a kernel it
 * refuses to evaluate, and so does it while the kernel is running a cell:
 * `executeCode` would queue the expression behind the cell, and a snapshot
 * would wait as long as the cell does. A kernel busy only with Captain Grid's own
 * request — an output viewer's snapshot as the user asks for another — is
 * waited out instead: that is Captain Grid's to finish, and quickly.
 */
export function kernelSession(
  kernel: Kernel | undefined,
  notebook: string,
  folder?: string,
): SnapshotSession {
  return {
    async evaluate(expression) {
      if (!kernel) {
        throw new Refusal(NO_KERNEL);
      }
      if (kernel.status === "busy" && !(await ownBusy(kernel))) {
        throw new Refusal(KERNEL_BUSY);
      }
      if (
        folder !== undefined &&
        (await run(kernel, `__import__('os').path.isdir(${JSON.stringify(folder)})`)) !== "True"
      ) {
        throw new Refusal(KERNEL_REMOTE);
      }
      return run(kernel, expression);
    },
    async place() {
      if (!kernel) {
        return notebook;
      }
      // The count the next cell will take, less one: the one Jupyter printed last.
      const count = await run(kernel, "get_ipython().execution_count - 1").catch(() => "");
      return /^\d+$/.test(count) ? `${notebook} [${count}]` : notebook;
    },
  };
}

/** Captain Grid's own requests each kernel is running, or has queued. */
const running = new WeakMap<Kernel, Set<Promise<unknown>>>();

/** How long a kernel may go on saying it is busy after Captain Grid's last request has answered: its `idle` comes separately. */
const SETTLE_MS = 500;
const SETTLE_POLL_MS = 10;

/**
 * Whether `kernel`'s being busy was Captain Grid's own doing: once every request
 * of Captain Grid's has answered, the kernel says it is idle within `SETTLE_MS`.
 * False at once when Captain Grid has asked nothing of it, since then the cell
 * that has it busy is the user's.
 */
async function ownBusy(kernel: Kernel): Promise<boolean> {
  let waited = false;
  for (let asked = running.get(kernel); asked?.size; asked = running.get(kernel)) {
    waited = true;
    await Promise.allSettled([...asked]);
  }
  if (!waited) {
    return false;
  }
  for (let slept = 0; kernel.status === "busy" && slept < SETTLE_MS; slept += SETTLE_POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, SETTLE_POLL_MS));
  }
  return kernel.status !== "busy";
}

/**
 * What `expression` printed in `kernel`. A raise is Python's message; a kernel
 * that would not run it is a `Refusal`.
 */
function run(kernel: Kernel, expression: string): Promise<string> {
  return execute(kernel, `print((${expression}), end='')`);
}

/**
 * What `code`, statements, wrote to stdout in `kernel`: `run` for an
 * expression, and the output viewer's installation (`kernel-display.ts`) for
 * what an expression cannot say. Failing as `run` does, and queued behind a
 * cell the kernel is running rather than refused: the asker decides whether
 * to wait.
 */
export function execute(kernel: Kernel, code: string): Promise<string> {
  const answer = executing(kernel, code);
  let asked = running.get(kernel);
  if (!asked) {
    asked = new Set();
    running.set(kernel, asked);
  }
  const mine = asked;
  mine.add(answer);
  void answer.finally(() => mine.delete(answer)).catch(() => {});
  return answer;
}

async function executing(kernel: Kernel, code: string): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  try {
    for await (const output of kernel.executeCode(code, NEVER)) {
      for (const item of output.items) {
        if (item.mime === STDOUT) {
          text += decoder.decode(item.data);
        } else if (item.mime === ERROR) {
          const raised = JSON.parse(decoder.decode(item.data)) as {
            name?: string;
            message?: string;
          };
          throw new Error(`${raised.name}: ${raised.message}`);
        }
      }
    }
  } catch (failure) {
    if (failure instanceof Error && failure.name === ACCESS_REVOKED) {
      throw new Refusal(KERNEL_ACCESS_DENIED);
    }
    if (failure instanceof Error && ENDED.test(failure.message)) {
      throw new Refusal(NO_KERNEL);
    }
    throw failure;
  }
  return text;
}
