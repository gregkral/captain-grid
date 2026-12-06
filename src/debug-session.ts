/**
 * A [[snapshot]] taken in a paused debug session: the `SnapshotSession` over
 * the Debug Adapter Protocol.
 *
 * Pure over the protocol: the session is anything with `customRequest`, which
 * `vscode.DebugSession` has, so `extension.ts` hands in VS Code's and a test
 * hands in a fake. Only debugpy is spoken to (the spec's scope), and only
 * through `evaluate` and `stackTrace`.
 */
import { basename } from "./engine/viewer.ts";
import { NOT_PAUSED, Refusal, unquoted } from "./snapshot.ts";
import type { SnapshotSession } from "./snapshot.ts";

/** What a snapshot asks of a debug session: a DAP request, answered with its body. */
export interface DebugSession {
  customRequest(command: string, args?: Record<string, unknown>): Thenable<unknown>;
}

/** A frame a debug session is paused in, which is what an expression is evaluated in. */
export type Paused = { session: DebugSession; threadId: number; frameId: number };

/**
 * The session a snapshot is taken in when `paused` is the frame the debugger
 * is stopped in: an evaluate in that frame, with the `repl` context, and the
 * frame's file and line as its place. With nothing paused it refuses to
 * evaluate, and asks the debugger nothing.
 */
export function pausedSession(paused: Paused | undefined): SnapshotSession {
  return {
    async evaluate(expression) {
      if (!paused) {
        throw new Refusal(NOT_PAUSED);
      }
      const answer = await paused.session.customRequest("evaluate", {
        expression,
        frameId: paused.frameId,
        context: "repl",
      });
      // debugpy answers with the `repr` of what the expression returned.
      return unquoted((answer as { result?: unknown } | undefined)?.result);
    },
    async place() {
      return paused ? placeOf(paused) : undefined;
    },
  };
}

/** The paused frame's file and line, `compare.py:92`, or nothing if the session cannot say. */
async function placeOf(paused: Paused): Promise<string | undefined> {
  let trace: unknown;
  try {
    trace = await paused.session.customRequest("stackTrace", { threadId: paused.threadId });
  } catch {
    return undefined;
  }
  const frames = (trace as { stackFrames?: StackFrame[] } | undefined)?.stackFrames ?? [];
  const frame = frames.find((one) => one.id === paused.frameId);
  const file = frame?.source?.path ?? frame?.source?.name;
  if (!frame || !file) {
    return undefined;
  }
  return `${basename(file)}:${frame.line}`;
}

/** The part of a DAP stack frame a place is made from. */
type StackFrame = { id: number; line: number; source?: { name?: string; path?: string } };
