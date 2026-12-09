/**
 * A [[viewer]] while its file is being read: a ghost of the grid it will be.
 *
 * The tab opens before the file is read (ADR-0038), and a big workbook takes
 * seconds to read, so something has to stand where the grid will. Not a
 * spinner in an empty page: an empty header strip, the row-number gutter and
 * faint bars where cells will be, with a shimmer passing over them, so the grid that
 * arrives lands where the eye already is. A card on it names the file, its size
 * and how long the read has taken. The read is one call to the engine with no
 * progress to report (ADR-0018), so nothing here pretends to a percentage.
 *
 * A comparison stands the same ghost from the moment it is asked for
 * (ADR-0054), split into its two panes, with a card naming both files, the
 * step the engine is on and a Cancel: the one place a user can stop it.
 *
 * Fast files never see it: it fades in only once the read has taken longer
 * than `QUIET` since the host started it. The start is the host's and not the
 * page's, so a view rebuilt mid-read (ADR-0060) carries on counting rather
 * than starting again from nothing, and shows at once rather than fading in a
 * second time.
 */

import { SETUP_DOWNLOAD_MB } from "../engine/pins.ts";
import { STEP_LABELS, currentStep, isSharedSetupButton } from "../engine/setup.ts";
import { engineMemory } from "../engine-memory.ts";
import type {
  SetupButton,
  SetupProgress,
  SharedSetupButton,
  StepProgress,
  StepState,
} from "../engine/setup.ts";
import { CHECK_GLYPH, ERROR_GLYPH, glyphIcon } from "./dom.ts";
import { size } from "./numeral.ts";
import { ORPHANED, REOPEN } from "./messages.ts";
import { tabTitle } from "./viewer.ts";
import { QUIET } from "./late.ts";

/** How long a wait lasts before its clock line says the engine memory: a fast open does not flicker. */
const MEMORY_AFTER = 2_000;
/** Rows and cells of ghost: enough to fill a tall, wide tab; what does not fit is clipped. */
const ROWS = 60;
const CELLS = 14;
/** Bar lengths, as shares of a cell, cycled so the rows do not line up like a pattern. */
const LENGTHS = [0.62, 0.38, 0.8, 0.5, 0.7, 0.44, 0.9, 0.56, 0.33, 0.74, 0.48, 0.66];

/** Milliseconds as whole minutes and seconds, never negative. */
function minutesSeconds(milliseconds: number): [number, number] {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return [Math.floor(seconds / 60), seconds % 60];
}

/** How long setup took, in words: `24 s`, `1 min 23 s`. */
function tookTime(milliseconds: number): string {
  const [minutes, seconds] = minutesSeconds(milliseconds);
  return minutes === 0 ? `${seconds} s` : `${minutes} min ${seconds} s`;
}

/** Milliseconds as a clock reads them, in whole seconds: `01:23`. */
export function elapsed(milliseconds: number): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const [minutes, seconds] = minutesSeconds(milliseconds);
  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * The tab's [[engine memory]] as its engine last reported it, or nothing
 * before a report has come and while the setting turns the number off. The engine reports only a change of more than
 * 1%, so the last report is still the number now (ADR-0098).
 */
let reported: number | undefined;

/**
 * The tab's engine has reported its engine memory: each ghost's clock line
 * says it from its next tick. No bytes takes the number away: the setting
 * `captainGrid.showEngineMemory` went off.
 */
export function engineMemoryReported(bytes: number | undefined): void {
  reported = bytes;
}

/**
 * A clock line, as `time` says it, and the engine memory after it once the
 * wait has lasted `MEMORY_AFTER` and the engine has reported. The one place a
 * viewer's wait and a comparison's add it (parity).
 */
function withMemory(time: string, waited: number, bytes: number | undefined): string {
  return waited < MEMORY_AFTER || bytes === undefined
    ? time
    : `${time} · engine ${engineMemory(bytes)}`;
}

/** What a viewer's clock line says at `now`: the file's size, the time so far, and the engine memory. */
export function readClock(loading: Loading, now: number, bytes: number | undefined): string {
  const waited = now - loading.since;
  const time = elapsed(waited);
  return withMemory(
    loading.bytes === undefined ? time : `${size(loading.bytes)} · ${time}`,
    waited,
    bytes,
  );
}

/** What a comparison's clock line says at `now`: the time so far, and the engine memory. */
export function pairClock(pairing: Pairing, now: number, bytes: number | undefined): string {
  const waited = now - pairing.since;
  return withMemory(elapsed(waited), waited, bytes);
}

/** What the ghost says: the file, how big it is, and when the host started reading it. */
export interface Loading {
  title: string;
  /** Absent when the file could not be looked at before it was read. */
  bytes?: number;
  /** When the read started, in the host's `Date.now()`. */
  since: number;
  /** What it is waiting on that its heading does not say: the environment being built. */
  step?: string;
  /** Whether the card carries a Cancel: a tab's read does, an output's does not. */
  cancellable?: boolean;
  /** The [[setup]] the read waits on, which the card shows in place of its words. */
  setup?: SetupProgress;
}

/** One file of a pair as its ghost names it. */
export interface GhostFile {
  title: string;
  /** Absent when the file could not be looked at before it was read. */
  bytes?: number;
}

/** What a comparison's ghost says: both files, the step it is on, and when the host started it. */
export interface Pairing {
  /** What the pair is waiting on: being compared, unless said otherwise. */
  heading?: string;
  left: GhostFile;
  right: GhostFile;
  /** The step the engine is on, as the user reads it: never a percentage (ADR-0018). */
  step: string;
  /** The step in full, on hover: every change an apply makes, one to a line. */
  hover?: string;
  /** When the comparison was asked for, in the host's `Date.now()`. */
  since: number;
  /** Where the [[pane divider]] was left, so the grid that arrives splits where the ghost did. */
  split?: number;
  /** The [[setup]] the pair waits on, which the card shows in place of its words. */
  setup?: SetupProgress;
}

/** The words on a comparison's card, apart from the clock. */
export interface PairCard {
  heading: string;
  /** Left then right, each with its size where it could be looked at. */
  files: [string, string];
  step: string;
  hover?: string;
}

/** What a comparison's card says. */
export function pairCard(pairing: Pairing): PairCard {
  const named = (file: GhostFile): string =>
    file.bytes === undefined ? file.title : `${file.title} · ${size(file.bytes)}`;
  const card: PairCard = {
    heading: pairing.heading ?? "Comparing",
    files: [named(pairing.left), named(pairing.right)],
    step: pairing.step,
  };
  return pairing.hover === undefined ? card : { ...card, hover: pairing.hover };
}

/** The words on a viewer's card, apart from the size and the clock. */
export interface ReadCard {
  heading: string;
  step?: string;
}

/** What a viewer's card says. */
export function readCard(loading: Loading): ReadCard {
  const heading = `Reading ${loading.title}`;
  return loading.step === undefined ? { heading } : { heading, step: loading.step };
}

/** What a setup card is drawn from: the setup, the files that wait on it, and the time now. */
export interface SetupShown {
  progress: SetupProgress;
  /**
   * The names of the files that open when setup is done: one, or a pair; or
   * none, in the [[setup tab]], where no file waits.
   */
  files: readonly string[];
  /** The page's `Date.now()`, which the slow line is measured to. */
  now: number;
  /** Whether the card carries a Cancel while setup runs: a tab's does, an output's does not. */
  cancellable: boolean;
}

/** The words on a setup card, apart from the clock (`design-brief.md` of the setup work). */
export interface SetupCard {
  heading: string;
  /** The line under the heading: the promise, or why setup stopped or failed. */
  promise: string;
  /** Which file opens when setup is done; empty in the setup tab. */
  file: string;
  steps: SetupRow[];
  /** Under the steps of the setup tab while setup runs: that the user can open a file now. */
  free?: string;
  /** Said once setup has run for `SLOW`, so a long wait does not look like a hang. */
  slow?: string;
  buttons: SetupButton[];
  /** Whether setup still runs: its clock ticks and its bars move. */
  running: boolean;
  /**
   * What the card's polite live region says now: the step that changed last,
   * or how setup stopped. Never bytes or the clock.
   */
  news: string;
  /** What a failed setup says at once, as an alert. */
  alert?: string;
  /** A clock that no longer ticks, which replaces the running time: "Done in 24 s" at Ready. */
  clock?: string;
  /** The setup tab's Ready card: its buttons go on a row of their own. */
  ready?: true;
}

/** How long setup runs before its card says that it still works. */
const SLOW = 30_000;

/** One step on the setup card. Only the icon, the figure and the bar change with its state. */
export interface SetupRow {
  label: string;
  state: StepState;
  /** The state in words, for assistive technology, which does not see the icon. */
  said: string;
  /** How much of its download has come, where the build knows: `14 of 27 MB`. */
  figure?: string;
  /** Under a step in progress: how far it has gone, or a bar that moves when that is not known. */
  bar?: { share: number } | "moving";
}

/** The steps a setup does, in order. */
const SETUP_STEPS = ["installer", "python", "engine"] as const;

const STEP_SAID: Record<StepState, string> = {
  done: "done",
  now: "in progress",
  next: "next",
  failed: "failed",
};

/** One step's row: a figure and a bar only while it is in progress. */
function setupRow(label: string, step: StepProgress): SetupRow {
  const row: SetupRow = { label, state: step.state, said: STEP_SAID[step.state] };
  if (step.state !== "now") {
    return row;
  }
  const { received, total } = step;
  if (received === undefined || !total) {
    return { ...row, bar: "moving" };
  }
  const mb = (bytes: number): number => Math.round(bytes / 1_000_000);
  return {
    ...row,
    figure: `${mb(received)} of ${mb(total)} MB`,
    bar: { share: Math.min(1, received / total) },
  };
}

/** What a setup card says (ADR-0080). */
export function setupCard(shown: SetupShown): SetupCard {
  const { progress, files } = shown;
  const file =
    files.length === 0
      ? ""
      : `${files.join(" and ")} ${files.length === 1 ? "opens" : "open"} when setup is done.`;
  const steps = (currentStep(progress) === "waiting" ? (["waiting"] as const) : SETUP_STEPS).map(
    (step) => setupRow(STEP_LABELS[step], progress.steps[step]),
  );
  const ended = progress.ended;
  if (ended?.state === "failed") {
    const heading = "Setup did not finish";
    // Offline, uv's reason names hosts and tries: the log keeps those.
    const promise = ended.offline
      ? "Captain Grid could not download what it needs. Check your internet connection or proxy."
      : `Captain Grid could not finish setup: ${ended.reason}`;
    return {
      heading,
      promise,
      file,
      steps,
      buttons: ["retry", "log"],
      running: false,
      news: "",
      alert: `${heading}. ${promise}`,
    };
  }
  if (ended?.state === "stopped") {
    const heading = "Setup stopped";
    const promise = "Captain Grid needs setup to open files.";
    return {
      heading,
      promise,
      file,
      steps,
      buttons: ["retry"],
      running: false,
      news: `${heading}. ${promise}`,
    };
  }
  if (ended?.state === "ready" && files.length === 0) {
    // Only the setup tab says Ready: a file's tab goes on to read its file.
    // So only the setup tab shows open, compare and close, and handles them.
    const promise = "You can now open a file or compare two files.";
    return {
      heading: "Captain Grid is ready",
      promise,
      file,
      steps,
      buttons: ["open", "compare", "close"],
      running: false,
      news: promise,
      ready: true,
      clock: `Done in ${tookTime(ended.at - progress.started)}`,
    };
  }
  const fresh = progress.kind === "fresh";
  const running = ended === undefined;
  // The step that moved last: the last one that is no longer next.
  const moved = [...steps].reverse().find((row) => row.state !== "next");
  return {
    heading: fresh ? "Setting up Captain Grid" : "Updating Captain Grid's engine",
    promise: fresh
      ? `This happens only once. Captain Grid downloads about ${SETUP_DOWNLOAD_MB} MB. ` +
        "This takes from a few seconds to a few minutes."
      : "This happens once after an update.",
    file,
    steps,
    ...(running && files.length === 0
      ? { free: "You can open a file now. It opens when setup is done." }
      : {}),
    ...(running && shown.now - progress.started >= SLOW
      ? { slow: "Still working. A slow connection can make this take a few minutes." }
      : {}),
    buttons: running && shown.cancellable ? ["cancel"] : [],
    running,
    news: moved ? `${moved.label}: ${moved.said}` : "",
  };
}

/**
 * The time and the timers that something waits by: the page's (`PAGE_CLOCK`),
 * or a test's. The [[hover card]]s, the check for an [[orphaned tab]], and the
 * host's output pool (`output-pool.ts`, its timers only) take this one shape.
 */
export interface Clock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** The page's own clock. */
export const PAGE_CLOCK: Clock = {
  now: () => performance.now(),
  setTimeout: (run, ms) => window.setTimeout(run, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

/** How often a waiting tab asks its host whether it is there. */
const ASK_EVERY = 2_000;
/** How long an ask goes with no reply before the tab is an [[orphaned tab]]. */
const NO_REPLY = 3_000;
/** How often the check looks at the time: fine enough to keep both times above. */
const LOOK_EVERY = 500;

/** The check that finds out whether a waiting tab's host is still there (`orphaning`). */
export interface Orphaning {
  /** Look again at whether the tab waits: start to ask, or stop. */
  check(): void;
  /** Ask once, for a press that the host may answer with nothing the tab sees. */
  probe(): void;
  /** The host replied. */
  heard(): void;
  /** Whether the tab is orphaned. Once it is, it stays so, and nothing asks again. */
  readonly orphaned: boolean;
}

/**
 * The check that finds an [[orphaned tab]] (ADR-0081), for the comparison and
 * the [[viewer]] alike. While `waiting` says that the tab waits on the host,
 * it calls `ask` every 2 s. The host replies at once, with no engine work, and
 * the tab gives the reply to `heard`. When an ask goes 3 s with no reply, it
 * calls `orphaned` once and stops for good. While the tab waits on nothing, it
 * asks nothing and holds no timer.
 *
 * The tab calls `check` when a wait can have started or ended. It is cheap.
 */
export function orphaning(
  ask: () => void,
  waiting: () => boolean,
  orphaned: () => void,
  clock: Clock,
): Orphaning {
  let gone = false;
  let probing = false;
  let asked = Number.NEGATIVE_INFINITY;
  /** When the oldest ask with no reply was made. */
  let unanswered: number | undefined;
  /** The timer of the next look, while the check runs. */
  let timer: unknown;
  const wanted = (): boolean => !gone && (probing || waiting());
  const halt = (): void => {
    if (timer !== undefined) {
      clock.clearTimeout(timer);
    }
    timer = undefined;
    unanswered = undefined;
  };
  const lookLater = (): void => {
    timer = clock.setTimeout(() => {
      timer = undefined;
      look();
    }, LOOK_EVERY);
  };
  const askNow = (): void => {
    asked = clock.now();
    unanswered ??= asked;
    ask();
  };
  const look = (): void => {
    if (!wanted()) {
      return halt();
    }
    if (unanswered !== undefined && clock.now() - unanswered >= NO_REPLY) {
      gone = true;
      halt();
      return orphaned();
    }
    if (clock.now() - asked >= ASK_EVERY) {
      askNow();
    }
    if (wanted()) {
      lookLater();
    }
  };
  const check = (): void => {
    if (!wanted()) {
      return halt();
    }
    if (timer === undefined) {
      lookLater();
    }
    if (clock.now() - asked >= ASK_EVERY) {
      askNow();
    }
  };
  return {
    check,
    probe: () => {
      if (!gone) {
        probing = true;
        asked = Number.NEGATIVE_INFINITY;
        check();
      }
    },
    heard: () => {
      unanswered = undefined;
      probing = false;
      if (!wanted()) {
        halt();
      }
    },
    get orphaned() {
      return gone;
    },
  };
}

/**
 * The schemes of the apps that an [[orphaned tab]]'s Reopen link can open:
 * VS Code and its own builds (`vscode-insiders`), and the forks that take a
 * VS Code extension. The host writes the link under `vscode.env.uriScheme`,
 * which is one of these.
 *
 * shortcut: a fork that is not in this list gets no Reopen button, add its
 * scheme when a user of that fork asks for it.
 */
const APP_LINK = /^(?:vscode(?:-[a-z]+)?|vscodium(?:-insiders)?|cursor|windsurf):\/\//i;

/**
 * Whether `link` is a link to the app, which an [[orphaned tab]]'s Reopen can
 * draw. A link with any other scheme can run script in the page, or open a
 * web page or another app.
 */
export function isAppLink(link: string): boolean {
  return APP_LINK.test(link);
}

/**
 * What an [[orphaned tab]] shows in `into`, its banner, for the comparison and
 * the [[viewer]] alike (ADR-0081). The words are said once, as a status: the
 * status is on the page before its words come, so a screen reader hears them.
 *
 * Beside them, Reopen: a link, drawn as a button, to what `reopen` writes. A
 * tab with nothing to reopen on, which `reopen` is not given for, has none,
 * and so does a tab whose link is not a link to the app (`isAppLink`): a click
 * on that link could run script, or leave for another site or app.
 *
 * A link and not a button, because only a click on a link in the page leaves
 * it: VS Code's workbench, not the host that is gone, opens it, and gives a
 * `vscode://` link to the host that runs now. VS Code takes only a click the
 * user made, a press of the mouse or of Enter, and not one a script makes. The
 * link is written again as it is pressed, before VS Code reads it, so it
 * carries what the user staged until then.
 */
export function orphanedNotice(into: HTMLElement, reopen: (() => string) | undefined): void {
  const notice = div("orphanednotice");
  notice.setAttribute("role", "status");
  const words = document.createElement("span");
  notice.append(words);
  into.replaceChildren(notice);
  const target = reopen === undefined ? undefined : reopen();
  if (reopen !== undefined && target !== undefined && isAppLink(target)) {
    const link = document.createElement("a");
    link.className = "unopenedbutton primary";
    link.textContent = REOPEN;
    link.href = target;
    link.addEventListener("click", (event) => {
      const now = reopen();
      if (isAppLink(now)) {
        link.href = now;
      } else {
        // The link is not to the app now: no click goes to it, and no button stays.
        event.preventDefault();
        link.remove();
      }
    });
    into.append(link);
  }
  requestAnimationFrame(() => {
    words.textContent = ORPHANED;
  });
}

/** The ghost on screen, which says each new step as it is reached, and how to take it away. */
export interface Ghost {
  element: HTMLElement;
  /** Say the step it is on now; nothing, for a viewer with nothing to add to its heading. */
  step(step: string | undefined): void;
  /**
   * Show the [[setup]] the read waits on, in place of the card's words; or,
   * with nothing, the read card again, at the same place, once setup is done.
   */
  setup(progress: SetupProgress | undefined): void;
  /** Stop its clock and take it off the page. */
  remove(): void;
}

/**
 * The ghost grid for a read under way. It is said to assistive technology
 * once, as a status, and not per second; a step, as the comparison's is.
 *
 * Where the read is cancellable its card carries the Cancel a comparison's
 * does, which calls `cancel`: the tab is there from the start, so the wait
 * and the way to stop it are both said in it and in no notification.
 *
 * While the read waits on [[setup]], the card shows setup instead
 * (`setupCard`), and its buttons call `act`.
 */
export function ghost(
  loading: Loading,
  cancel: () => void,
  act: (button: SharedSetupButton) => void = () => {},
): Ghost {
  const words = readCard(loading);
  const root = shell(loading.since, words.heading);
  root.append(pane());

  const card = div("ghostcard");
  const read = div("ghostread");
  const what = div("ghosttitle");
  what.textContent = words.heading;
  const [step, say] = stepLine(words.step);
  const clock = div("ghostclock");
  read.append(what, step, clock);
  const stop = ticking(clock, (now) => readClock(loading, now, reported));
  if (loading.cancellable) {
    read.append(cancelButton(cancel));
  }
  card.append(read);
  const face = setupFace(
    root,
    read,
    [loading.title],
    loading.cancellable ?? false,
    sharedOnly(act),
  );
  face.show(loading.setup);

  root.append(card);
  return {
    element: root,
    step: say,
    setup: face.show,
    remove: () => {
      stop();
      face.show(undefined);
      root.remove();
    },
  };
}

/**
 * The ghost grid for a comparison under way: two panes, and a card with both
 * files, the step and the time so far, and a Cancel that calls `cancel`.
 *
 * The step is said to assistive technology as it changes, as a polite live
 * region: a step is news, and there are only three or four of them.
 *
 * While the pair waits on [[setup]], the card shows setup, with both names,
 * as a viewer's does (`setupCard`), and its buttons call `act`.
 */
export function pairGhost(
  pairing: Pairing,
  cancel: () => void,
  act: (button: SharedSetupButton) => void = () => {},
): Ghost {
  const words = pairCard(pairing);
  const root = shell(pairing.since, `${words.heading} ${words.files[0]} with ${words.files[1]}`);
  root.classList.add("ghostpair");
  const split = pairing.split ?? 0.5;
  const left = pane();
  const right = pane();
  left.style.flexGrow = String(split);
  right.style.flexGrow = String(1 - split);
  root.append(left, right);

  const card = div("ghostcard");
  const heading = div("ghosttitle");
  heading.textContent = words.heading;
  const files = div("ghostfiles");
  for (const [side, named] of [
    ["Left", words.files[0]],
    ["Right", words.files[1]],
  ] as const) {
    const line = div("ghostfile");
    const label = document.createElement("span");
    label.className = "ghostside";
    label.textContent = side;
    const name = document.createElement("span");
    name.className = "ghostname";
    name.textContent = named;
    name.title = named;
    line.append(label, name);
    files.append(line);
  }
  const [step, say] = stepLine(words.step);
  if (words.hover !== undefined) {
    step.title = words.hover;
  }
  const clock = div("ghostclock");
  const stop = ticking(clock, (now) => pairClock(pairing, now, reported));
  const read = div("ghostread");
  read.append(heading, files, step, clock, cancelButton(cancel));
  card.append(read);
  const names = [tabTitle(pairing.left.title), tabTitle(pairing.right.title)];
  const face = setupFace(root, read, names, true, sharedOnly(act));
  face.show(pairing.setup);

  root.append(card);
  return {
    element: root,
    step: say,
    setup: face.show,
    remove: () => {
      stop();
      face.show(undefined);
      root.remove();
    },
  };
}

/**
 * The [[setup tab]]'s page: the ghost grid, as the shape of what will
 * arrive, and the setup card over it, drawn by the function that draws a
 * file tab's (ADR-0080). It names no file, and at the end it says that
 * Captain Grid is ready. There is no card until the first progress comes.
 */
export function setupGhost(act: (button: SetupButton) => void): {
  element: HTMLElement;
  setup(progress: SetupProgress): void;
} {
  // Started long ago: the tab is about setup, so the ghost shows at once.
  const root = shell(0, "Captain Grid setup");
  root.append(pane());
  const card = div("ghostcard");
  // The setup tab reads no file, so its read card stays empty and hidden.
  const read = div("ghostread");
  card.append(read);
  card.hidden = true;
  const face = setupFace(root, read, [], true, act);
  root.append(card);
  return {
    element: root,
    setup: (progress) => {
      card.hidden = false;
      face.show(progress);
    },
  };
}

/** Each setup card button's label, and whether it is the card's primary one. */
const SETUP_BUTTONS: Record<SetupButton, { label: string; primary?: true }> = {
  cancel: { label: "Cancel" },
  retry: { label: "Retry", primary: true },
  log: { label: "Show Log" },
  open: { label: "Open a File…", primary: true },
  compare: { label: "Compare Two Files…" },
  close: { label: "Close" },
};

/**
 * A file tab's `act`, for the card's buttons: a file tab's card shows only
 * the shared ones (`setupCard`). The setup tab's own buttons go nowhere here.
 */
function sharedOnly(act: (button: SharedSetupButton) => void): (button: SetupButton) => void {
  return (button) => {
    if (isSharedSetupButton(button)) {
      act(button);
    }
  };
}

/**
 * The setup card on a ghost's card: the one function that draws it, for a
 * viewer and a comparison alike (ADR-0080). While it shows, the read card's
 * words (`read`) are hidden, and the card is the same box, so when setup is
 * done the read card comes back where the setup card was.
 *
 * Assistive technology hears one polite live region: the heading once, then
 * each step that changes, and how setup ended. A failure is said at once, as
 * an alert. The ghost's own status is put off while setup shows, so the clock
 * and the bytes are never said. Nothing here takes the focus.
 */
function setupFace(
  root: HTMLElement,
  read: HTMLElement,
  files: readonly string[],
  cancellable: boolean,
  act: (button: SetupButton) => void,
): { show(progress: SetupProgress | undefined): void } {
  const card = read.parentElement;
  let drawn: SetupDrawing | undefined;
  let progress: SetupProgress | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const draw = (): void => {
    if (drawn && progress) {
      const now = Date.now();
      const card = setupCard({ progress, files, now, cancellable });
      drawn.draw(card, card.clock ?? elapsed(now - progress.started));
    }
  };
  const show = (next: SetupProgress | undefined): void => {
    progress = next;
    if (!next) {
      clearInterval(timer);
      timer = undefined;
      if (drawn) {
        drawn.element.remove();
        drawn = undefined;
        read.hidden = false;
        card?.classList.remove("setupcard");
        root.setAttribute("role", "status");
      }
      return;
    }
    if (!drawn) {
      drawn = setupDrawing(act);
      read.hidden = true;
      card?.classList.add("setupcard");
      card?.append(drawn.element);
      root.removeAttribute("role");
    }
    draw();
    if (next.ended === undefined) {
      timer ??= setInterval(draw, 250);
    } else {
      clearInterval(timer);
      timer = undefined;
    }
  };
  return { show };
}

/** The setup card's nodes, made once and drawn again from each card's words. */
interface SetupDrawing {
  element: HTMLElement;
  draw(card: SetupCard, clock: string): void;
}

/** Make the setup card's nodes. Each draw changes only what changed, so a focused button keeps the focus. */
function setupDrawing(act: (button: SetupButton) => void): SetupDrawing {
  const element = div("setup");
  const heading = div("setupheading");
  const promise = div("setuppromise");
  const file = div("setupfile");
  const steps = document.createElement("ul");
  steps.className = "setupsteps";
  const free = div("setupfree");
  const slow = div("setupslow");
  const foot = div("setupfoot");
  const clock = div("setupclock");
  const buttons = div("setupbuttons");
  foot.append(clock, buttons);
  const news = div("setuphidden");
  news.setAttribute("aria-live", "polite");
  const alert = div("setuphidden");
  alert.setAttribute("role", "alert");
  element.append(heading, promise, file, steps, free, slow, foot, news, alert);

  let saidHeading = "";
  let shownButtons = "";
  let shownRows = "";
  let rows: SetupRowNodes[] = [];
  return {
    element,
    draw: (card, time) => {
      element.classList.toggle("running", card.running);
      element.classList.toggle("ready", card.ready === true);
      heading.textContent = card.heading;
      promise.textContent = card.promise;
      file.textContent = card.file;
      file.title = card.file;
      file.hidden = card.file === "";
      const labels = card.steps.map((row) => row.label).join("\n");
      if (labels !== shownRows) {
        shownRows = labels;
        rows = card.steps.map((row) => setupRowNodes(row.label));
        steps.replaceChildren(...rows.map((row) => row.element));
      }
      card.steps.forEach((row, index) => rows[index]?.draw(row));
      free.textContent = card.free ?? "";
      free.hidden = card.free === undefined;
      slow.textContent = card.slow ?? "";
      slow.hidden = card.slow === undefined;
      clock.textContent = time;
      const wanted = card.buttons.join(" ");
      if (wanted !== shownButtons) {
        shownButtons = wanted;
        buttons.replaceChildren(...card.buttons.map((button) => setupButton(button, act)));
      }
      // The heading once, as setup begins or changes its heading, then each step's news.
      const said = card.heading === saidHeading ? card.news : `${card.heading}. ${card.news}`;
      saidHeading = card.heading;
      if (card.alert === undefined && said.trim() !== "" && news.textContent !== said) {
        news.textContent = said;
      }
      alert.textContent = card.alert ?? "";
    },
  };
}

/** One step's row on the setup card. */
interface SetupRowNodes {
  element: HTMLElement;
  draw(row: SetupRow): void;
}

function setupRowNodes(label: string): SetupRowNodes {
  const element = document.createElement("li");
  element.className = "setupstep";
  const icon = document.createElement("span");
  icon.className = "setupicon";
  icon.setAttribute("aria-hidden", "true");
  const named = document.createElement("span");
  named.className = "setuplabel";
  named.textContent = label;
  const said = document.createElement("span");
  said.className = "setuphidden";
  named.append(said);
  const figure = document.createElement("span");
  figure.className = "setupfigure";
  const bar = div("setupbar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", label);
  const fill = div("setupfill");
  bar.append(fill);
  element.append(icon, named, figure, bar);
  let state: StepState | undefined;
  return {
    element,
    draw: (row) => {
      if (row.state !== state) {
        state = row.state;
        element.dataset.state = row.state;
        icon.replaceChildren(
          ...(row.state === "done"
            ? [glyphIcon(CHECK_GLYPH)]
            : row.state === "failed"
              ? [glyphIcon(ERROR_GLYPH)]
              : []),
        );
      }
      said.textContent = `, ${row.said}`;
      figure.textContent = row.figure ?? "";
      bar.hidden = row.bar === undefined;
      bar.classList.toggle("moving", row.bar === "moving");
      if (row.bar === "moving" || row.bar === undefined) {
        fill.style.removeProperty("width");
        bar.removeAttribute("aria-valuenow");
        bar.setAttribute("aria-valuetext", row.said);
      } else {
        const percent = Math.round(row.bar.share * 100);
        fill.style.width = `${percent}%`;
        bar.setAttribute("aria-valuemin", "0");
        bar.setAttribute("aria-valuemax", "100");
        bar.setAttribute("aria-valuenow", String(percent));
        bar.setAttribute("aria-valuetext", row.figure ?? `${percent}%`);
      }
    },
  };
}

/** A setup card's button, as the unopened card draws its buttons (`SETUP_BUTTONS`). */
function setupButton(button: SetupButton, act: (button: SetupButton) => void): HTMLButtonElement {
  const made = document.createElement("button");
  made.type = "button";
  const { label, primary } = SETUP_BUTTONS[button];
  made.className = primary ? "unopenedbutton primary" : "unopenedbutton";
  made.textContent = label;
  made.addEventListener("click", () => {
    if (button === "cancel") {
      made.disabled = true;
    }
    act(button);
  });
  return made;
}

/**
 * The card's step, said to assistive technology as it changes, and how to say
 * the next one; hidden while there is none.
 */
function stepLine(first: string | undefined): [HTMLElement, (step: string | undefined) => void] {
  const line = div("ghoststep");
  line.setAttribute("aria-live", "polite");
  const say = (said: string | undefined): void => {
    line.textContent = said ?? "";
    line.hidden = said === undefined;
  };
  say(first);
  return [line, say];
}

/** The card's Cancel, which can be pressed once. */
function cancelButton(cancel: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ghostcancel";
  button.textContent = "Cancel";
  button.addEventListener("click", () => {
    button.disabled = true;
    cancel();
  });
  return button;
}

/** The ghost's frame: a status that fades in after the quiet delay, counted from `since`. */
function shell(since: number, label: string): HTMLElement {
  const root = div("ghost");
  root.setAttribute("role", "status");
  root.setAttribute("aria-label", label);
  const waited = Date.now() - since;
  if (waited < QUIET) {
    root.style.setProperty("--quiet", `${QUIET - waited}ms`);
  } else {
    // Rebuilt mid-read: it was already on screen, so it is there again at once.
    root.style.animation = "none";
  }
  return root;
}

/**
 * One pane of ghost: an empty header strip, the row-number gutter with each
 * number's place, and rows of faint bars. The strip is left plain, as a viewer's own empty header is while
 * it reads: nothing in it would say more than the card does.
 */
function pane(): HTMLElement {
  const box = div("ghostpane");
  const head = div("ghosthead");
  const body = div("ghostbody");
  for (let row = 0; row < ROWS; row++) {
    const line = div("ghostrow");
    // A number grows a digit as the rows go down: 2 to 9 under the header's 1, then 10 on.
    line.append(numberPlace(row < 8 ? 1 : 2));
    for (let cell = 0; cell < CELLS; cell++) {
      line.append(bar(LENGTHS[(row * 7 + cell * 3) % LENGTHS.length] ?? 0.5));
    }
    body.append(line);
  }
  box.append(head, body);
  return box;
}

/** Keep `clock` saying what `said` says at each moment; answers with the way to stop. */
function ticking(clock: HTMLElement, said: (now: number) => string): () => void {
  const tick = (): void => {
    clock.textContent = said(Date.now());
  };
  tick();
  const timer = setInterval(tick, 250);
  return () => clearInterval(timer);
}

function div(className: string): HTMLElement {
  const made = document.createElement("div");
  made.className = className;
  return made;
}

/** A cell's worth of ghost: a bar `share` of the cell long. */
function bar(share: number): HTMLElement {
  const cell = div("ghostcell");
  const inner = div("ghostbar");
  inner.style.width = `${Math.round(share * 100)}%`;
  cell.append(inner);
  return cell;
}

/** A row number's place in the gutter: a short bar at its right, as wide as `digits` (ADR-0112). */
function numberPlace(digits: number): HTMLElement {
  const number = div("ghostnumber");
  const inner = div("ghostbar");
  inner.style.width = `${digits}ch`;
  number.append(inner);
  return number;
}
