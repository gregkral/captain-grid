/**
 * The status-bar item for [[setup]] (ADR-0080): what it says while setup
 * runs, and the current step in its tooltip, in the setup card's words.
 *
 * Apart from `setup.ts`, which the webview's setup card also imports, since
 * this names uv's version and so reads `uv.ts`, which runs only in the host.
 */
import { STEP_LABELS, currentStep } from "./setup.ts";
import type { SetupProgress } from "./setup.ts";
import { describeInstaller } from "./uv.ts";

/**
 * The status-bar item for `progress`: what it says and its tooltip while setup
 * runs, or nothing once setup ended, when the item goes away (ADR-0080).
 */
export function setupStatus(
  progress: SetupProgress,
): { text: string; tooltip: string } | undefined {
  if (progress.ended) {
    return undefined;
  }
  return {
    text: progress.kind === "fresh" ? "Captain Grid: setting up" : "Captain Grid: updating",
    tooltip: describeSetup(progress),
  };
}

/**
 * The current step of a running setup, in words, for the status-bar item's
 * tooltip: the step in progress, as the card names it, or, between two
 * steps, that setup goes on. The uv download also says its host, its try and
 * how much has come; a uv already in place downloads nothing.
 */
export function describeSetup(progress: SetupProgress): string {
  const step = currentStep(progress);
  if (step === undefined) {
    return "Starting setup";
  }
  const download = step === "installer" ? describeInstaller(progress.steps.installer) : undefined;
  return download ?? STEP_LABELS[step];
}
