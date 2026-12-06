/**
 * Running a command and reading it as it writes, for building the managed
 * environment.
 *
 * Fetching a Python and installing polars is tens of seconds on a cold cache,
 * and a progress notification that says nothing for tens of seconds is
 * indistinguishable from a hang. So this is a spawn rather than the buffered
 * `execFile` the probe uses: the output channel fills while uv works.
 *
 * Cancelling kills the process, as cancelling an opening engine does
 * (ADR-0028): whatever it leaves on disk is its caller's to clear, and the
 * caller only knows it can once the process has gone, so the promise still
 * waits for `close`.
 */
import { spawn } from "node:child_process";
import type { Cancellation } from "./supervise.ts";

/**
 * Running a command and watching it write, rather than waiting for it to stop.
 *
 * `env` is added to the extension host's own environment rather than replacing
 * it, so a proxy the user has set still reaches the tool. A `cancellation` that
 * fires stops the command, which then answers with whatever exit it had — `null`
 * when a signal ended it.
 */
export type RunStreaming = (
  command: string,
  args: string[],
  onOutput: (text: string) => void,
  options?: { env?: Record<string, string>; cancellation?: Cancellation },
) => Promise<number | null>;

/** Any command line as the user would have typed it, a part with a space quoted. */
export function spellArgv(parts: readonly string[]): string {
  return parts.map((part) => (part.includes(" ") ? `"${part}"` : part)).join(" ");
}

/** A `RunStreaming` that starts every command in `cwd`: the extension's own folder, never a workspace (ADR-0104). */
export const streamingRunner =
  (cwd: string): RunStreaming =>
  (command, args, onOutput, options = {}) =>
    new Promise((resolve, reject) => {
      const { env, cancellation } = options;
      const child = spawn(command, args, {
        windowsHide: true,
        cwd,
        env: env ? { ...process.env, ...env } : undefined,
      });
      const stopListening = cancellation?.onCancel(() => child.kill());
      if (cancellation?.cancelled) {
        child.kill();
      }
      child.stdout?.setEncoding("utf8");
      child.stderr?.setEncoding("utf8");
      // pip writes progress to stdout and warnings to stderr, and the user wants
      // both in the order they happened rather than sorted by stream. A chunk is
      // not a line — uv writes `Using ` and `CPython 3.14.7` separately — so what
      // follows a stream's last newline waits for the rest of its line.
      const relay = (stream: NodeJS.ReadableStream | null) => {
        let pending = "";
        stream?.on("data", (chunk: string) => {
          const lines = (pending + chunk).split(/\r?\n/);
          pending = lines.pop() ?? "";
          lines.forEach(emit);
        });
        return () => emit(pending);
      };
      const emit = (line: string) => {
        if (line.trim()) {
          onOutput(line);
        }
      };
      const flushOut = relay(child.stdout);
      const flushErr = relay(child.stderr);
      child.once("error", (failure) => {
        stopListening?.();
        reject(failure);
      });
      child.once("close", (code) => {
        stopListening?.();
        flushOut();
        flushErr();
        resolve(code);
      });
    });
