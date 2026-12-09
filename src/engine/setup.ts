/**
 * [[Setup]] as typed progress: which step it is on, how far each download has
 * gone, what kind of setup it is, and how it ended.
 *
 * The build of the [[managed environment]] reports these events, and not
 * message strings, so that each place that shows setup draws it from the same
 * facts: the status-bar item and the setup card (ADR-0080). The extension
 * host keeps one `Setup`, and a tab that opens while setup runs gets its
 * progress at once, not only the next event.
 *
 * Like the rest of `src/engine/`, this does not import `vscode`. It also
 * imports nothing that runs only in the host, as the webview's setup card
 * (`loading.ts`) imports its step names (`STEP_LABELS`). The status-bar
 * item's words are in `setup-status.ts`.
 */
import type { Cancellation } from "./supervise.ts";
import { TabWaits } from "./tab-waits.ts";

/** The steps of a setup in order, and the wait for another window's setup. */
export type SetupStep = "installer" | "python" | "engine" | "waiting";

export type StepState = "next" | "now" | "done" | "failed";

/** Where one step is. Bytes are there only where the build knows them. */
export type StepProgress = {
  state: StepState;
  received?: number;
  /** The whole download, if the server said how much was coming. */
  total?: number;
  /** The host the installer downloads from, and which try this is. */
  from?: string;
  attempt?: number;
  /** The data engine step's last part: the check of what uv built. */
  checking?: boolean;
};

/** A fresh install for an `absent` environment, an update for a `stale` one. */
export type SetupKind = "fresh" | "update";

export type SetupEnd =
  | { state: "ready" }
  /**
   * `reason` is written to follow "Captain Grid could not …: ". `offline` is
   * there when setup could not reach the internet, which the card says in its
   * own plain words.
   */
  | { state: "failed"; reason: string; offline?: true }
  | { state: "stopped" };

/** One step moves. */
export type StepEvent = { step: SetupStep } & StepProgress;

/** What the build reports: a setup begins, one of its steps moves, or it ends. */
export type SetupEvent = StepEvent | { kind: SetupKind } | { end: SetupEnd };

/** How the parts of the build that do the steps report them. */
export type ReportStep = (event: StepEvent) => void;

/**
 * A button on the setup card, in the order it shows. Open, compare and close
 * show only on the [[setup tab]]'s Ready card, and only the setup tab handles
 * them (`SetupTab`). The shared ones go to `SetupButtons`.
 */
export type SetupButton = SharedSetupButton | "open" | "compare" | "close";

/** A button that every setup card can show, which `SetupButtons` handles. */
export type SharedSetupButton = "cancel" | "retry" | "log";

/** The shared buttons: the compiler holds this list to `SharedSetupButton`. */
const SHARED: Record<SharedSetupButton, true> = { cancel: true, retry: true, log: true };

/** Whether every setup card can show `button`, and `SetupButtons` handles it. */
export function isSharedSetupButton(button: SetupButton): button is SharedSetupButton {
  return Object.hasOwn(SHARED, button);
}

/**
 * A tab or an output whose opening can wait on setup, which its ghost
 * shows (ADR-0080): a viewer's, a comparison's, or a notebook output's.
 */
export type SetupShowing = {
  setup(progress: SetupProgress | undefined): void;
  onSetupPressed(listener: (action: SharedSetupButton) => void): void;
  readonly closed: boolean;
  readonly cancellation: Cancellation;
};

export type SetupProgress = {
  kind: SetupKind;
  /** When the setup began, in `Date.now()` milliseconds. */
  started: number;
  steps: Readonly<Record<SetupStep, StepProgress>>;
  /** How it ended, and when, in `Date.now()` milliseconds; nothing while it runs. */
  ended?: SetupEnd & { at: number };
};

/** The progress after `event`. A step that no setup began changes nothing. */
function fold(
  progress: SetupProgress | undefined,
  event: SetupEvent,
  now: number,
): SetupProgress | undefined {
  if ("kind" in event) {
    const next = { state: "next" } as const;
    return {
      kind: event.kind,
      started: now,
      steps: { installer: next, python: next, engine: next, waiting: next },
    };
  }
  if (!progress) {
    return undefined;
  }
  if ("end" in event) {
    return { ...progress, ended: { ...event.end, at: now } };
  }
  const { step, ...where } = event;
  return { ...progress, steps: { ...progress.steps, [step]: where } };
}

/**
 * The one current setup progress in the extension host, and who listens to it.
 *
 * A listener that subscribes while a setup runs, or after one ended, hears its
 * progress at once. One that subscribes before any setup hears nothing until
 * one begins.
 */
export class Setup {
  #now: () => number;
  #current: SetupProgress | undefined;
  #listeners = new Set<(progress: SetupProgress) => void>();

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** The latest setup's progress, or nothing if no setup began. */
  get current(): SetupProgress | undefined {
    return this.#current;
  }

  /** Whether a setup runs now. */
  get running(): boolean {
    return this.#current !== undefined && this.#current.ended === undefined;
  }

  /** Take one event from the build. Bound, so it can be handed on as it is. */
  report = (event: SetupEvent): void => {
    const next = fold(this.#current, event, this.#now());
    if (!next || next === this.#current) {
      return;
    }
    this.#current = next;
    for (const listener of [...this.#listeners]) {
      listener(next);
    }
  };

  /** Listen from now on, hearing the current progress at once. Answers with the way to stop. */
  subscribe(listener: (progress: SetupProgress) => void): () => void {
    this.#listeners.add(listener);
    if (this.#current) {
      listener(this.#current);
    }
    return () => this.#listeners.delete(listener);
  }
}

/**
 * What the setup card's buttons do, for every tab of the window alike.
 * Setup is one for the window, so each button acts for every tab that waits
 * on it: Cancel stops the setup that runs now, and Retry starts one new
 * setup, also from the setup tab, where no file waits, and opens again every
 * tab whose setup stopped or failed, which joins it (ADR-0080).
 */
export class SetupButtons {
  #actions: { showLog(): void; start(): void };
  #stop: { stop(): void } | undefined;
  #waiting = new TabWaits();

  constructor(actions: { showLog(): void; start(): void }) {
    this.#actions = actions;
  }

  /** A setup begins, which `stop` stops. */
  running(stop: { stop(): void }): void {
    this.#stop = stop;
  }

  /** `tab`'s setup stopped or failed: a Retry opens it again with `again`. */
  wait(tab: SetupShowing, again: () => Promise<unknown>): void {
    this.#waiting.wait(tab, again);
  }

  /** A button pressed on any setup card. Bound, so it can be handed on as it is. */
  press = (action: SharedSetupButton): void => {
    if (action === "log") {
      return this.#actions.showLog();
    }
    if (action === "cancel") {
      return this.#stop?.stop();
    }
    this.#actions.start();
    this.#waiting.openAgain();
  };
}

/**
 * What each step is called, on the setup card and in the status-bar item's
 * tooltip: the one place the steps are named.
 */
export const STEP_LABELS: Readonly<Record<SetupStep, string>> = {
  installer: "Get the installer (uv)",
  python: "Get Python",
  engine: "Install the data engine (polars)",
  waiting: "Wait for another VS Code window to do setup",
};

/**
 * The step `progress` is on now: the wait for another window's setup while
 * it waits, else the step in progress; nothing between two steps.
 */
export function currentStep(progress: SetupProgress): SetupStep | undefined {
  const { steps } = progress;
  if (steps.waiting.state === "now") {
    return "waiting";
  }
  return (["installer", "python", "engine"] as const).find((step) => steps[step].state === "now");
}
