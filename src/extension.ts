/**
 * The extension host: it owns process lifecycle and it routes messages.
 *
 * ADR-0011's middle tier. Everything it knows about talking to an engine lives
 * in `src/engine/`, which does not import `vscode` — so this file is the
 * wiring, plus the one thing that genuinely belongs to a front end: turning a
 * failure with a name into something the user can act on. An environment that
 * is not there, could not be built or is damaged is an offer to build it again,
 * and a crash is an offer to try again. ADR-0018 fixed the codes so that this
 * file could branch on them, and this is where the branching happens.
 *
 * A comparison lives as long as the tab showing it. `ComparisonTab` is what
 * holds one open and what closes it, so the process dies with the tab exactly
 * as ADR-0011 asks; this file only decides what to do when one dies of its own
 * accord, which is the same offer every other failure gets — retry the pair on
 * a new process, into the tab the user already has open.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import * as vscode from "vscode";
import { phaseLabel } from "./engine/client.ts";
import { Comparisons, engineHost, pairLabel, snapshotPath } from "./engine/comparison.ts";
import { COMPARE_OUTPUT } from "./view/messages.ts";
import type { Comparison, ComparisonPaths, Opened } from "./engine/comparison.ts";
import { describeDamage, onlyWhenTrusted, untrustedFolder } from "./engine/environment.ts";
import { CANCELLED, ENVIRONMENT, EngineError, INTERNAL, sentence } from "./engine/errors.ts";
import {
  DISK,
  buildEnvironment,
  buildSteps,
  INSPECT_DISK,
  describeBuilt,
  inspectEnvironment,
  managedLayout,
  spellStep,
} from "./engine/managed.ts";
import type { BuildPlan } from "./engine/managed.ts";
import { PINNED_PACKAGES, PINNED_PYTHON } from "./engine/pins.ts";
import { PROBE_TIMEOUT_MS, commandRunner, probeInterpreter } from "./engine/probe.ts";
import { windowCache } from "./engine/cache.ts";
import type { WindowCache } from "./engine/cache.ts";
import { engineSpawner } from "./engine/process.ts";
import { Provisioner, holdLock, located, provision } from "./engine/provision.ts";
import type { Provided } from "./engine/provision.ts";
import { Setup, SetupButtons } from "./engine/setup.ts";
import { setupStatus } from "./engine/setup-status.ts";
import { Stop, type Cancellation } from "./engine/supervise.ts";
import { TabWaits, updateTrustWait } from "./engine/tab-waits.ts";
import type { SetupProgress, SetupShowing } from "./engine/setup.ts";
import { streamingRunner } from "./engine/streaming.ts";
import { UV_VERSION, describeUv, obtainUv, uvPath } from "./engine/uv.ts";
import { Viewers } from "./engine/viewer.ts";
import type { Viewed, Viewer, ViewerWatchers } from "./engine/viewer.ts";
import { DiffSides, deletedFile, diffSide, linkedPair, takenDiff, versionName } from "./changes.ts";
import type { DiffSide, EditorTab, TakenSide } from "./changes.ts";
import { GIT_ARRIVES_MS, readGitSide, type GitArrival } from "./git-side.ts";
import {
  readLink,
  type AgentOptions,
  type Asked,
  type ComparisonAsked,
  type Link,
  type ViewerAsked,
} from "./links.ts";
import { linkTo } from "./link-to.ts";
import { commandFailure, compared, notInGit, sweepReplies, viewed, writeReply } from "./reply.ts";
import { TOOLS, checkWithin, confirmation, readToolInput, toolName, withinWait } from "./tools.ts";
import { hostExecutable, installShim, shimName } from "./shim.ts";
import {
  installCommand,
  installed,
  installQuestion,
  installTarget,
  notInstalled,
} from "./install.ts";
import {
  NO_FOLDER,
  addAgentsLine,
  addAgentsLineButton,
  agentsFileNotSaved,
  agentsFiles,
  agentsLineNotice,
  notAdded,
  unsavedFile,
  type AgentsLine,
} from "./agents-line.ts";
import type { FailureReply, FirstRead, Reply } from "./reply.ts";
import { fingerprintOf, issue, reporterOf } from "./report.ts";
import { explain, type Explained, type RemedyAction } from "./explain.ts";
import type { Fingerprint } from "./report.ts";
import { TEXT_TABLE_VIEWER_TYPE, VIEWER_TYPE, pairSelection } from "./selection.ts";
import { comparing, moves, reading, readingOldNames, underSettings } from "./settings.ts";
import { SaveMemory } from "./save-memory.ts";
import { vscodeSaveHost } from "./view/save-host.ts";
import { askedOpening, PairMemory, sheetsRead } from "./memory.ts";
import { ChosenSheets } from "./sheets.ts";
import { RecentPaths, offered } from "./recent.ts";
import { pausedSession } from "./debug-session.ts";
import { clickedVariable } from "./clicked-variable.ts";
import { installedJupyter, registerNotebooks } from "./notebooks.ts";
import { registerNotebookOutputs } from "./notebook-outputs.ts";
import { snapshotPair, takeSnapshot } from "./snapshot.ts";
import type { Snapshot, SnapshotSession, SnapshotOrigin, Variable } from "./snapshot.ts";
import { FileStaleness, SIDES, Staleness, Writes } from "./stale.ts";
import {
  browsing,
  browsingNew,
  browsingViewer,
  choose,
  paired,
  pointViewer,
  swap,
  swappable,
  switchSheet,
} from "./swap.ts";
import type { OnDisk } from "./swap.ts";
import { viewSelection } from "./viewing.ts";
import type { Side } from "./stale.ts";
import type { Direction, GridMenuItem, Source, StageAction, Ways } from "./view/messages.ts";
import { ComparisonTab, VIEW_TYPE } from "./view/panel.ts";
import { stampOf } from "./stamp.ts";
import { VIEWER_PANEL_TYPE, ViewerTab } from "./view/viewer-panel.ts";
import type { Pointing } from "./view/viewer-relay.ts";
import { SetupTab } from "./view/setup-panel.ts";
import { kept } from "./restore.ts";
import { EngineMemoryItem, type Titled } from "./engine-memory.ts";
import type { EngineMemory } from "./engine/questions.ts";
import { shownPath, tabTitle, waitedInTab } from "./view/viewer.ts";

/** The action a file that could not be read offers (`report.ts`). */
const REPORT = "Report this file";

/** What confirms the report, once the user has seen it. */
const OPEN_ISSUE = "Open GitHub Issue";

/** Where the engine's stderr goes, so a bug report has something in it. */
const CHANNEL = "Captain Grid Engine";

/** Where the [[pane divider]] was left, under the key it is stored against. */
const SPLIT = "captainGrid.split";

/** Where the help panel's width was left (ADR-0102), under the key it is stored against. */
const HELP_WIDTH = "captainGrid.helpWidth";

export function activate(context: vscode.ExtensionContext) {
  // A log channel, so each line carries the time it was written: how long a
  // build's download or a uv that would not run took is only there to be read.
  const log = vscode.window.createOutputChannel(CHANNEL, { log: true });
  /** A link to this extension, as this host spells one: a fork has a scheme of its own. */
  const linkBase = `${vscode.env.uriScheme}://${context.extension.id.toLowerCase()}`;
  /**
   * Where the [[managed environment]] lives: global storage, so one per
   * machine rather than per folder, because it is Captain Grid's and nothing to do
   * with the workspace that happens to be open.
   */
  const managed = managedLayout(context.globalStorageUri.fsPath);
  /**
   * The folder the engine, the probe and every `uv` step start in: Captain Grid's
   * own, so a process that looks in its current folder finds no file of a
   * workspace (ADR-0104).
   */
  const workingFolder = join(context.globalStorageUri.fsPath, "work");
  try {
    mkdirSync(workingFolder, { recursive: true });
  } catch (failure) {
    log.appendLine(`Captain Grid could not make its working folder: ${failure}`);
  }
  const runProbe = commandRunner(PROBE_TIMEOUT_MS, workingFolder);
  const spawnEngine = engineSpawner(workingFolder);
  const runStreaming = streamingRunner(workingFolder);
  /** What this Captain Grid runs on, and so what the environment on disk must have been built from. */
  const pins = { python: PINNED_PYTHON, packages: PINNED_PACKAGES };
  /** The environment on disk against those pins: `current`, `absent`, or `stale` and why. */
  const inspect = () => inspectEnvironment(managed, pins, INSPECT_DISK);
  /**
   * The managed environment, found on disk or built by [[setup]]: setup starts
   * as Captain Grid starts on a fresh install, and after an update that moved
   * the pins (ADR-0080, which amends ADR-0034). One build serves every
   * comparison and viewer that asks while it runs.
   */
  const provisioner = new Provisioner(
    managed.interpreter,
    async () => (await inspect()).state === "current",
    provide,
  );
  /** The one current setup progress, which every place that shows setup draws from. */
  const setup = new Setup();
  /** What the buttons on every setup card do: Cancel, Retry and Show Log (ADR-0080). */
  const setupButtons = new SetupButtons({
    showLog: () => log.show(true),
    start: () => startSetup(),
  });
  /** The tabs that say the folder is not trusted, which load when the user trusts it (ADR-0104). */
  const trustWaits = new TabWaits();
  /** The [[setup tab]], while it is open: there is never more than one. */
  let setupTab: SetupTab | undefined;
  /**
   * Where every engine this window starts keeps its [[normalised parquet]]s, so
   * a viewer and a comparison of one file convert it once (ADR-0044). A temp
   * directory that cannot be written leaves each engine to make its own, which
   * it reports the usual way if it cannot either.
   */
  let cache: WindowCache | undefined;
  try {
    cache = windowCache();
  } catch (failure) {
    log.appendLine(`Captain Grid could not make a directory for this window's files: ${failure}`);
  }
  const host = engineHost(
    {
      // The engine runs in the managed environment and nowhere else (ADR-0034).
      // Setup does not come through here, so it runs in any folder (ADR-0104).
      activeInterpreter: onlyWhenTrusted(
        () => vscode.workspace.isTrusted,
        async () => located(await provisioner.interpreter()),
      ),
      // One that is there and broken is built again rather than reported: there
      // is nothing for the user to do about it that the build does not.
      repair: async (broken) => {
        log.appendLine(`${describeDamage(broken)} Captain Grid is building it again.`);
        return located(await provisioner.build());
      },
      probe: (interpreter) => probeInterpreter(interpreter, runProbe),
    },
    // The reading settings as each engine starts, since that is when it reads
    // its files: a tab already open keeps the reading it has.
    (interpreter, engineRoot, directory) =>
      spawnEngine(
        interpreter,
        engineRoot,
        directory,
        reading((name) => vscode.workspace.getConfiguration("captainGrid").get(name)),
      ),
    // The engine ships inside the extension, so it travels as a directory on
    // `PYTHONPATH` rather than as something installed into the environment.
    context.asAbsolutePath("engine"),
    cache?.directory,
    (text) => log.appendLine(text),
  );
  const comparisons = new Comparisons(host);
  /** Every [[viewer]]'s engine: beside the comparisons', and supervised the same way. */
  const viewers = new Viewers(host);

  let selected: vscode.Uri | undefined;
  /**
   * The variable selected for compare, in the debugger's Variables pane or a
   * notebook's, as the snapshot taken of it then: a copy of that moment, so
   * stepping on, or running a cell, and comparing the same variable compares
   * it with itself as it was. One, whichever kind of session it was taken in,
   * so a notebook's `df` compares with one at a breakpoint. Held only as long
   * as the session it was taken in: a run that has ended, or a kernel since
   * restarted, is not the one the user is looking at, and a stash kept over it
   * offers *Compare with Selected* on the first variable of the next.
   */
  let selectedSnapshot: (Held & SnapshotOf & { ended: { dispose(): void } }) | undefined;
  function dropSelectedSnapshot() {
    selectedSnapshot?.ended.dispose();
    selectedSnapshot?.folder.remove();
    selectedSnapshot = undefined;
    void vscode.commands.executeCommand("setContext", "captainGrid.hasSelectedVariable", false);
  }
  /**
   * Each comparison of snapshots, by its left path: the folder it reads from,
   * gone with the tab that opens on the pair, whichever try opens it — a Retry
   * is the same pair — and all of them with the window; and what each side was
   * taken of, which its refresh takes again.
   */
  const comparedSnapshots = new Map<string, ComparedSnapshots>();
  /**
   * Each comparison of a file's changes that reads a copy of what git holds,
   * by the path of a copy: the folder the copies are in, gone with the tab
   * that opens on the pair, whichever try opens it, and all of them with the
   * window. By a copy's path rather than the left one, which may be the file
   * itself and so another comparison's too.
   */
  const copiedChanges = new Map<string, SnapshotFolder>();
  /**
   * The folder of snapshots of each comparison that a cell asked for
   * (`captain_grid.compare`) with a frame on one side or both. The key is the
   * path of a [[snapshot]] side. A folder goes when its tab closes, and all of
   * them go with the window.
   */
  const comparedFrames = new Map<string, SnapshotFolder>();

  /**
   * The split the user last dragged the divider to, across comparisons.
   *
   * A webview goes with its tab, so the view cannot be the thing that
   * remembers this. `globalState` rather than `workspaceState` because the
   * split is a fact about the window the user reads in, which does not change
   * when they open another folder.
   */
  const split = {
    read: () => context.globalState.get(SPLIT),
    write: (fraction: number) => void context.globalState.update(SPLIT, fraction),
  };

  /**
   * The width the user last dragged the help panel to (ADR-0102), across
   * viewers and comparisons. Beside the split and for the same reason.
   */
  const helpWidth = {
    read: () => context.globalState.get(HELP_WIDTH),
    write: (width: number) => void context.globalState.update(HELP_WIDTH, width),
  };

  /**
   * The [[column width]]s the user set and the [[comparison profile]] they last
   * applied, per pair of files and of sheets (`memory.ts`).
   *
   * Beside the split and for the same reason, but `workspaceState` rather than
   * `globalState`: a width or a role is a fact about a column of these two
   * files rather than about the window, and the files are the workspace's.
   */
  const pairs = new PairMemory(context.workspaceState);

  /** The rules and epsilon the user's settings hold, read afresh each time (`settings.ts`). */
  const settings = () => {
    const held = vscode.workspace.getConfiguration("captainGrid");
    return comparing(
      readingOldNames(
        (name) => held.get(name),
        (name) => held.inspect(name),
      ),
    );
  };

  /** Every tab's [[save as]] host, which keeps the last choice of each tab kind for the workspace. */
  const saves = vscodeSaveHost(new SaveMemory(context.workspaceState));

  /** What a comparison tab remembers outside itself (`Memory`). */
  const memory = { split, helpWidth, pairs, settings, saves };

  // A value set under a setting's old name moves to its new one (`moves`).
  // Until the move ends, `settings` reads the old name, so no tab compares
  // without the user's value.
  void (async () => {
    const held = vscode.workspace.getConfiguration("captainGrid");
    for (const { from, to, scope, value } of moves((name) => held.inspect(name))) {
      const target =
        scope === "global"
          ? vscode.ConfigurationTarget.Global
          : vscode.ConfigurationTarget.Workspace;
      try {
        if (value !== undefined) {
          await held.update(to, value, target);
        }
        await held.update(from, undefined, target);
      } catch (error) {
        log.warn(`Could not move captainGrid.${from} to captainGrid.${to}: ${error}`);
      }
    }
  })();

  /** Every tab that is open, so the window closing takes them with it. */
  const tabs = new Set<ComparisonTab>();
  const viewerTabs = new Set<ViewerTab>();
  /** The comparison or viewer tab in front, which a command run on a tab acts on. */
  const tabInFront = () => [...tabs, ...viewerTabs].find((tab) => tab.active);

  /**
   * The [[engine memory]] of the tab in front, in VS Code's status bar
   * (ADR-0098). On the right side, with the items of the editor in front.
   * No colour, and no command: VS Code does not open an extension item's
   * hover card on a click, and a command would make a click close the card.
   */
  const engineMemoryStatus = vscode.window.createStatusBarItem(
    "captainGrid.engineMemory",
    vscode.StatusBarAlignment.Right,
    // VS Code's editor items are 100.1 (language) to 100.8 (column selection).
    // A larger number on the right is further left, so 101 is just left of them.
    // These numbers are not API: if VS Code changes them, check with `make ui-look`.
    101,
  );
  engineMemoryStatus.name = "Captain Grid Engine Memory";
  /** The setting that shows the engine memory, in the status bar and on the wait line. */
  const showEngineMemory = () =>
    vscode.workspace.getConfiguration("captainGrid").get<boolean>("showEngineMemory", true);
  // A [[check]] has no tab: it is held by its kind and title (`check`).
  const engineMemoryItem = new EngineMemoryItem<ComparisonTab | ViewerTab | Titled>(
    (shown) => {
      if (!shown) {
        return engineMemoryStatus.hide();
      }
      engineMemoryStatus.text = shown.text;
      // Theme icons on, for each tab's kind. HTML off: a title is a file name, which can have any text in it.
      engineMemoryStatus.tooltip = new vscode.MarkdownString(shown.tooltip, true);
      engineMemoryStatus.accessibilityInformation = { label: shown.label };
      engineMemoryStatus.show();
    },
    // Asked at each draw, so a comparison whose files change shows its new title.
    (tab) =>
      tab instanceof ComparisonTab
        ? { kind: "comparison", title: tab.title }
        : tab instanceof ViewerTab
          ? { kind: tab.snapshot ? "snapshot" : "viewer", title: tab.title }
          : tab,
    showEngineMemory(),
  );

  /**
   * Tell the engine memory item which tab is in front. VS Code tells the
   * panels of a change one at a time, so this looks at all of them each time.
   */
  function engineMemoryInFront(): void {
    engineMemoryItem.inFront(tabInFront());
  }

  /**
   * A tab's engine has started, and its read still waits: from now its
   * engine memory is in the status bar, and on the wait's clock line once
   * the wait has lasted 2 s. A retry's engine is told here too.
   */
  function engineStarted(tab: ComparisonTab | ViewerTab, engine: EngineMemory): void {
    if (tab.closed) {
      return;
    }
    engine.onMemory((report) => {
      // A tab closed while it opens has no page to tell, and a report sent
      // before the setting went off is not said.
      if (!tab.closed && engineMemoryItem.on) {
        tab.engineMemory(report.bytes);
      }
    });
    engineMemoryItem.held(tab, engine);
  }
  /** The one thing a viewer remembers: the sheet the user chose, per workbook (`sheets.ts`). */
  const chosenSheets = new ChosenSheets(context.globalState);

  /**
   * The files read in a viewer or on a comparison side, which a path field
   * offers under it (`recent.ts`, ADR-0083). Per workspace, as a pane shows a
   * path from the workspace folder.
   */
  const recentPaths = new RecentPaths(context.workspaceState);

  /**
   * The [[recent path]]s a field offers, its own file `shows` left out, and a
   * file gone from the disk hidden but kept. The disk is checked at each ask.
   */
  const recall = (shows: string | undefined) =>
    offered(
      recentPaths.list(),
      shows,
      (path) => onDisk(path) === "file",
      (path) => shownPath(path, vscode.workspace.asRelativePath(path), homedir()),
    );

  /** Each of `sides` of `paths` that is a file of its own, read: a [[recent path]] now. */
  const recordSides = (paths: ComparisonPaths, sides: readonly Side[] = SIDES) => {
    for (const side of sides) {
      const path = paths[side];
      if (path !== null && swappable(paths, side)) {
        recentPaths.record(path);
      }
    }
  };

  /**
   * A viewer's file at `path`, read and on screen: its sheet settled
   * (`sheets.ts`), and a [[recent path]] now. A snapshot's is not.
   */
  const settleViewed = (tab: ViewerTab, path: string, viewer: Viewer) => {
    chosenSheets.settle(path, viewer.source, viewer.opened.file);
    if (tab.file !== undefined) {
      recentPaths.record(tab.file);
    }
  };

  /** What a viewer's path field asks besides a typed path: its browse button and recent paths. */
  const viewerAsks = (tab: ViewerTab): Omit<Pointing, "point"> => ({
    browse: () => void browseViewer(tab),
    recall: () => tab.recalled(recall(tab.file)),
    forget: (path) => recentPaths.remove(path),
  });

  /**
   * Open the pair in a tab, and offer the fix when it cannot be opened.
   *
   * The tab first, before either file is read, so the wait has somewhere to
   * stand and a Cancel the user can reach (ADR-0054).
   */
  async function compare(
    paths: ComparisonPaths,
    asked: AgentOptions = {},
    first?: (tab: ComparisonTab) => Promise<void>,
  ): Promise<FirstRead<Opened>> {
    const tab = newComparisonTab(paths, asked);
    if (first) {
      // The tab stands its ghost while `first` writes the files. If it fails,
      // the tab goes, and the caller says why.
      try {
        await first(tab);
      } catch (failure) {
        tab.dispose();
        throw failure;
      }
      if (tab.closed) {
        return { closed: true };
      }
    }
    return compareInto(tab, paths);
  }

  /** A comparison's tab on `paths`, held, with what an agent `asked` it to open with. */
  function newComparisonTab(paths: ComparisonPaths, asked: AgentOptions): ComparisonTab {
    const tab = ComparisonTab.open(assets(), paths, memory);
    held(tab);
    agentAsked.set(tab, asked);
    return tab;
  }

  /**
   * The key and the sheet an agent's link asked a comparison tab to open with
   * (ADR-0066). Held by tab, so that a Retry opens with them again.
   */
  const agentAsked = new WeakMap<ComparisonTab, AgentOptions>();

  /** Where the tabs' scripts and styles are built to. */
  const assets = () => vscode.Uri.file(context.asAbsolutePath("dist"));

  /**
   * A tab held for as long as it is open, lighting the arrows and *Swap Sides*
   * while it is in front.
   */
  function held(tab: ComparisonTab): void {
    tabs.add(tab);
    closeSetupTabAfterReady();
    tab.reopensUnder(linkBase);
    tab.onClose(() => {
      tabs.delete(tab);
      engineMemoryItem.ended(tab);
      engineMemoryInFront();
    });
    tab.onFront(engineMemoryInFront);
    engineMemoryInFront();
    tab.onRecent((side) => tab.recalled(side, recall(tab.shows(side))));
    tab.onForget((path) => recentPaths.remove(path));
    tab.onStanding((ways, canExchange) => {
      if (tab.active) {
        showWays(ways);
        showExchange(canExchange);
      }
    });
    // A new tab in front may not be told it came to the front, and it cannot
    // exchange until it has opened.
    if (tab.active) {
      showExchange(false);
    }
  }

  /**
   * Open a [[new comparison]]: a tab with neither file chosen, whatever the
   * active editor, each side typed or browsed for in it. Nothing is read and
   * nothing remembered until both sides are chosen (`swap.ts`); then it opens
   * as any comparison does, in the same tab.
   */
  function newComparison(): void {
    choosing(ComparisonTab.choose(assets(), memory));
  }

  /** A new comparison's tab, held, its sides typed or browsed for in it. */
  function choosing(tab: ComparisonTab): void {
    held(tab);
    tab.onChoosing({
      point: (side, text) => {
        const chosen = tab.chosen;
        if (chosen === undefined) {
          return;
        }
        const decided = choose({
          chosen,
          side,
          text,
          onDisk,
          workspace: firstFolder(),
          home: homedir(),
        });
        if (decided.kind !== "chosen") {
          return tab.pointed(side, decided.kind === "refused" ? decided.reason : undefined);
        }
        tab.chose(decided.chosen);
        tab.pointed(side);
        const paths = paired(decided.chosen);
        if (paths) {
          tab.paired(paths);
          void compareInto(tab, paths);
        }
      },
      browse: (side) => void browse(tab, side),
    });
  }

  /** The first workspace folder, which a new comparison's relative path is found from. */
  const firstFolder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

  /**
   * Open the pair into `tab`: the first try, or a Retry pressed under a
   * failure to open, which is the same tab standing its ghost again.
   */
  async function compareInto(
    tab: ComparisonTab,
    paths: ComparisonPaths,
  ): Promise<FirstRead<Opened>> {
    // Before the engine starts: the tab can close during the wait, and its copy goes with it.
    const copied = SIDES.map((side) => paths[side]).find(
      (path): path is string => path !== null && copiedChanges.has(path),
    );
    if (copied) {
      tab.onClose(() => {
        copiedChanges.get(copied)?.remove();
        copiedChanges.delete(copied);
      });
    }
    let comparison: Comparison;
    try {
      comparison = await start(paths, tab);
    } catch (failure) {
      engineMemoryItem.ended(tab);
      await report(failure, paths, tab);
      return { failed: named(failure) };
    }
    // Closed as the engine answered: nothing is showing it (ADR-0028).
    if (tab.closed) {
      await comparison.close();
      return { closed: true };
    }
    tab.opened(comparison);
    recordSides(comparison.paths);
    watchForCrash(comparison, tab);
    const snapshots = paths.left === null ? undefined : comparedSnapshots.get(paths.left);
    const frames = snapshotPath(paths);
    if (snapshots) {
      watchSnapshots(tab, snapshots);
    } else if (frames !== undefined && comparedFrames.has(frames)) {
      heldFrames(tab, paths);
    } else {
      watchForChanges(paths, tab);
    }
    return { read: comparison.opened };
  }

  /**
   * A comparison that a cell asked for, with a frame on one side or both. If
   * both sides are frames, no file of it changes, so nothing is watched. Only
   * the cell, run again, takes the frames again, so Refresh is off from the
   * start and says so. If one side is a file, the file is watched and
   * announced as in any comparison. Refresh reads it again, and its note says
   * that the frame side needs the cell run again (ADR-0085).
   */
  function heldFrames(tab: ComparisonTab, paths: ComparisonPaths): void {
    if (SIDES.every((side) => paths.snapshots?.[side])) {
      tab.ended("cell");
    } else {
      watchForChanges(paths, tab);
    }
  }

  /**
   * A comparison of two [[snapshot]]s: no file of it ever changes, so
   * nothing is watched, and its refresh takes both again, each in the
   * session it was taken in (ADR-0024). Once either session ends one side has
   * nothing left to be taken from, so the control is turned off and says why;
   * the tab keeps what it last showed.
   */
  function watchSnapshots(tab: ComparisonTab, snapshots: ComparedSnapshots): void {
    const ended = SIDES.map((side) =>
      snapshots[side].origin.onEnded(() => {
        ended.forEach((one) => one.dispose());
        tab.ended();
      }),
    );
    tab.onClose(() => {
      ended.forEach((one) => one.dispose());
      // By what it holds rather than by path: a refresh answered as the tab
      // closed has moved the comparison on to a pair the map is not keyed by.
      for (const [left, held] of comparedSnapshots) {
        if (held === snapshots) {
          comparedSnapshots.delete(left);
        }
      }
      snapshots.folder.remove();
    });
    // Each snapshot takes its session to its new side, so a refresh keeps
    // the order on screen (ADR-0067). The map is keyed by the left path.
    tab.onExchanged(() => {
      const before = snapshots.left;
      snapshots.left = snapshots.right;
      snapshots.right = before;
      const paths = tab.comparison?.paths;
      for (const [left, held] of comparedSnapshots) {
        if (held === snapshots) {
          comparedSnapshots.delete(left);
        }
      }
      if (paths?.left) {
        comparedSnapshots.set(paths.left, snapshots);
      }
    });
    // One read at a time, as a pair of files has.
    let reading: Promise<void> | undefined;
    tab.onRead(() => {
      if (reading) {
        return;
      }
      reading = resnapshotPair(tab, snapshots).finally(() => {
        reading = undefined;
      });
    });
  }

  /**
   * A comparison of snapshots' refresh: both taken again, left then right,
   * each in its own session as it is now — whatever frame is paused, or the
   * kernel — and read as the pair by the engine the tab already has.
   *
   * Into new files rather than over the old ones, which the engine is still
   * scanning. Refused, in the tab, when either session refuses (nothing is
   * paused, the kernel is running a cell); the alignment on screen stays, as
   * it does for a pair of files that could not be read again.
   */
  async function resnapshotPair(tab: ComparisonTab, snapshots: ComparedSnapshots): Promise<void> {
    const comparison = tab.comparison;
    if (!comparison) {
      return;
    }
    const previous = comparison.paths;
    const next = {
      left: snapshots.folder.next(),
      right: snapshots.folder.next(),
    };
    const retake = async (side: Side) =>
      takeSnapshot(
        await snapshots[side].origin.session(snapshots.folder.path),
        snapshots[side].variable,
        next[side],
      );
    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Captain Grid: ${pairLabel(previous)}`,
        },
        async (progress) => {
          const left = await retake("left");
          const right = await retake("right");
          await comparison.read(
            (report) => progress.report({ message: phaseLabel(report.phase) }),
            snapshotPair(left, right),
          );
        },
      );
    } catch (failure) {
      for (const side of SIDES) {
        rmSync(next[side], { force: true });
      }
      if (tab.closed) {
        return;
      }
      log.appendLine(`[${pairLabel(previous)}] ${sentence(failure)}`);
      return tab.report(sentence(failure));
    }
    // Snapshots always have a file on each side; the guards only satisfy the type.
    for (const side of SIDES) {
      const path = previous[side];
      if (path !== null) {
        rmSync(path, { force: true });
      }
    }
    if (tab.closed) {
      return;
    }
    if (previous.left !== null) {
      comparedSnapshots.delete(previous.left);
    }
    comparedSnapshots.set(next.left, snapshots);
    tab.readAnswered([]);
  }

  /**
   * Watch both compared paths, and light the tab's control when either moves.
   *
   * One watcher per side, both torn down with the tab, exactly as the process
   * is (ADR-0024). Nothing is re-read here: a change marks the comparison
   * [[stale comparison|stale]] and stops, and the press is what reads. The
   * announcement is a state rather than a queue of events, so a save that
   * writes a file in several passes lights an already-lit control and says
   * nothing more — `Staleness` is where that is decided.
   */
  function watchForChanges(paths: ComparisonPaths, tab: ComparisonTab): void {
    const staleness = new Staleness();
    // A side with no file has nothing to watch: a deleted file's comparison is
    // of what git holds, which does not move under it.
    const watch = (side: Side, path: string | null): vscode.Disposable | undefined =>
      path === null
        ? undefined
        : watchWrites(path, () => {
            if (staleness.moved(side)) {
              tab.stale(staleness.sides);
            }
          });
    const watchers: Partial<Record<Side, vscode.Disposable>> = {};
    for (const side of SIDES) {
      watchers[side] = watch(side, paths[side]);
    }
    tab.onClose(() => {
      for (const side of SIDES) {
        watchers[side]?.dispose();
      }
    });
    // One read at a time. The control holds itself down until an answer comes
    // back, so this is the same rule kept where the state is rather than where
    // the button is: two `open`s in flight over one process would have the
    // second answer an alignment the first is still building the view for. A
    // side pointed at another file is an `open` too, so it waits its turn.
    let reading: Promise<void> | undefined;
    /** Run `work` once the read in flight, if any, has settled. */
    const queued = (work: () => Promise<void>): void => {
      const run: Promise<void> = (reading ?? Promise.resolve()).then(work).finally(() => {
        if (reading === run) {
          reading = undefined;
        }
      });
      reading = run;
    };
    const unlessReading = (work: () => Promise<void>): boolean => {
      if (reading) {
        return false;
      }
      queued(work);
      return true;
    };
    tab.onRead(() => unlessReading(() => read(tab, staleness)));
    // A sheet tab is a read too, so it waits its turn behind a refresh or a
    // path; but another tab pressed on the side whose sheet is being read
    // cancels that read for this one (ADR-0032), and a press overtaken while it
    // waited is not read at all.
    /** The side whose sheet is being read, if one is. */
    let turning: Side | undefined;
    /** The sheet each side was last pressed to. */
    const pressed: Partial<Record<Side, string>> = {};
    tab.onSheet((side, sheet) => {
      pressed[side] = sheet;
      // Held by the tab from the press, so a view rebuilt while the press
      // waits, or while the read it replaces winds down, lights it still.
      tab.turning(side, sheet);
      if (turning === side) {
        tab.comparison?.cancelRead();
      }
      queued(async () => {
        if (pressed[side] !== sheet) {
          return tab.turned(side, sheet);
        }
        turning = side;
        try {
          await readSheet(tab, staleness, side, sheet);
        } finally {
          turning = undefined;
        }
      });
    });
    tab.onPoint((side, text) => {
      const rewatch = (path: string | null) => {
        watchers[side]?.dispose();
        watchers[side] = watch(side, path);
      };
      if (!unlessReading(() => point(tab, staleness, side, text, rewatch))) {
        tab.pointed(
          side,
          "Captain Grid is still reading these files. Press Enter again once it has.",
        );
      }
    });
    tab.onBrowse((side) => void browse(tab, side));
    // Each file takes its watcher and its stale mark to its new side (ADR-0067).
    tab.onExchanged(() => {
      const paths = tab.comparison?.paths;
      if (paths === undefined) {
        return;
      }
      for (const side of SIDES) {
        watchers[side]?.dispose();
        watchers[side] = watch(side, paths[side]);
      }
      staleness.exchange();
      tab.stale(staleness.sides);
    });
  }

  /**
   * The user pressed the control: read both files on the engine already running.
   *
   * The read the user asks for, which is the same question `start` already
   * answered once (ADR-0024). What it settles is the sides that had moved when
   * it began and not the sides that have moved by the time it answers — a file
   * written while the read was running is not in what the read produced, and an
   * unlit control over it would be a lie.
   *
   * A failure leaves the previous alignment live and the control lit: the user
   * asked to re-read, and a file deleted since the announcement is what they
   * find out when they do.
   */
  async function read(tab: ComparisonTab, staleness: Staleness): Promise<void> {
    const comparison = tab.comparison;
    if (!comparison) {
      return;
    }
    /** The sides this read answers for: what had moved by the time it began. */
    const covered: Side[] = staleness.sides;
    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Captain Grid: ${pairLabel(comparison.paths)}`,
        },
        // Not cancellable yet: cancelling a refresh has to leave the previous
        // alignment live, so it has to be the engine's unwind by request id
        // (ADR-0018) rather than a kill, which would take the alignment the
        // user is reading with it. The engine has that now; this button is
        // what has not been wired to it (ADR-0024).
        (progress) =>
          comparison.read((report) => progress.report({ message: phaseLabel(report.phase) })),
      );
    } catch (failure) {
      return rereadFailed(tab, failure, comparison.paths);
    }
    staleness.settle(covered);
    tab.readAnswered(staleness.sides);
  }

  /**
   * The user typed a path into a side's field and pressed Enter: read that
   * file on that side, at once, on the engine already running (ADR-0055).
   *
   * What it comes to is the swap decision's (`swap.ts`); this is only its
   * sequencing. The pair read is the new one under the profile remembered for
   * it, or the one in force carried across, with the settings over it, and the
   * unchanged side is not converted again (ADR-0020). Its watch moves to the
   * new file, and what it had announced of the old one goes with it.
   *
   * A file that cannot be read is the [[engine error]] a refresh's is, over the
   * comparison that is still live, still of the old pair.
   */
  async function point(
    tab: ComparisonTab,
    staleness: Staleness,
    side: Side,
    text: string,
    rewatch: (path: string | null) => void,
  ): Promise<void> {
    const comparison = tab.comparison;
    if (!comparison) {
      return;
    }
    // An apply lands under the pair the tab is of when it lands, and the pair
    // is about to change under it.
    if (comparison.applying) {
      return tab.pointed(side, "An apply is under way. Press Enter again once it has landed.");
    }
    const decided = swap({
      paths: comparison.paths,
      side,
      text,
      inForce: comparison.opened.profile,
      dropped: comparison.opened.dropped,
      onDisk,
      remembered: (paths) => pairs.opening(paths),
      home: homedir(),
    });
    if (decided.kind !== "swapped") {
      return tab.pointed(side, decided.kind === "refused" ? decided.reason : undefined);
    }
    const next = decided.paths;
    /** The sides this read answers for: the other side's, if it had moved. */
    const covered: Side[] = staleness.sides;
    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Captain Grid: ${pairLabel(next)}`,
        },
        (progress) =>
          comparison.read(
            (report) => progress.report({ message: phaseLabel(report.phase) }),
            next,
            underSettings(decided.profile, settings()),
          ),
      );
    } catch (failure) {
      if (tab.closed) {
        return;
      }
      tab.pointed(side);
      return rereadFailed(tab, failure, next);
    }
    if (tab.closed) {
      return;
    }
    // What the old file had announced is not news about the new one.
    staleness.settle([...covered, side]);
    rewatch(next[side]);
    tab.swapped(staleness.sides);
    recordSides(next, [side]);
    tab.pointed(side);
  }

  /**
   * The user pressed a side's [[sheet tabs|sheet tab]]: read that side on that
   * sheet, at once, on the engine already running (ADR-0032's 2026-10-03
   * amendment), as a path is (ADR-0055) with the path unchanged.
   *
   * What it is read under is the turn decision's (`swap.ts`): the profile kept
   * for the new pair of sheets, or none, so the engine proposes a key. Only the
   * side pressed is converted (ADR-0020). An apply in flight is cancelled, since
   * it was staged against the old sheet and would land over the new one. Once
   * the read lands, the pair is remembered as on these sheets, which is what it
   * reopens on. It is waited on under a ghost over the pane pressed, as a
   * viewer's sheet is, and raises no notification (ADR-0032). A read cancelled
   * for another tab says nothing; one that fails is the [[engine error]] a
   * refresh's is, over the sheet still in force.
   */
  async function readSheet(
    tab: ComparisonTab,
    staleness: Staleness,
    side: Side,
    sheet: string,
  ): Promise<void> {
    if (tab.closed) {
      return;
    }
    const comparison = tab.comparison;
    if (!comparison) {
      return tab.turned(side, sheet);
    }
    const { files, profile } = comparison.opened;
    const decided = switchSheet({
      inForce: profile,
      files,
      side,
      sheet,
      remembered: (sheets) => pairs.profile(tab.openedOn, sheets, files),
    });
    if (decided.kind === "kept") {
      return tab.turned(side, sheet);
    }
    comparison.cancelApply();
    /** The sides this read answers for: both files are read again. */
    const covered: Side[] = staleness.sides;
    try {
      await comparison.read(() => {}, comparison.paths, underSettings(decided.profile, settings()));
    } catch (failure) {
      if (tab.closed) {
        return;
      }
      tab.turned(side, sheet);
      if (failure instanceof EngineError && failure.code === CANCELLED) {
        return;
      }
      return rereadFailed(tab, failure, comparison.paths);
    }
    if (tab.closed) {
      return;
    }
    const landed = comparison.opened.files;
    pairs.visit(tab.openedOn, sheetsRead(landed), landed);
    staleness.settle(covered);
    tab.sheetRead(staleness.sides);
    tab.turned(side, sheet);
  }

  /**
   * The user pressed a side's browse button: VS Code's dialog, opened in the
   * folder of that side's file, or a new comparison's empty side's in the
   * first workspace folder (`swap.ts`). The file picked goes back to the
   * view, which points the side at it as Enter on a typed path does, so what it
   * comes to is that path's. Cancelling changes nothing.
   */
  async function browse(tab: ComparisonTab, side: Side): Promise<void> {
    const comparison = tab.comparison;
    const chosen = tab.chosen;
    const asked =
      chosen === undefined
        ? comparison && browsing(comparison.paths, side)
        : browsingNew(chosen, side, firstFolder(), homedir());
    if (!asked) {
      return;
    }
    const { from, ...options } = asked;
    const picked = await vscode.window.showOpenDialog({
      ...options,
      defaultUri: vscode.Uri.file(from),
    });
    if (picked?.length && !tab.closed) {
      tab.picked(side, picked[0].fsPath);
    }
  }

  /**
   * Open a pair into its tab, which says which step it is on while it takes
   * its time (ADR-0054).
   *
   * Cancellable from the tab, by its Cancel or by closing it. What either does
   * is kill the engine process, which is ADR-0028: before the first answer
   * there is no previous alignment to keep, so the blunt stop is also the
   * complete one.
   */
  async function start(paths: ComparisonPaths, tab: ComparisonTab): Promise<Comparison> {
    const unfollow = followSetup(tab);
    try {
      return await comparisons.open(
        paths,
        {
          progress: (report) => tab.step(phaseLabel(report.phase)),
          cancellation: tab.cancellation,
          started: (engine) => engineStarted(tab, engine),
        },
        // What the user last applied to this pair, or nothing — a pair nobody
        // has configured, which the engine proposes a key for (ADR-0013). An
        // agent's key or sheet goes over it. The rules and epsilon are what the
        // settings hold now.
        underSettings(askedOpening(pairs.opening(paths), agentAsked.get(tab) ?? {}), settings()),
      );
    } finally {
      unfollow();
    }
  }

  /**
   * Show, on an opening tab's ghost — a viewer's or a comparison's — the
   * [[setup]] it waits on, as each step moves, until the opening ends
   * (ADR-0080). A ready setup gives the ghost back to the read. A setup that
   * ended before the tab asked is not this tab's: the one its opening starts
   * is, a first build or a repair of a damaged environment alike. Answers
   * with the way to stop.
   */
  function followSetup(tab: SetupShowing): () => void {
    tab.onSetupPressed(setupButtons.press);
    let first = true;
    return setup.subscribe((progress) => {
      const before = first && progress.ended !== undefined;
      first = false;
      if (!before && !tab.closed) {
        tab.setup(progress.ended?.state === "ready" ? undefined : progress);
      }
    });
  }

  /**
   * The setup a tab's opening waited on, where that is why it failed: a setup
   * that stopped, not the tab's own Cancel, or one that failed, not an
   * environment that is there and damaged. Its tab keeps the setup card.
   */
  function setupEnded(failure: EngineError, tab: SetupShowing): SetupProgress | undefined {
    const ended = setup.current?.ended;
    if (tab.closed || tab.cancellation.cancelled) {
      return undefined;
    }
    const stopped = failure.code === CANCELLED && ended?.state === "stopped";
    const failed =
      failure.code === ENVIRONMENT &&
      failure.data.interpreter === undefined &&
      ended?.state === "failed";
    return stopped || failed ? setup.current : undefined;
  }

  /**
   * Keep the setup card on a tab whose opening failed because the setup it
   * waited on stopped or failed (`setupEnded`), with `again` for its Retry.
   * Answers whether it did: if not, the failure is the tab's to say.
   */
  function heldBySetup(
    failure: EngineError,
    tab: SetupShowing,
    again: () => Promise<unknown>,
  ): boolean {
    const ended = setupEnded(failure, tab);
    if (ended) {
      tab.setup(ended);
      setupButtons.wait(tab, again);
    }
    return ended !== undefined;
  }

  /**
   * An engine that dies takes its comparison with it and nothing else.
   *
   * There is nothing in a dead engine worth resuming — it held the frames — so
   * the offer is the comparison made again, on a new process, into the tab that
   * is already open.
   */
  function watchForCrash(comparison: Comparison, tab: ComparisonTab): void {
    comparison.onCrash((reason) => {
      engineMemoryItem.ended(tab);
      const message = `The Captain Grid engine ${reason}.`;
      tab.report(message);
      void vscode.window.showErrorMessage(message, "Retry", "Show Log").then(async (chosen) => {
        if (chosen === "Show Log") {
          return log.show(true);
        }
        // The notification outlives the tab it is about, and a comparison with
        // nothing showing it is a process nobody will ever close.
        if (chosen !== "Retry" || tab.closed) {
          return;
        }
        let retried: Comparison;
        try {
          retried = await comparison.retry();
        } catch (failure) {
          engineMemoryItem.ended(tab);
          return report(failure, comparison.paths);
        }
        if (tab.closed) {
          return retried.close();
        }
        tab.attach(retried);
        watchForCrash(retried, tab);
      });
    });
  }

  /**
   * A failure as an action.
   *
   * Said in the tab when there is one, in place of the grid, with its
   * buttons there (`explain.ts`): the tab is where the user is looking, so it
   * is not said again in a notification. Every one offers the log, because
   * ADR-0011 wants the user able to send us something useful, and the
   * headline is never the whole of what the engine said.
   *
   * `opening` is how the tab opens again, where that is not a comparison of
   * `paths` (`versionsUntrusted`).
   */
  async function report(
    failure: unknown,
    paths: ComparisonPaths,
    tab?: ComparisonTab,
    opening?: () => Promise<unknown>,
  ): Promise<void> {
    const engineFailure = named(failure);
    log.appendLine(`[${pairLabel(paths)}] ${engineFailure.code}: ${engineFailure.message}`);

    // The setup it waited on stopped or failed: its card says so, with Retry.
    // Tried again in the tab that is already open, which stands its ghost again.
    const reopen = (open: ComparisonTab) => () => {
      open.retrying();
      return opening ? opening() : compareInto(open, paths);
    };
    if (tab && heldBySetup(engineFailure, tab, reopen(tab))) {
      return;
    }
    // A user who pressed cancel knows what they did. Telling them so costs them
    // a dismissal, and the Retry beside it would offer to undo the decision they
    // just took — so this one branch says nothing, and the log line above is
    // what is left for anyone who goes looking.
    if (engineFailure.code === CANCELLED) {
      return tab?.dispose();
    }
    // A tab the user closed while it opened was a cancel too, whatever the
    // engine said as it went: offering to open it again would undo that.
    if (tab?.closed) {
      return;
    }
    if (tab) {
      // A header row remembered for a file that has since got shorter is
      // forgotten, as a viewer's is: the Retry reads that file from its first
      // row, so Read as is there again (ADR-0064).
      const fromFirstRow = engineFailure.data.refused === "header_row";
      if (fromFirstRow) {
        pairs.forgetHeaderRow(paths, engineFailure.data.path === paths.left ? "left" : "right");
      }
      updateTrustWait(trustWaits, engineFailure, tab, reopen(tab));
      return tab.unopened(
        explain(engineFailure, { paths, fromFirstRow }),
        (action) =>
          void remedy(action, engineFailure, reopen(tab), (next) =>
            report(next, paths, tab, opening),
          ),
      );
    }
    const again = () => compare(paths);
    if (engineFailure.code === ENVIRONMENT) {
      return offerRebuild(engineFailure, again);
    }
    const fingerprint = fingerprintOf(engineFailure);
    const chosen = await vscode.window.showErrorMessage(
      engineFailure.message,
      "Retry",
      ...(fingerprint ? [REPORT] : []),
      "Show Log",
    );
    if (chosen === "Retry") {
      await again();
      return;
    }
    if (chosen === REPORT && fingerprint) {
      return reportFile(fingerprint);
    }
    if (chosen === "Show Log") {
      log.show(true);
    }
  }

  /**
   * A read on the running engine has failed — a refresh, or a side pointed at
   * another file — and the rows on screen stay live: logged, and said in the
   * tab with its report and its log (ADR-0024). `paths` is the pair it read.
   */
  function rereadFailed(tab: ComparisonTab, failure: unknown, paths: ComparisonPaths): void {
    const engineFailure = named(failure);
    log.appendLine(`[${pairLabel(paths)}] ${engineFailure.code}: ${engineFailure.message}`);
    const explained = explain(engineFailure, { paths });
    tab.report(
      engineFailure.message,
      rereadFailure(explained),
      (action) =>
        void remedy(
          action,
          engineFailure,
          async () => {},
          async () => {},
        ),
    );
  }

  /**
   * A read that failed over rows still on screen, as its tab says it: its
   * report and its log, and no Retry, since the refresh beside it is one
   * (ADR-0024).
   */
  function rereadFailure(explained: Explained): Explained {
    return {
      ...explained,
      remedies: explained.remedies.filter(({ action }) => action === "report" || action === "log"),
    };
  }

  /** Whatever was thrown, as the [[engine error]] it is, or `internal`. */
  function named(failure: unknown): EngineError {
    return failure instanceof EngineError ? failure : new EngineError(INTERNAL, sentence(failure));
  }

  /**
   * Carry out a button pressed under a failure to open, in its tab.
   *
   * `again` opens it again into the same tab; `fail` says a build that failed
   * in its place, since that is a new failure and not the one on screen.
   */
  async function remedy(
    action: RemedyAction,
    failure: EngineError,
    again: () => Promise<unknown>,
    fail: (failure: EngineError) => Promise<void>,
  ): Promise<void> {
    if (action === "log") {
      return log.show(true);
    }
    if (action === "retry") {
      await again();
      return;
    }
    if (action === "trust") {
      // VS Code's own place to decide: Captain Grid never trusts a folder itself.
      await vscode.commands.executeCommand("workbench.trust.manage");
      return;
    }
    if (action === "report") {
      const fingerprint = fingerprintOf(failure);
      return fingerprint && reportFile(fingerprint);
    }
    if (action !== "rebuild") {
      return;
    }
    // The build is Captain Grid's own (ADR-0034), and shows as setup in the
    // status bar while it runs (ADR-0080); a cancelled one leaves the tab as
    // it was.
    const provided = await provisioner.build();
    if (provided.state === "cancelled") {
      return;
    }
    if (provided.state === "failed") {
      return fail(new EngineError(ENVIRONMENT, describeBuilt(provided)));
    }
    await again();
  }

  /**
   * *Report this file*: the whole report shown, and a pre-filled GitHub issue
   * opened in the browser only once the user says so. Even then nothing is
   * sent until they submit it there.
   */
  async function reportFile(fingerprint: Fingerprint): Promise<void> {
    const { url, body } = issue(reporterOf(context.extension.packageJSON), fingerprint);
    const chosen = await vscode.window.showInformationMessage(
      "Open a GitHub issue with this report?",
      {
        modal: true,
        detail: `${body}\n\nIt opens in your browser, and is sent only when you submit it there.`,
      },
      OPEN_ISSUE,
    );
    if (chosen === OPEN_ISSUE) {
      // The string, not a `Uri`: `Uri.parse` decodes the query and its
      // `toString` encodes it again its own way, which mangles a body's `&`, `=`
      // and `+`. `openExternal` takes the string as it is.
      await vscode.env.openExternal(url as unknown as vscode.Uri);
    }
  }

  /**
   * Captain Grid's environment is not there, could not be built, or is damaged:
   * offer to build it, and then try `again`.
   *
   * The environment is Captain Grid's own (ADR-0034), so there is no interpreter to
   * select and nothing to install into: every one of these is fixed by the
   * build. Retry for a build that failed, Rebuild for one that is there and
   * broken, which is the same build over it.
   */
  async function offerRebuild(failure: EngineError, again: () => Promise<unknown>): Promise<void> {
    const action = failure.data.interpreter ? "Rebuild" : "Retry";
    const chosen = await vscode.window.showErrorMessage(failure.message, action, "Show Log");
    if (chosen === "Show Log") {
      log.show(true);
      return;
    }
    if (chosen !== action) {
      return;
    }
    const provided = await provisioner.build();
    if (provided.state === "cancelled") {
      return;
    }
    if (provided.state === "failed") {
      return offerRebuild(new EngineError(ENVIRONMENT, describeBuilt(provided)), again);
    }
    await again();
  }

  /**
   * *Captain Grid: Rebuild Python Environment*: build it over whatever is there,
   * having shown the user what that runs.
   *
   * A comparison builds the environment on its own when there is none, when the
   * pins have moved past it, and when it is there and does not run; this is for
   * the one that is wrong in some way none of those catches, and a maintenance
   * command beside *Show Engine Log* for the same reason that one is. The commands go in the confirmation,
   * then in the log as each runs, followed by everything uv says.
   */
  async function buildManagedEnvironment(): Promise<void> {
    if (provisioner.building) {
      log.show(true);
      void vscode.window.showInformationMessage(
        "Captain Grid is already building its Python environment.",
      );
      await provisioner.build();
      return;
    }
    const plan = buildPlan();
    const chosen = await vscode.window.showInformationMessage(
      "Rebuild Captain Grid's Python environment?",
      {
        modal: true,
        detail:
          `Captain Grid will run:\n\n${buildSteps(plan).map(spellStep).join("\n\n")}\n\n` +
          `Captain Grid downloads uv ${UV_VERSION} first if it has not already, and uv downloads ` +
          `Python ${PINNED_PYTHON} and the packages in the lock, tens of ` +
          `megabytes the first time. What it builds goes in ${context.globalStorageUri.fsPath}; ` +
          "uv also keeps what it downloads in its own cache.",
      },
      "Rebuild",
    );
    if (chosen !== "Rebuild") {
      return;
    }
    log.show(true);
    return settle(await provisioner.build());
  }

  /**
   * How to build the environment. The `uv` it names is where `obtainUv` puts
   * the pinned one, which is known before it is there, so the commands can be
   * shown before anything is downloaded.
   */
  function buildPlan(): BuildPlan {
    return {
      uv: uvPath(context.globalStorageUri.fsPath),
      layout: managed,
      lock: context.asAbsolutePath("pylock.engine.toml"),
      pins,
    };
  }

  /**
   * Find the environment or build it, under the lock every window shares. The
   * build reports to `setup`, and each tab that waits on it shows that
   * progress on its setup card, whose Cancel stops it (`setupButtons`), with no
   * notification (ADR-0080), and the status-bar item shows it too
   * (`showSetupStatus`). A rebuild the user asked for is setup like any other.
   *
   * What `provisioner` runs, and only when nothing is running already. Each
   * command is in the log before it runs.
   */
  async function provide(rebuild: boolean): Promise<Provided> {
    const plan = buildPlan();
    const cancellation = new Stop();
    setupButtons.running(cancellation);
    const write = (text: string) => log.appendLine(text);
    // Shown in the status bar and on the setup card of each tab that waits on it.
    const report = setup.report;
    try {
      return await provision(
        managed.interpreter,
        {
          inspect,
          lock: (waiting) => holdLock(managed.buildLock, waiting, cancellation),
          build: async () => {
            // The uv the build runs, fetched by the first build that needs
            // it (ADR-0035), as the first step of setup and under this lock.
            // Said before as well as after, so the log's times bracket it.
            log.appendLine("Captain Grid is finding its uv, or downloading it.");
            const uv = await obtainUv(
              context.globalStorageUri.fsPath,
              { run: runProbe },
              report,
              cancellation,
            );
            if (cancellation.cancelled) {
              return { state: "cancelled" };
            }
            log.appendLine(describeUv(uv));
            if (!uv.found) {
              const { reason, offline } = uv;
              return { state: "failed", reason, ...(offline ? { offline } : {}) };
            }
            return buildEnvironment(
              plan,
              {
                ...DISK,
                run: runStreaming,
                probe: (interpreter) => probeInterpreter(interpreter, runProbe),
              },
              write,
              report,
              cancellation,
            );
          },
        },
        { rebuild, log: write, report, cancellation },
      );
    } catch (failure) {
      // What uv did not say: the storage directory could not be written or renamed in.
      const reason = sentence(failure);
      if (setup.running) {
        setup.report({ end: { state: "failed", reason } });
      }
      return { state: "failed", reason };
    }
  }

  /** Tell the user how a build they asked for ended. */
  async function settle(provided: Provided): Promise<void> {
    // The log has already said how it ended, in `describeBuilt`'s words.
    if (provided.state === "cancelled") {
      // As an opening comparison's cancel is (ADR-0028): the user knows.
      return;
    }
    if (provided.state === "failed") {
      const chosen = await vscode.window.showErrorMessage(
        describeBuilt(provided),
        "Retry",
        "Show Log",
      );
      if (chosen === "Retry") {
        return buildManagedEnvironment();
      }
      if (chosen === "Show Log") {
        log.show(true);
      }
      return;
    }
    // Present rather than built: another window built it while this one waited.
    const shown = await vscode.window.showInformationMessage(
      provided.state === "built"
        ? describeBuilt(provided)
        : `Captain Grid's Python environment is ready at ${provided.interpreter}.`,
      "Reveal",
    );
    if (shown) {
      await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(managed.environment));
    }
  }

  /**
   * Open a [[viewer]] into the tab just made for the file.
   *
   * The tab is there before the file is read, so everything that goes wrong
   * is said in it: an unreadable file says why in the tab, and an environment
   * that is not there or is damaged is offered the same fix a comparison is.
   */
  async function view(tab: ViewerTab, staleness: FileStaleness): Promise<FirstRead<Viewed>> {
    const settle = staleness.reading();
    let viewer: Viewer;
    try {
      viewer = await startViewer(tab);
    } catch (failure) {
      engineMemoryItem.ended(tab);
      await reportViewer(failure, tab, staleness);
      return { failed: named(failure) };
    }
    // Closed while the engine was answering: nothing is showing it.
    if (tab.closed) {
      await viewer.close();
      return { closed: true };
    }
    shown(tab, viewer, staleness, settle);
    watchViewerCrash(viewer, tab, staleness);
    return { read: viewer.opened };
  }

  /** A viewer that has read the file is on screen: what it read settles what had moved. */
  function shown(
    tab: ViewerTab,
    viewer: Viewer,
    staleness: FileStaleness,
    settle: () => void,
  ): void {
    settle();
    settleViewed(tab, tab.path, viewer);
    tab.attach(viewer);
    tab.stale(staleness.stale);
  }

  /**
   * Watch the viewed file, and light the tab's refresh when it moves (ADR-0024).
   *
   * The comparison's watcher over one file: nothing is re-read here, and the
   * rows never move under the user until they ask. What they ask — a refresh,
   * or another sheet or source setting from the bar — is `reread`, one at a
   * time, since two `viewer/open`s over one process would have the first's
   * answer arrive for a view that has already moved on to the second.
   */
  function watchViewerFile(tab: ViewerTab, staleness: FileStaleness): void {
    const written = () => {
      if (staleness.moved()) {
        tab.stale(true);
      }
    };
    let watcher = watchWrites(tab.path, written);
    tab.onClose(() => watcher.dispose());
    let reading: Promise<void> | undefined;
    tab.onRead((source) => {
      if (reading) {
        return;
      }
      reading = reread(tab, staleness, source).finally(() => {
        reading = undefined;
      });
    });
    // A link's sheet or source waits for the read in flight, as a path does,
    // and is not dropped: its reply must be of the sheet it asked for.
    readOnSource.set(tab, async (asked) => {
      await reading;
      const viewer = tab.viewer;
      if (!viewer || tab.closed) {
        return;
      }
      reading = reread(tab, staleness, { ...viewer.source, ...asked }).finally(() => {
        reading = undefined;
      });
      await reading;
    });
    // The path pointed elsewhere is a read like any other, so it waits its
    // turn with them; the watch moves with it, to the file now on screen.
    tab.onPointing({
      point: (text) => {
        if (reading) {
          return tab.pointed("The file is being read. Press Enter again once it has been.");
        }
        reading = repoint(tab, staleness, text, (path) => {
          watcher.dispose();
          watcher = watchWrites(path, written);
        }).finally(() => {
          reading = undefined;
        });
      },
      ...viewerAsks(tab),
    });
  }

  /**
   * The user typed a path into a viewer's field and pressed Enter, or picked a
   * file in its dialog: read that file in the tab, on the engine already
   * running (ADR-0061), as a comparison's side is read (ADR-0055).
   *
   * What it comes to is the viewer's pointing decision (`swap.ts`). Nothing
   * comes across from the file it replaces: it is read as detection finds it,
   * on the sheet chosen for it last, and the grid starts afresh on it. A file
   * that cannot be read is the [[engine error]] a refresh's is, over the file
   * still on screen.
   */
  async function repoint(
    tab: ViewerTab,
    staleness: FileStaleness,
    text: string,
    rewatch: (path: string) => void,
  ): Promise<void> {
    const viewer = tab.viewer;
    if (!viewer) {
      return tab.pointed();
    }
    const path = viewerPointed(tab, text);
    if (path === undefined) {
      return;
    }
    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Captain Grid: ${tabTitle(path)}`,
        },
        () => viewer.read(chosenSheets.recall(path), path),
      );
    } catch (failure) {
      if (tab.closed) {
        return;
      }
      tab.pointed();
      return viewerReadFailed(tab, failure, tabTitle(path));
    }
    if (tab.closed) {
      return;
    }
    tab.moved(path);
    rewatch(path);
    // What the old file had announced is not news about the new one.
    staleness.forget();
    settleViewed(tab, path, viewer);
    tab.readAnswered(staleness.stale, true);
    tab.pointed();
  }

  /**
   * The file a viewer's typed path names (`swap.ts`), or nothing to read: the
   * field emptied, the file already there, or refused, which the field is
   * told in words here.
   */
  function viewerPointed(tab: ViewerTab, text: string): string | undefined {
    const decided = pointViewer({
      current: tab.path || undefined,
      text,
      onDisk,
      workspace: firstFolder(),
      home: homedir(),
    });
    if (decided.kind === "chosen") {
      return decided.path;
    }
    tab.pointed(decided.kind === "refused" ? decided.reason : undefined);
    return undefined;
  }

  /**
   * A viewer's browse button: VS Code's dialog, opened in the folder of the
   * file on screen, or for a new viewer in the first workspace folder
   * (`swap.ts`). The file picked goes back to the view, which points the
   * field at it as Enter on a typed path does. Cancelling changes nothing.
   */
  async function browseViewer(tab: ViewerTab): Promise<void> {
    const { from, ...options } = browsingViewer(tab.path || undefined, firstFolder(), homedir());
    const picked = await vscode.window.showOpenDialog({
      ...options,
      defaultUri: vscode.Uri.file(from),
    });
    if (picked?.length && !tab.closed) {
      tab.picked(picked[0].fsPath);
    }
  }

  /**
   * Read the viewed file again on its own engine: as it was read, or under `source`.
   *
   * A failure leaves what was open on screen and the refresh as it was: the
   * user asked to re-read, and a file deleted since is what they find out
   * when they do.
   */
  async function reread(
    tab: ViewerTab,
    staleness: FileStaleness,
    source: Source | undefined,
  ): Promise<void> {
    const viewer = tab.viewer;
    if (!viewer) {
      return;
    }
    const settle = staleness.reading();
    // Another sheet, delimiter or encoding is waited on in the tab, whose grid
    // stands as a ghost until it lands, and stands again in a view rebuilt
    // meanwhile; a refresh keeps its rows on screen, and says it is reading in
    // a notification.
    const waited = waitedInTab(source, viewer.source) ? source : undefined;
    try {
      if (waited) {
        tab.rereading(waited);
      }
      await (waited
        ? viewer.read(source)
        : vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: `Captain Grid: ${tab.title}`,
            },
            () => viewer.read(source),
          ));
    } catch (failure) {
      // Closed while it read: the viewer went with the tab, and that is why.
      if (tab.closed) {
        return;
      }
      return viewerReadFailed(tab, failure, tab.title);
    }
    if (tab.closed) {
      return;
    }
    settle();
    settleViewed(tab, tab.path, viewer);
    tab.readAnswered(staleness.stale);
  }

  /**
   * A read on a viewer's running engine failed: said over what is still on
   * screen, naming the file it was of, `name`.
   */
  function viewerReadFailed(tab: ViewerTab, failure: unknown, name: string): void {
    const engineFailure = named(failure);
    log.appendLine(`[${name}] ${engineFailure.code}: ${engineFailure.message}`);
    const explained = explain(engineFailure, { name });
    tab.report(
      engineFailure.message,
      rereadFailure(explained),
      (action) =>
        void remedy(
          action,
          engineFailure,
          async () => {},
          async () => {},
        ),
    );
  }

  /**
   * Open the file on a new engine, into the tab whose ghost says so while it
   * takes its time (ADR-0054).
   *
   * Cancellable from the tab, by the ghost's Cancel or by closing it, which
   * are one decision: either kills the process (ADR-0028), because before the
   * first answer there is nothing to keep.
   */
  async function startViewer(tab: ViewerTab): Promise<Viewer> {
    const unfollow = followSetup(tab);
    try {
      return await viewers.open(
        tab.path,
        {
          // The read has started, which the ghost's heading already says.
          progress: () => tab.step(undefined),
          cancellation: tab.cancellation,
          started: (engine) => engineStarted(tab, engine),
        },
        // The sheet chosen last time, or the one an agent asked for, and the
        // header row, and nothing else: every other way of reading it is
        // detected afresh. A tab opened again asks for its whole source.
        { ...chosenSheets.recall(tab.path), ...sourceAsked.get(tab) },
      );
    } finally {
      unfollow();
    }
  }

  /**
   * A viewer that could not open, said in its own tab, with its buttons
   * there and in no notification (`explain.ts`).
   *
   * A cancel from the ghost closes the tab too, since a viewer tab with
   * nothing in it is not something the user asked to keep; one closed by the
   * user has already gone. The fix a comparison offers — build Captain Grid's
   * environment again — is offered here too, and tries this tab again.
   */
  async function reportViewer(
    failure: unknown,
    tab: ViewerTab,
    staleness: FileStaleness,
  ): Promise<void> {
    const engineFailure = named(failure);
    log.appendLine(`[${tab.title}] ${engineFailure.code}: ${engineFailure.message}`);
    const again = () => {
      tab.retrying();
      return viewRemembered(tab, staleness);
    };
    // The setup it waited on stopped or failed: its card says so, with Retry.
    if (heldBySetup(engineFailure, tab, again)) {
      return;
    }
    if (engineFailure.code === CANCELLED) {
      return tab.closed ? undefined : tab.dispose();
    }
    if (tab.closed) {
      return;
    }
    // A header row remembered for a file that has since got shorter: forgotten,
    // so the Retry reads from the first row and Read as is there again (ADR-0064).
    const fromFirstRow = engineFailure.data.refused === "header_row";
    if (fromFirstRow) {
      chosenSheets.forgetHeaderRow(tab.path);
    }
    updateTrustWait(trustWaits, engineFailure, tab, again);
    tab.unopened(
      explain(engineFailure, { name: tab.title, fromFirstRow }),
      (action) =>
        void remedy(action, engineFailure, again, (next) => reportViewer(next, tab, staleness)),
    );
  }

  /** An engine that dies takes its viewer with it and nothing else; the offer is to open it again. */
  function watchViewerCrash(viewer: Viewer, tab: ViewerTab, staleness: FileStaleness): void {
    viewer.onCrash((reason) => {
      engineMemoryItem.ended(tab);
      const message = `The Captain Grid engine ${reason}.`;
      tab.report(message);
      void vscode.window.showErrorMessage(message, "Retry", "Show Log").then(async (chosen) => {
        if (chosen === "Show Log") {
          return log.show(true);
        }
        if (chosen !== "Retry" || tab.closed) {
          return;
        }
        const settle = staleness.reading();
        let retried: Viewer;
        try {
          retried = await viewer.retry();
        } catch (failure) {
          engineMemoryItem.ended(tab);
          return reportViewer(failure, tab, staleness);
        }
        if (tab.closed) {
          return retried.close();
        }
        shown(tab, retried, staleness, settle);
        watchViewerCrash(retried, tab, staleness);
      });
    });
  }

  /**
   * Each viewer tab's latest read, for a second route to the same file to
   * wait on, as the tab it is brought to the front of has not read yet. A
   * Retry or a load after trust is a new read, so the old failure does not
   * stay here (`viewRemembered`).
   */
  const firstReads = new WeakMap<ViewerTab, Promise<FirstRead<Viewed>>>();

  /**
   * A [[viewer]] on the file in its own tab, or the one already open on it brought forward.
   *
   * A panel of Captain Grid's rather than the file's own editor, so VS Code puts no
   * breadcrumbs above it (ADR-0038); and so it is this, not VS Code, that keeps
   * one file from being opened twice.
   */
  async function viewFile(
    uri: vscode.Uri,
    column: vscode.ViewColumn,
    asked: Omit<ViewerAsked, "view"> = {},
  ): Promise<FirstRead<Viewed>> {
    const { sheet, source, filter } = asked;
    const open = [...viewerTabs].find((tab) => tab.path === uri.fsPath);
    if (open) {
      open.reveal(column);
      const viewer = open.viewer;
      const shown = viewer?.opened.file;
      if (sheet !== undefined && shown?.format === "xlsx" && shown.sheet !== sheet) {
        await readOnSource.get(open)?.({ sheet });
      }
      // A source read another way than the tab's, as a change in *Read as* is.
      if (viewer && waitedInTab(source, viewer.source)) {
        await readOnSource.get(open)?.(source);
      }
      if (filter !== undefined) {
        open.filter(filter);
      }
      return open.viewer
        ? { read: open.viewer.opened }
        : (firstReads.get(open) ?? { closed: true });
    }
    const tab = ViewerTab.open(assets(), memory, uri.fsPath, column);
    viewerHeld(tab);
    const reading = source ?? (sheet === undefined ? undefined : { sheet });
    if (reading !== undefined) {
      sourceAsked.set(tab, reading);
    }
    if (filter !== undefined) {
      tab.filter(filter);
    }
    return viewInto(tab);
  }

  /**
   * The sheet an agent's link asked a viewer tab to open on (ADR-0066), or the
   * whole source of a tab opened again (ADR-0081). Held by tab, so that a
   * Retry opens on it again. Once read, its sheet is remembered as a sheet the
   * user chose is (`sheets.ts`).
   */
  const sourceAsked = new WeakMap<ViewerTab, Partial<Source>>();

  /**
   * Read a viewer tab that is already open under another sheet or source, for
   * a link that asks for one (ADR-0066, ADR-0081), as a press of that sheet's
   * tab or a change in *Read as* does.
   */
  const readOnSource = new WeakMap<ViewerTab, (asked: Partial<Source>) => Promise<void>>();

  /** A viewer tab held for as long as it is open, so its file is not opened twice. */
  function viewerHeld(tab: ViewerTab): void {
    viewerTabs.add(tab);
    closeSetupTabAfterReady();
    tab.reopensUnder(linkBase);
    tab.onClose(() => {
      viewerTabs.delete(tab);
      showOpenAsText();
      engineMemoryItem.ended(tab);
      engineMemoryInFront();
    });
    tab.onChange(() => {
      showOpenAsText();
      engineMemoryInFront();
    });
    // A new tab in front may not be told it came to the front.
    showOpenAsText();
    engineMemoryInFront();
  }

  /** The viewer tab in front, if a viewer is in front. */
  function viewerInFront(): ViewerTab | undefined {
    return [...viewerTabs].find((tab) => tab.active);
  }

  /**
   * Show *Open as Text* in the title bar while the viewer in front holds a
   * [[text table]] on disk (ADR-0076). Each viewer calls this when it comes
   * to the front, leaves it or changes its file. VS Code tells the panels of
   * a change one at a time, so this looks at all of them each time.
   */
  function showOpenAsText(): void {
    void vscode.commands.executeCommand(
      "setContext",
      "captainGrid.textTableInFront",
      viewerInFront()?.textFile !== undefined,
    );
  }

  /** Read a viewer tab's file into it, watched for writes, its path ready to be pointed elsewhere. */
  function viewInto(tab: ViewerTab): Promise<FirstRead<Viewed>> {
    const staleness = new FileStaleness();
    watchViewerFile(tab, staleness);
    return viewRemembered(tab, staleness);
  }

  /** `view`, as the read a second route to this tab waits on (`firstReads`). */
  function viewRemembered(tab: ViewerTab, staleness: FileStaleness): Promise<FirstRead<Viewed>> {
    const read = view(tab, staleness);
    firstReads.set(tab, read);
    return read;
  }

  /**
   * A viewer opened from the palette: a tab with no file, whatever the active
   * editor, its file typed or browsed for in it (ADR-0061). Nothing is read
   * until one is chosen; then it opens as any viewer does, in the same tab.
   * Another tab already on the file is not brought forward: the user asked
   * for this one.
   */
  function newViewer(): void {
    pointing(ViewerTab.choose(assets(), memory));
  }

  /** A new viewer's tab, held, its file typed or browsed for in it. */
  function pointing(tab: ViewerTab): void {
    viewerHeld(tab);
    tab.onPointing({
      point: (text) => {
        const path = viewerPointed(tab, text);
        if (path === undefined) {
          return;
        }
        tab.pointed();
        tab.chosen(path);
        void viewInto(tab);
      },
      ...viewerAsks(tab),
    });
  }

  /**
   * A [[snapshot]] of `variable`, taken in the session `origin` makes — the
   * frame the debugger is paused in, or a notebook's kernel — in a viewer tab
   * of its own.
   *
   * The snapshot is written before the tab opens, so a variable that cannot be
   * written — not a DataFrame, a program that raised — is said where it was
   * asked for rather than as a tab with nothing in it. Each tab keeps its
   * snapshots in a temp folder of its own, gone when the tab is: nothing of the
   * session is in it, so the tab outlives the session.
   *
   * Its refresh belongs to the session it was taken in: taken again there
   * and nowhere else, and turned off, saying why, once that session ends —
   * a run started since is not the one the tab was looking at.
   */
  async function viewSnapshot(variable: Variable, origin: SnapshotOrigin): Promise<void> {
    const held = await snapshotHeld(variable, origin);
    if (!held) {
      return;
    }
    return viewHeld(held, variable, origin);
  }

  /**
   * A snapshot already taken, of `variable` in the session `origin` makes, in
   * a viewer tab of its own that takes its folder with it: `viewSnapshot`'s
   * tab.
   */
  async function viewHeld(held: Held, variable: Variable, origin: SnapshotOrigin): Promise<void> {
    const { taken, folder } = held;
    const assets = vscode.Uri.file(context.asAbsolutePath("dist"));
    const tab = ViewerTab.open(assets, memory, taken.path, vscode.ViewColumn.Active, taken.title);
    viewerHeld(tab);
    const ended = origin.onEnded(() => {
      ended.dispose();
      tab.ended();
    });
    tab.onClose(() => {
      ended.dispose();
      folder.remove();
    });
    let reading: Promise<void> | undefined;
    tab.onRead(() => {
      if (reading) {
        return;
      }
      reading = resnapshot(tab, variable, folder, origin).finally(() => {
        reading = undefined;
      });
    });
    // A snapshot is not watched: its file never changes, and a newer one is
    // what the user asks for by refreshing.
    await view(tab, new FileStaleness());
  }

  /**
   * A snapshot of `variable` in a temp folder of its own, or nothing — and the
   * folder removed — when it could not be taken, which is said where it was
   * asked for. `folder` is one already holding something, to write it beside.
   */
  async function snapshotHeld(
    variable: Variable,
    origin: SnapshotOrigin,
    folder: SnapshotFolder = snapshotFolder(),
  ): Promise<Held | undefined> {
    try {
      const taken = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Captain Grid: ${variable.name}`,
        },
        async () => takeSnapshot(await origin.session(folder.path), variable, folder.next()),
      );
      return { taken, folder };
    } catch (failure) {
      folder.remove();
      log.appendLine(`[${variable.name}] ${sentence(failure)}`);
      void vscode.window.showErrorMessage(sentence(failure));
      return undefined;
    }
  }

  /**
   * A snapshot's refresh: another snapshot, in the session `origin` makes
   * now, read by the engine the tab already has.
   *
   * Into a new file rather than over the old one, which the engine is still
   * scanning. Refused, in the tab, when nothing is paused; what was on screen
   * stays, as it does for a file that could not be read again.
   */
  async function resnapshot(
    tab: ViewerTab,
    variable: Variable,
    folder: SnapshotFolder,
    origin: SnapshotOrigin,
  ) {
    const viewer = tab.viewer;
    if (!viewer) {
      return;
    }
    const previous = viewer.path;
    const next = folder.next();
    let title: string;
    try {
      title = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Captain Grid: ${tab.title}`,
        },
        async () => {
          const taken = await takeSnapshot(await origin.session(folder.path), variable, next);
          await viewer.read(viewer.source, taken.path);
          return taken.title;
        },
      );
    } catch (failure) {
      rmSync(next, { force: true });
      if (tab.closed) {
        return;
      }
      log.appendLine(`[${tab.title}] ${sentence(failure)}`);
      return tab.report(sentence(failure));
    }
    rmSync(previous, { force: true });
    if (tab.closed) {
      return;
    }
    tab.retitle(title);
    tab.readAnswered(false);
  }

  const notebooks = registerNotebooks();

  /**
   * The [[output viewer]] (ADR-0052): the display hook kept in each kernel,
   * and each output's grid relayed to an engine of the pool's. Its probe is a
   * folder only a kernel on this machine can see.
   */
  const probe = mkdtempSync(join(tmpdir(), "captain-grid-kernel-"));
  const notebookOutputs = registerNotebookOutputs({
    jupyter: installedJupyter,
    hook: readFileSync(
      context.asAbsolutePath("engine/captain_grid_engine/kernel_display.py"),
      "utf8",
    ),
    viewers,
    folder: snapshotFolder,
    probe,
    saves,
    log: (line) => log.appendLine(line),
    compare: (paths, folder, take) => {
      // The key is the path of a snapshot side. The path of a file side is the
      // user's own file, and another comparison can be of it too.
      const key = snapshotPath(paths);
      if (key === undefined) {
        folder.remove();
        return compare(paths);
      }
      comparedFrames.set(key, folder);
      return compare(paths, {}, async (tab) => {
        // The folder goes with the tab, also when the snapshots fail.
        tab.onClose(() => {
          comparedFrames.get(key)?.remove();
          comparedFrames.delete(key);
        });
        tab.step(COMPARE_OUTPUT.taking);
        await take(tab.cancellation);
      });
    },
    setup: {
      follow: followSetup,
      held: (failure, output, again) => heldBySetup(named(failure), output, again),
    },
  });

  /**
   * The variable a snapshot command was `handed`, and where its snapshot is
   * taken: the debug session it is from, or its notebook's kernel. Nothing if
   * it is not a variable, or is a notebook's without the Jupyter extension.
   */
  function snapshotOf(handed: unknown): SnapshotOf | undefined {
    const clicked = clickedVariable(handed);
    const origin =
      clicked?.kind === "debug"
        ? debugOrigin(clicked.sessionId)
        : clicked && notebooks.origin(clicked.notebook);
    return clicked && origin ? { variable: clicked.variable, origin } : undefined;
  }

  /**
   * *Open with Captain Grid*, offered on a variable whose type is one a snapshot is
   * taken of (the manifest's clauses): in the debugger's Variables pane, in
   * VS Code's Notebook Variables view, among the Jupyter extension's Variables
   * pane's data viewers, and on a cell's status bar.
   */
  const snapshotViewer = vscode.commands.registerCommand(
    "captainGrid.snapshotViewer",
    (handed: unknown) => {
      const clicked = snapshotOf(handed);
      return clicked ? viewSnapshot(clicked.variable, clicked.origin) : undefined;
    },
  );

  /**
   * *Select for Compare* in the debugger's Variables pane or VS Code's
   * Notebook Variables view: the explorer's two-step route, for a DataFrame at
   * a breakpoint or in a kernel. The snapshot is taken now, not at the
   * compare, so the stash is the variable as it was when selected; a second
   * selection replaces it, and the end of its own session drops it.
   */
  const selectVariableForCompare = vscode.commands.registerCommand(
    "captainGrid.selectVariableForCompare",
    async (handed: unknown) => {
      const clicked = snapshotOf(handed);
      if (!clicked) {
        return;
      }
      const { origin } = clicked;
      const held = await snapshotHeld(clicked.variable, origin);
      if (!held) {
        return;
      }
      dropSelectedSnapshot();
      selectedSnapshot = {
        ...held,
        variable: clicked.variable,
        origin,
        ended: origin.onEnded(dropSelectedSnapshot),
      };
      void vscode.commands.executeCommand("setContext", "captainGrid.hasSelectedVariable", true);
    },
  );

  /**
   * *Compare with Selected* in either variables view: a snapshot of this
   * variable, compared with the one selected, which is the left pane — from
   * the same session or another, of either kind.
   *
   * The selected snapshot is copied into the comparison's own folder rather
   * than read where it is, so the stash can be replaced, or compared again,
   * while this comparison is still reading it; the folder goes with the tab.
   * Neither file ever changes, so the tab is never stale; its refresh takes
   * both variables again, each in its own session, and is turned off once
   * either session ends. The comparison outlives both sessions, as a
   * snapshot's viewer does: it reads copies, not the variables.
   */
  const compareWithSelectedVariable = vscode.commands.registerCommand(
    "captainGrid.compareWithSelectedVariable",
    async (handed: unknown) => {
      const stash = selectedSnapshot;
      const clicked = snapshotOf(handed);
      if (!stash || !clicked) {
        return;
      }
      const { origin } = clicked;
      const folder = snapshotFolder();
      const left = { ...stash.taken, path: folder.next() };
      try {
        copyFileSync(stash.taken.path, left.path);
      } catch (failure) {
        folder.remove();
        log.appendLine(`[${stash.taken.title}] ${sentence(failure)}`);
        return void vscode.window.showErrorMessage(sentence(failure));
      }
      const held = await snapshotHeld(clicked.variable, origin, folder);
      if (!held) {
        return;
      }
      comparedSnapshots.set(left.path, {
        folder,
        left: { variable: stash.variable, origin: stash.origin },
        right: { variable: clicked.variable, origin },
      });
      return compare(snapshotPair(left, held.taken));
    },
  );

  /**
   * *Open Changes* on a tabular file, as a comparison in place of VS Code's diff.
   *
   * No custom editor is asked to draw a diff of a tabular file, so the diff tab
   * is caught as it opens, closed, and its two sides compared (`changes.ts`
   * says which diffs, and what each side is called). A side git holds is read
   * through VS Code, since only the git extension can, and copied into a temp
   * folder for the engine to read; the file itself is read where it is, and
   * watched as any compared file is (ADR-0053).
   *
   * The diff is closed before the copies are read rather than after, so that
   * no other editor takes it in the meantime: it is a binary file's diff, and
   * nothing is lost with it when a read fails.
   */
  const changesTaken = vscode.window.tabGroups.onDidChangeTabs(({ opened }) => {
    for (const tab of opened) {
      if (tab.input instanceof vscode.TabInputTextDiff) {
        void takeDiff(tab, tab.input.original, tab.input.modified);
      }
    }
  });

  /**
   * Closes the diff `tab` and opens a comparison of its two sides in its
   * place, when `takenDiff` takes the diff. Returns whether it took it. For
   * VS Code's own diff (`changesTaken`) and for a diff that a custom editor
   * draws (`diffSideDrawn`).
   */
  async function takeDiff(
    tab: vscode.Tab,
    original: vscode.Uri,
    modified: vscode.Uri,
  ): Promise<boolean> {
    const taken = takenDiff(
      original,
      modified,
      vscode.workspace.getConfiguration("workbench").get("editorAssociations"),
    );
    if (!taken) {
      return false;
    }
    // Already replaced, by VS Code or another extension, when this is too late.
    await Promise.resolve(vscode.window.tabGroups.close(tab)).catch(() => undefined);
    await compareVersions({
      left: { ...taken.left, uri: original },
      right: { ...taken.right, uri: modified },
    });
    return true;
  }

  // VS Code adds the git extension only after trust (ADR-0104).
  const gitArrival: GitArrival = {
    find: () => vscode.extensions.getExtension("vscode.git"),
    changed: (listener) => vscode.extensions.onDidChange(listener),
    limitMs: GIT_ARRIVES_MS,
  };

  /**
   * A comparison of the two sides of a change, each read where it is when it
   * is a file on disk and copied into a temp folder when it is not.
   *
   * A side with nothing to read is compared as nothing, which the engine reads
   * as the other side's columns with no rows: one with no `uri` (a deleted
   * file's), a file no longer on disk, or a version git holds as no bytes at
   * all, which is how it answers for a commit the file is not in.
   *
   * An agent's link (`asked`) gets the comparison's first read back. A side
   * in `required` is one the agent asked git for, with the failure to give
   * back where git holds nothing there: then no tab opens, the user is told
   * the failure's sentence, and the failure comes back. The agent asked for a
   * version, not for nothing.
   *
   * `into` is a tab that already stands on this pair. It opens in place, and it
   * goes where no tab opens.
   *
   * In a folder that is not trusted, it reads nothing and the tab shows the
   * notice (`versionsUntrusted`).
   */
  async function compareVersions(
    sides: Record<Side, TakenSide & { uri?: vscode.Uri }>,
    asked: AgentOptions = {},
    required: Partial<Record<Side, FailureReply>> = {},
    into?: ComparisonTab,
  ): Promise<FirstRead<Opened> | { refused: FailureReply }> {
    if (!vscode.workspace.isTrusted) {
      return versionsUntrusted(sides, asked, required);
    }
    const folder = snapshotFolder("captain-grid-changes-");
    let paths: ComparisonPaths;
    try {
      paths = await readVersions(sides, required, folder);
    } catch (failure) {
      folder.remove();
      if (into?.closed) {
        return { closed: true };
      }
      into?.dispose();
      log.appendLine(`[${sides.left.name} ↔ ${sides.right.name}] ${sentence(failure)}`);
      void vscode.window.showErrorMessage(sentence(failure));
      return failure instanceof NothingThere
        ? { refused: failure.reply }
        : { failed: named(failure) };
    }
    // Closed during the wait or the read: no tab removes this folder later.
    if (into?.closed) {
      folder.remove();
      return { closed: true };
    }
    const copy = SIDES.filter((side) => sides[side].copied)
      .map((side) => paths[side])
      .find((path) => path !== null);
    if (copy) {
      copiedChanges.set(copy, folder);
    } else {
      folder.remove();
    }
    if (!into) {
      return compare(paths, asked);
    }
    into.paired(paths);
    return compareInto(into, paths);
  }

  /**
   * Each of `sides` as the path that the engine reads: a file on disk where it
   * is, a side that is not on disk copied into `folder`, and `null` for a side
   * with nothing to read. A side in `required` with nothing there throws
   * `NothingThere`, and two sides with nothing in them throw too.
   */
  async function readVersions(
    sides: Record<Side, TakenSide & { uri?: vscode.Uri }>,
    required: Partial<Record<Side, FailureReply>>,
    folder: SnapshotFolder,
  ): Promise<ComparisonPaths> {
    const local = async (side: Side): Promise<string | null> => {
      const { uri, copied } = sides[side];
      if (!uri) {
        return null;
      }
      if (!copied) {
        return existsSync(uri.fsPath) ? uri.fsPath : null;
      }
      const nothing = required[side];
      const read = () => vscode.workspace.fs.readFile(uri);
      const bytes = await Promise.resolve(
        uri.scheme === "git" ? readGitSide(read, gitArrival) : read(),
      ).catch((failure: unknown) => {
        if (nothing === undefined) {
          throw failure;
        }
        // Git refuses a file in no repository it has open; that is nothing there too.
        return new Uint8Array();
      });
      if (bytes.length === 0) {
        if (nothing !== undefined) {
          throw new NothingThere(nothing);
        }
        return null;
      }
      // The file's own name after the side, so the reader sees its extension.
      const path = join(folder.path, `${side}-${basename(uri.path)}`);
      writeFileSync(path, bytes);
      return path;
    };
    const { names, linked } = versionsNamed(sides);
    const paths: ComparisonPaths = {
      left: await local("left"),
      right: await local("right"),
      names,
      ...(linked ? { linked } : {}),
    };
    if (paths.left === null && paths.right === null) {
      throw new Error(`${names.left} and ${names.right} both have nothing in them.`);
    }
    return paths;
  }

  /**
   * How a comparison of `sides` names them, and what an orphaned tab's Reopen
   * opens again (ADR-0081): each side's file and git ref.
   */
  function versionsNamed(sides: Record<Side, TakenSide & { uri?: vscode.Uri }>) {
    const linkSide = (uri: vscode.Uri | undefined) =>
      uri && { scheme: uri.scheme, path: uri.fsPath, query: uri.query };
    return {
      names: { left: sides.left.name, right: sides.right.name },
      linked: linkedPair({ left: linkSide(sides.left.uri), right: linkSide(sides.right.uri) }),
    };
  }

  /**
   * An agent's comparison with a side at a git version (ADR-0066): read as
   * *Open Changes* reads one (ADR-0053), through a `git:` URI, and named as
   * source control names it, `out.csv (HEAD)`. The reply is a failure that
   * says so where git does not hold the file at that ref.
   */
  async function compareAtVersions(asked: ComparisonAsked): Promise<Reply> {
    const { sides, required } = versionSides(asked);
    const first = await compareVersions(sides, asked, required);
    return "refused" in first ? first.refused : compared(tabLink(asked), first, asked);
  }

  /**
   * The sides of an agent's comparison `asked` with a side at a git version
   * (ADR-0066): a side at a ref as a `git:` URI, named as source control names
   * it, with the `not_in_git` failure for where git holds nothing there.
   */
  function versionSides(asked: ComparisonAsked): {
    sides: Record<Side, TakenSide & { uri: vscode.Uri }>;
    required: Partial<Record<Side, FailureReply>>;
  } {
    const sides = {} as Record<Side, TakenSide & { uri: vscode.Uri }>;
    const required: Partial<Record<Side, FailureReply>> = {};
    for (const side of SIDES) {
      const file = vscode.Uri.file(asked.compare[side]);
      const ref = asked.refs?.[side];
      if (ref === undefined) {
        sides[side] = { name: basename(file.fsPath), copied: false, uri: file };
        continue;
      }
      // As the git extension's own `toGitUri` writes one.
      const uri = file.with({
        scheme: "git",
        query: JSON.stringify({ path: file.fsPath, ref }),
      });
      sides[side] = { name: versionName(file.fsPath, ref), copied: true, uri };
      required[side] = notInGit(file.fsPath, ref);
    }
    return { sides, required };
  }

  /**
   * A comparison of two versions, in a folder that is not trusted: the tab shows
   * the notice, and nothing is read until the user trusts the folder (ADR-0104).
   * VS Code runs no git extension here, so a read of a git side finds nothing,
   * and the reply would say `not_in_git`, the wrong remedy. Until then, the tab
   * stands on each side's own file. It has `names`, so a window reload does not
   * keep it, as for any version.
   */
  async function versionsUntrusted(
    sides: Record<Side, TakenSide & { uri?: vscode.Uri }>,
    asked: AgentOptions,
    required: Partial<Record<Side, FailureReply>>,
  ): Promise<FirstRead<Opened>> {
    const failure = untrustedFolder();
    const { names, linked } = versionsNamed(sides);
    const paths: ComparisonPaths = {
      left: sides.left.uri?.fsPath ?? null,
      right: sides.right.uri?.fsPath ?? null,
      names,
      ...(linked ? { linked } : {}),
    };
    const tab = newComparisonTab(paths, asked);
    await report(failure, paths, tab, () => compareVersions(sides, asked, required, tab));
    return { failed: failure };
  }

  /**
   * The viewer's two custom editors, one provider: the default editor of a
   * binary table, and the entry under *Open With…* for a text table, which
   * still opens as text by default (ADR-0075). The editor VS Code makes is
   * handed on to a viewer's own tab in its place and closed (ADR-0038).
   *
   * Except a deleted file's changes, which source control opens as the version
   * git last held, alone: that is compared against nothing instead
   * (`changes.ts`), since there is no file on disk for a viewer to read.
   *
   * And except a side of a diff, which VS Code before 1.130 and Cursor ask a
   * `"default"` custom editor to draw (`diffSide`): no viewer opens, and the
   * two sides become a comparison (`diffSideDrawn`).
   */
  const viewerProvider: vscode.CustomReadonlyEditorProvider = {
    openCustomDocument: (uri) => ({ uri, dispose: () => {} }),
    resolveCustomEditor: async (document, panel) => {
      const { uri } = document;
      const diff = diffTabOf(uri, panel.viewColumn);
      if (diff) {
        panel.dispose();
        await diffSideDrawn(diff, uri);
        return;
      }
      const deleted = deletedFile(uri, existsSync(uri.fsPath));
      const opened = deleted
        ? compareVersions({
            left: { ...deleted.left, uri },
            right: { name: deleted.right, copied: false },
          })
        : viewFile(uri, panel.viewColumn ?? vscode.ViewColumn.Active);
      panel.dispose();
      await opened;
    },
  };

  /**
   * The diff tab that `uri` is one side of, in the group of `column`, or
   * nothing. The group's active tab is not always the tab that is resolved,
   * so each tab of the group is read, the active tab first.
   */
  function diffTabOf(
    uri: vscode.Uri,
    column: vscode.ViewColumn | undefined,
  ): vscode.Tab | undefined {
    const group = vscode.window.tabGroups.all.find((each) => each.viewColumn === column);
    if (!group) {
      return undefined;
    }
    const tabs = group.activeTab ? [group.activeTab, ...group.tabs] : group.tabs;
    return tabs.find((tab) => diffSide(uri, editorTab(tab)));
  }

  /** A tab as `diffSide` reads it, or nothing for a tab that is not a document's or a diff's. */
  function editorTab(tab: vscode.Tab): EditorTab | undefined {
    const { input } = tab;
    if (input === undefined) {
      return { kind: "unknown", label: tab.label };
    }
    if (input instanceof vscode.TabInputTextDiff) {
      return {
        kind: "diff",
        original: input.original,
        modified: input.modified,
      };
    }
    if (input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText) {
      return { kind: "file", uri: input.uri };
    }
    return undefined;
  }

  /**
   * The first side of each diff that a custom editor draws, until its second
   * side comes (`changes.ts`). A file on disk that waits alone for 3 seconds
   * opens in the viewer. Then a tab that is not a diff never leaves a file
   * unshown.
   */
  type DrawnSide = DiffSide & { uri: vscode.Uri; column: vscode.ViewColumn };
  const diffSides = new DiffSides<DrawnSide>(({ uri, column }) => {
    void viewFile(uri, column);
  }, 3000);

  /**
   * One side of a diff that a custom editor draws (`diffSide`).
   *
   * The second side that comes for a tab is the modified side. When
   * `takenDiff` takes the diff, the tab closes and a comparison opens, as for
   * VS Code's own diff (`takeDiff`).
   *
   * When it does not take the diff, the modified side opens in the viewer, as
   * before. An example is `"*.xlsx": "default"`: VS Code 1.140 and later then
   * use the custom editor for a binary diff. But when the first side waited
   * too long and opened in the viewer, no second viewer opens.
   */
  async function diffSideDrawn(tab: vscode.Tab, uri: vscode.Uri): Promise<void> {
    const column = tab.group.viewColumn;
    const { scheme, path, query } = uri;
    const paired = diffSides.drawn(`${column}\u0000${tab.label}`, {
      scheme,
      path,
      query,
      uri,
      column,
    });
    if (!paired || (await takeDiff(tab, paired.first.uri, uri))) {
      return;
    }
    if (!paired.shown) {
      await viewFile(uri, column);
    }
  }

  const viewerEditors = [VIEWER_TYPE, TEXT_TABLE_VIEWER_TYPE].map((viewType) =>
    vscode.window.registerCustomEditorProvider(viewType, viewerProvider, {
      supportsMultipleEditorsPerDocument: false,
    }),
  );

  /**
   * The tabs VS Code opens again after a window reload, each on what its page
   * held back (`restore.ts`, ADR-0063), and read as a tab just opened is. A
   * tab that held back nothing — a snapshot's, a copied version's, or one
   * from a build before this — is closed. A tab is read only once it is
   * shown, so a window that comes back with many tabs starts one engine.
   */
  const comparisonsRevived = vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
    deserializeWebviewPanel: async (panel, state) => {
      const record = kept(state);
      if (record?.kind === "comparison") {
        const paths = { left: record.left, right: record.right };
        const tab = ComparisonTab.revive(panel, assets(), paths, memory);
        held(tab);
        return void onScreen(panel).then(() => compareInto(tab, paths));
      }
      if (record?.kind === "newComparison") {
        const paths = { left: null, right: null };
        return choosing(ComparisonTab.revive(panel, assets(), paths, memory));
      }
      panel.dispose();
    },
  });
  const viewersRevived = vscode.window.registerWebviewPanelSerializer(VIEWER_PANEL_TYPE, {
    deserializeWebviewPanel: async (panel, state) => {
      const record = kept(state);
      if (record?.kind === "viewer") {
        const tab = ViewerTab.revive(panel, assets(), memory, record.path);
        viewerHeld(tab);
        return void onScreen(panel).then(() => viewInto(tab));
      }
      if (record?.kind === "newViewer") {
        return pointing(ViewerTab.revive(panel, assets(), memory, ""));
      }
      panel.dispose();
    },
  });

  /**
   * When `panel` is first on screen: now, or once it is brought forward. A tab
   * closed before it is shown never settles, so it never starts an engine.
   */
  function onScreen(panel: vscode.WebviewPanel): Promise<void> {
    if (panel.visible) {
      return Promise.resolve();
    }
    return new Promise((done) => {
      const watched = panel.onDidChangeViewState(() => {
        if (panel.visible) {
          watched.dispose();
          done();
        }
      });
    });
  }

  /**
   * A viewer on each file, each in its own tab, one opened after another.
   *
   * The explorer's own URIs are opened rather than paths turned back into URIs,
   * which would drop a remote workspace's scheme.
   */
  async function openViewers(uris: readonly vscode.Uri[]): Promise<void> {
    for (const uri of uris) {
      await viewFile(uri, vscode.ViewColumn.Active);
    }
  }

  /**
   * The highlighted items that are not folders.
   *
   * A partitioned dataset is a folder often named `x.parquet`, which the
   * extension alone would take for a file; the `when` clause's folder guard
   * sees only the item that was right-clicked.
   */
  async function notFolders(uris: readonly vscode.Uri[]): Promise<vscode.Uri[]> {
    const kinds = await Promise.all(
      uris.map((uri) =>
        Promise.resolve(vscode.workspace.fs.stat(uri)).then(
          (stat) => stat.type,
          () => vscode.FileType.Unknown,
        ),
      ),
    );
    return uris.filter((_, index) => !(kinds[index] & vscode.FileType.Directory));
  }

  /**
   * *Open with Captain Grid* in the explorer: a viewer per tabular file highlighted.
   *
   * Which of the selection gets a viewer, and when to ask first, is
   * `viewSelection`'s to say; it answers in paths, which are looked up here
   * for the URIs the explorer handed over.
   */
  const openViewer = vscode.commands.registerCommand(
    "captainGrid.openViewer",
    async (clicked: vscode.Uri | undefined, selection: vscode.Uri[] | undefined) => {
      const files = await notFolders(highlighted(clicked, selection));
      const byPath = new Map(files.map((uri) => [uri.fsPath, uri]));
      return viewSelection([...byPath.keys()], {
        confirm: async (question) =>
          (await vscode.window.showWarningMessage(question, { modal: true }, "Open")) === "Open",
        open: (paths) => openViewers(paths.map((path) => byPath.get(path)!)),
      });
    },
  );

  /**
   * The palette's route to a viewer: a tab with no file yet, under the id
   * *Open with Captain Grid…* had, so a keybinding on that opens one.
   */
  const pickViewer = vscode.commands.registerCommand("captainGrid.pickViewer", () => newViewer());

  const selectForCompare = vscode.commands.registerCommand(
    "captainGrid.selectForCompare",
    (uri: vscode.Uri) => {
      selected = uri;
      vscode.commands.executeCommand("setContext", "captainGrid.hasSelection", true);
    },
  );

  const compareWithSelected = vscode.commands.registerCommand(
    "captainGrid.compareWithSelected",
    (uri: vscode.Uri) => {
      if (!selected) {
        return;
      }
      return compare({ left: selected.fsPath, right: uri.fsPath });
    },
  );

  /**
   * The one-step route: compare the two files the explorer already holds.
   *
   * VS Code hands a context-menu command the file that was clicked and the
   * whole selection it belongs to, and the selection is the authoritative one
   * — the clicked file arrives second-hand as a list of one on the versions
   * that send no list at all. Which of the two becomes the left pane is
   * `pairSelection`'s to say (ADR-0027); what is left here is showing a
   * refusal, which is a sentence and not a choice.
   */
  const compareSelected = vscode.commands.registerCommand(
    "captainGrid.compareSelected",
    (clicked: vscode.Uri | undefined, selection: vscode.Uri[] | undefined) => {
      // The highlight, never `selected`: that is the *Select for Compare*
      // stash above, which this command must neither read nor write (ADR-0027), and shadowing its
      // name here is how a later edit would come to do one of them by accident.
      const pairing = pairSelection(highlighted(clicked, selection).map((uri) => uri.fsPath));
      if ("refused" in pairing) {
        void vscode.window.showInformationMessage(pairing.refused);
        return;
      }
      return compare(pairing.paired);
    },
  );

  /**
   * The palette's route to a comparison: a [[new comparison]], under the id
   * *Compare Two Files...* had, so a keybinding on that opens one.
   */
  const compareTwoFiles = vscode.commands.registerCommand("captainGrid.compareTwoFiles", () =>
    newComparison(),
  );

  /** Where a link's reply is written for the agent that sent it (`reply.ts`, ADR-0066). */
  const replies = join(context.globalStorageUri.fsPath, "replies");
  void sweepReplies(replies, Date.now());

  /**
   * The `captain-grid` command, on `PATH` in this host's terminals (ADR-0066).
   * The shim is written again at each start, because a new VS Code or Captain
   * Grid moves what it names. An uninstall takes the folder off `PATH`.
   */
  const commandFolder = join(context.globalStorageUri.fsPath, "bin");
  const bundle = join(vscode.env.appRoot, "..", "..");
  const shimWritten = installShim(
    commandFolder,
    {
      host: hostExecutable(
        process.platform,
        process.execPath,
        vscode.env.appRoot,
        process.platform === "darwin" && existsSync(join(bundle, "Info.plist"))
          ? readFileSync(join(bundle, "Info.plist"), "utf8")
          : undefined,
      ),
      script: context.asAbsolutePath(join("dist", "captain-grid.js")),
      cli: join(vscode.env.appRoot, "out", "cli.js"),
      replies,
      linkBase,
    },
    process.platform,
  );
  // The install below awaits it too, and says so if it failed.
  shimWritten.catch((failure: unknown) =>
    log.appendLine(`[captain-grid command] ${sentence(failure)}`),
  );
  context.environmentVariableCollection.description =
    "Puts the captain-grid command on PATH, so that an agent can open a Captain Grid tab.";
  context.environmentVariableCollection.prepend("PATH", `${commandFolder}${delimiter}`);

  const workspaceFolder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

  /**
   * *Add Agent Instructions*: the line about the command in each of the
   * workspace's `AGENTS.md` and `CLAUDE.md` (`agents-line.ts`). The user asked
   * for it, so it writes, then shows the line in each file, where the user can
   * undo it. A failed write does not undo the writes before it: a second run
   * adds only the line that is missing. The palette and the Install notice's
   * button both run it, so it gets the folder and its files when it runs.
   */
  const addAgentInstructions = async () => {
    const folder = workspaceFolder();
    if (folder === undefined) {
      return void vscode.window.showErrorMessage(NO_FOLDER);
    }
    const files = await agentsFiles(folder);
    // Captain Grid writes the files on disk, under an editor's changes that are
    // not saved, so it checks each file before it writes any, also an editor
    // that has the file open through a link.
    const dirty = await unsavedFile(
      files,
      vscode.workspace.textDocuments
        .filter((each) => each.isDirty && each.uri.scheme === "file")
        .map((each) => each.uri.fsPath),
    );
    if (dirty !== undefined) {
      return void vscode.window.showErrorMessage(agentsFileNotSaved(dirty));
    }
    const done: (AgentsLine & { file: string })[] = [];
    let failed: string | undefined;
    for (const file of files) {
      try {
        done.push({ file, ...(await addAgentsLine(file)) });
      } catch (failure) {
        failed = notAdded(file, sentence(failure));
        break;
      }
    }
    // `AGENTS.md` first, so the last file is the active tab. No preview tab,
    // since the next file would take its place.
    for (const { file, line } of done) {
      await vscode.window.showTextDocument(vscode.Uri.file(file), {
        selection: new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER),
        preview: false,
      });
    }
    if (failed !== undefined) {
      return void vscode.window.showErrorMessage(failed);
    }
    void vscode.window.showInformationMessage(agentsLineNotice(done));
  };
  const addAgentInstructionsCommand = vscode.commands.registerCommand(
    "captainGrid.addAgentInstructions",
    addAgentInstructions,
  );

  /**
   * *Install 'captain-grid' Command in PATH*: the command for a terminal
   * outside VS Code. It writes outside the extension, so it asks first.
   * Its notice has a button for the agents' line, since a terminal agent needs it.
   */
  const installCommandInPath = vscode.commands.registerCommand(
    "captainGrid.installCommand",
    async () => {
      const target = await installTarget(process.platform, process.env, homedir());
      const install = "Install";
      const chosen = await vscode.window.showInformationMessage(
        installQuestion(target),
        { modal: true },
        install,
      );
      if (chosen !== install) {
        return;
      }
      try {
        await shimWritten;
        await installCommand(
          target,
          join(commandFolder, shimName(process.platform)),
          process.platform,
        );
      } catch (failure) {
        return void vscode.window.showErrorMessage(notInstalled(target, sentence(failure)));
      }
      const folder = workspaceFolder();
      if (folder === undefined) {
        return void vscode.window.showInformationMessage(installed(target));
      }
      // The label names the files when the notice opens. A click gets them
      // again, since the folder can change while the notice is open.
      const add = addAgentsLineButton(await agentsFiles(folder));
      if ((await vscode.window.showInformationMessage(installed(target), add)) === add) {
        await addAgentInstructions();
      }
    },
  );

  /** The link that opens a tab of `asked`: the link a reply holds. */
  function tabLink(asked: Asked): string {
    return linkTo(linkBase, { asked, check: false });
  }

  /**
   * Open the tab an agent `asked` for, by link or by tool, and give back its
   * reply once its first read is there (`reply.ts`, ADR-0066).
   */
  function openAsked(asked: Asked): Promise<Reply> {
    if ("view" in asked) {
      return viewFile(vscode.Uri.file(asked.view), vscode.ViewColumn.Active, asked).then((first) =>
        viewed(tabLink(asked), first, asked),
      );
    }
    return asked.refs
      ? compareAtVersions(asked)
      : compare(asked.compare, asked).then((first) => compared(tabLink(asked), first, asked));
  }

  /**
   * A [[check]] of what an agent `asked` for (ADR-0066, amendment *a check
   * gets the reply and opens no tab*): the engine reads it with no tab, and
   * the reply is made as a tab's reply is. It opens as a tab does: the user's
   * last choice for the pair or the sheet, the agent's key and sheet over it,
   * and the rules and epsilon from the settings. A tab of the same file is
   * not used. Nothing that the user sees changes: no tab, no notice, no
   * [[recent path]], no watch, nothing to restore. A failure goes to the log
   * only. The engine releases the files when the first read is there, or when
   * `cancellation` stops the read (`checkWithin`, at `CHECK_WAIT`).
   */
  async function check(asked: Asked, cancellation: Cancellation): Promise<Reply> {
    const link = tabLink(asked);
    if ("view" in asked) {
      const { view: path, sheet } = asked;
      const titled = { kind: "viewer", title: basename(path) } as const;
      const first = await openReadAndClose(titled, cancellation, (watchers) =>
        viewers.open(path, watchers, {
          ...chosenSheets.recall(path),
          ...(sheet === undefined ? {} : { sheet }),
        }),
      );
      return viewed(link, first, asked);
    }
    if (asked.refs) {
      return checkVersions(asked, link, cancellation);
    }
    return compared(link, await checkedPair(asked.compare, asked, cancellation), asked);
  }

  /** The first read of a [[check]] of the pair `paths`, opened as a tab of it opens. */
  function checkedPair(
    paths: ComparisonPaths,
    asked: ComparisonAsked,
    cancellation: Cancellation,
  ): Promise<FirstRead<Opened>> {
    const titled = { kind: "comparison", title: pairLabel(paths) } as const;
    return openReadAndClose(titled, cancellation, (watchers) =>
      comparisons.open(
        paths,
        watchers,
        underSettings(askedOpening(pairs.opening(paths), asked), settings()),
      ),
    );
  }

  /**
   * A [[check]] of a comparison with a side at a git version: in a folder
   * that is not trusted, `untrusted_folder` at once, and git is not read.
   * Else each git side is read through the git extension into a temp copy,
   * as for a tab (`readVersions`), and the copy is removed when the check
   * ends, also when it fails. A side that git does not hold gives
   * `not_in_git`, as a tab call does. A failure goes to the log only.
   */
  async function checkVersions(
    asked: ComparisonAsked,
    link: string,
    cancellation: Cancellation,
  ): Promise<Reply> {
    if (!vscode.workspace.isTrusted) {
      return compared(link, { failed: untrustedFolder() }, asked);
    }
    const { sides, required } = versionSides(asked);
    const folder = snapshotFolder("captain-grid-changes-");
    try {
      const paths = await readVersions(sides, required, folder);
      return compared(link, await checkedPair(paths, asked, cancellation), asked);
    } catch (failure) {
      log.appendLine(`[check ${sides.left.name} ↔ ${sides.right.name}] ${sentence(failure)}`);
      return failure instanceof NothingThere
        ? failure.reply
        : compared(link, { failed: named(failure) }, asked);
    } finally {
      folder.remove();
    }
  }

  /**
   * Open an engine with no tab (`open`), take its first read, and close it:
   * the read of a [[check]]. The engine is counted in the engine memory item
   * as `titled` while it runs. `cancellation` stops the read, and the engine
   * then releases the files. A failure is written to the log only, and an
   * untrusted folder starts no engine (`onlyWhenTrusted`).
   */
  async function openReadAndClose<T extends Viewer | Comparison>(
    titled: Titled,
    cancellation: Cancellation,
    open: (watchers: ViewerWatchers) => Promise<T>,
  ): Promise<FirstRead<T["opened"]>> {
    try {
      const engine = await open({
        cancellation,
        started: (memory) => engineMemoryItem.held(titled, memory),
      });
      const read: T["opened"] = engine.opened;
      engine.close();
      return { read };
    } catch (failure) {
      const engineFailure = named(failure);
      log.appendLine(`[check ${titled.title}] ${engineFailure.code}: ${engineFailure.message}`);
      return { failed: engineFailure };
    } finally {
      engineMemoryItem.ended(titled);
    }
  }

  /**
   * Copilot's tools, `view`, `compare` and `compare_changes` (`tools.ts`,
   * ADR-0066). Each opens its tab as a link does, with no link and no reply
   * file, and gives back the reply as JSON, or a "reading" reply after
   * `WAIT`. Copilot asks the user before each call, naming the files, until
   * the user allows the tool.
   */
  const toolResult = (reply: Reply) =>
    new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(JSON.stringify(reply))]);
  const agentTools = TOOLS.map((tool) =>
    vscode.lm.registerTool<unknown>(toolName(tool), {
      prepareInvocation: ({ input }) => {
        const read = readToolInput(tool, input, workspaceFolder());
        if ("wrong" in read) {
          return undefined;
        }
        const { title, message, invocation } = confirmation(read, workspaceFolder());
        return {
          invocationMessage: invocation,
          confirmationMessages: { title, message },
        };
      },
      invoke: async ({ input }) => {
        const read = readToolInput(tool, input, workspaceFolder());
        if ("wrong" in read) {
          return toolResult(commandFailure("arguments", read.wrong));
        }
        return toolResult(
          read.check
            ? await checkWithin((cancellation) => check(read.asked, cancellation))
            : await withinWait(openAsked(read.asked), tabLink(read.asked)),
        );
      },
    }),
  );

  /**
   * An [[orphaned tab]]'s Reopen (ADR-0081): the tab it asks for, opened in
   * the orphaned tab's place, and the orphaned tab closed once a tab of the
   * same name is open. The orphaned tab is the one in front, where the user
   * pressed Reopen; when a tab of this host is in front, nothing is closed, so
   * a live tab of the same pair stays.
   */
  async function reopen(link: Extract<Link, { reopen?: true }>): Promise<void> {
    const orphan = orphanedTab();
    const opened = tabOpened(orphan?.label);
    // A new empty tab has no read to wait on, only its name; another tab
    // may not open at all, where the file's viewer is open already.
    let reply: Promise<unknown> = Promise.resolve();
    let replaced: Promise<unknown> = opened.done;
    if ("choosing" in link) {
      (link.choosing === "compare" ? newComparison : newViewer)();
    } else {
      reply = openAsked(link.asked);
      replaced = Promise.race([opened.done, reply.catch(() => undefined)]);
    }
    if (orphan !== undefined) {
      await replaced;
    }
    opened.dispose();
    // shortcut: the new tab is found by its name, so a tab of the same name
    // that another link opens meanwhile counts as it too; upgrade when VS Code
    // gives a webview tab an identity that the link can name.
    const open = vscode.window.tabGroups.all
      .flatMap((group) => group.tabs)
      .some((tab) => tab !== orphan && tab.label === orphan?.label);
    if (orphan !== undefined && open) {
      log.appendLine(
        `[${orphan.label}] A tab was orphaned: its extension host had stopped. Reopen replaced it.`,
      );
      await Promise.resolve(vscode.window.tabGroups.close(orphan)).catch(() => undefined);
    }
    await reply;
  }

  /**
   * The tab in front when it is an [[orphaned tab]]: a Captain Grid tab that
   * this host does not hold, since its host was another.
   *
   * shortcut: the link does not name the tab to close, so the host takes the
   * tab in front; if the user brings another tab to the front before VS Code
   * gives the link to the host, nothing is closed. Upgrade when VS Code gives
   * a webview tab an identity that the page can put in its link.
   */
  function orphanedTab(): vscode.Tab | undefined {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    const input = tab?.input;
    const ours =
      input instanceof vscode.TabInputWebview &&
      [VIEW_TYPE, VIEWER_PANEL_TYPE].some((type) => input.viewType.endsWith(type));
    const held = [...tabs, ...viewerTabs].some((live) => live.active);
    return ours && !held ? tab : undefined;
  }

  /** When a tab named `label` opens; never, for no label. */
  function tabOpened(label: string | undefined): { done: Promise<void>; dispose(): void } {
    let listening: vscode.Disposable | undefined;
    const done = new Promise<void>((resolve) => {
      listening = vscode.window.tabGroups.onDidChangeTabs(({ opened }) => {
        if (label !== undefined && opened.some((tab) => tab.label === label)) {
          resolve();
        }
      });
    });
    return { done, dispose: () => listening?.dispose() };
  }

  /**
   * A `vscode://` link naming the files up front; `links.ts` reads it. With a
   * `reply` id, the tab's first read is written as its reply once it is there.
   * A [[check]] (`tab=false`) writes the reply and opens no tab.
   */
  const linkHandler = vscode.window.registerUriHandler({
    handleUri: async (uri) => {
      const link = readLink(uri.path, uri.query);
      if ("refused" in link) {
        void vscode.window.showInformationMessage(link.refused);
        return;
      }
      if (link.reopen) {
        return reopen(link);
      }
      const { asked } = link;
      const reply = link.check
        ? checkWithin((cancellation) => check(asked, cancellation))
        : openAsked(asked);
      if (link.reply === undefined) {
        await reply;
        return;
      }
      await sweepReplies(replies, Date.now());
      await writeReply(replies, link.reply, await reply).catch((failure: unknown) =>
        log.appendLine(`[reply ${link.reply}] ${sentence(failure)}`),
      );
    },
  });

  /**
   * The difference cursor, as two commands the user's keyboard reaches.
   *
   * A webview sees a keybinding only as a command the host is asked to run, so
   * this is where a keypress becomes one — the `when` clause in `package.json`
   * limits it to a comparison tab, and this finds which one that was. Which
   * difference the direction means is the view's question, because only the
   * view knows where the user is and under which lens.
   */
  function moveCursor(direction: Direction): void {
    for (const tab of tabs) {
      if (tab.active) {
        return tab.moveCursor(direction);
      }
    }
  }

  /**
   * Turn the cursor's commands on by which ways the cursor can go.
   *
   * One pair of commands for the window, so they say what the tab in front can
   * do; each comparison tab calls this as it comes to the front and whenever
   * its view says the answer changed. On the Rows page, off rather than
   * wrapping at either end (ADR-0012); on the Columns page, both on where a
   * column differs, as the arrows go round there (ADR-0109). The same in the
   * palette and on Alt+F5, since each is the same command's `enablement`
   * (ADR-0093). The arrows are the tab's own, in its bar (ADR-0069).
   */
  function showWays(ways: Ways): void {
    void vscode.commands.executeCommand(
      "setContext",
      "captainGrid.hasPreviousDifference",
      ways.previous,
    );
    void vscode.commands.executeCommand("setContext", "captainGrid.hasNextDifference", ways.next);
  }

  /**
   * Light *Swap Sides* in the palette by whether the tab in front can
   * exchange its sides (ADR-0067). The command's `enablement` reads this key,
   * so the palette entry is off when the tab's own button is (ADR-0070).
   */
  function showExchange(canExchange: boolean): void {
    void vscode.commands.executeCommand("setContext", "captainGrid.canExchange", canExchange);
  }

  const nextDifference = vscode.commands.registerCommand("captainGrid.nextDifference", () =>
    moveCursor("next"),
  );

  const previousDifference = vscode.commands.registerCommand("captainGrid.previousDifference", () =>
    moveCursor("previous"),
  );

  // *Swap Sides*, from the palette: the tab in front
  // compares its two tables again the other way round (ADR-0067).
  const exchangeSides = vscode.commands.registerCommand("captainGrid.exchangeSides", () =>
    [...tabs].find((tab) => tab.active)?.exchange(),
  );

  /**
   * The staged profile's commands, relayed to the tab the user is in.
   *
   * The view binds its own keys for these, since a webview hears a keypress
   * before VS Code does; these are the same three for the palette, so the apply
   * is reachable by name as well as by key (ADR-0013).
   */
  function stage(action: StageAction): void {
    for (const tab of tabs) {
      if (tab.active) {
        return tab.stage(action);
      }
    }
  }

  const applyProfile = vscode.commands.registerCommand("captainGrid.applyProfile", () =>
    stage("apply"),
  );
  const revertProfile = vscode.commands.registerCommand("captainGrid.revertProfile", () =>
    stage("revert"),
  );
  const cancelApply = vscode.commands.registerCommand("captainGrid.cancelApply", () =>
    stage("cancel"),
  );

  // The *Use selected row* of *Read as*, by name, in a comparison or a viewer
  // tab: relayed to the one in front, whose view knows the row (ADR-0064).
  const useSelectedRow = vscode.commands.registerCommand("captainGrid.useSelectedRow", () =>
    tabInFront()?.useSelectedRow(),
  );

  // The grid's context menu, in a comparison or a viewer tab: relayed to the
  // one in front, whose view knows what was right-clicked (ADR-0068).
  const gridMenu = (item: GridMenuItem) => () => tabInFront()?.gridMenu(item);
  const showFullValue = vscode.commands.registerCommand(
    "captainGrid.showFullValue",
    gridMenu("showFullValue"),
  );
  const copySelection = vscode.commands.registerCommand(
    "captainGrid.copySelection",
    gridMenu("copySelection"),
  );
  const copyRow = vscode.commands.registerCommand("captainGrid.copyRow", gridMenu("copyRow"));

  // The help panel of the tab in front, from the title bar's ? or the palette (ADR-0072).
  const help = vscode.commands.registerCommand("captainGrid.help", () => tabInFront()?.help());

  // The Save as panel of the tab in front, from its key or the palette (ADR-0093).
  const saveShownRows = vscode.commands.registerCommand("captainGrid.saveShownRows", () =>
    tabInFront()?.saveAs(),
  );

  // The page of the tab in front: the other page, from its key or the palette
  // (ADR-0093), or Rows or Columns, from a key the user binds.
  const switchPage = vscode.commands.registerCommand("captainGrid.switchPage", () =>
    tabInFront()?.showPage("other"),
  );
  const showColumns = vscode.commands.registerCommand("captainGrid.showColumns", () =>
    tabInFront()?.showPage("columns"),
  );
  const showRows = vscode.commands.registerCommand("captainGrid.showRows", () =>
    tabInFront()?.showPage("rows"),
  );

  // The filter box of the tab in front, from its key or the palette (ADR-0093).
  const focusFilter = vscode.commands.registerCommand("captainGrid.focusFilter", () =>
    tabInFront()?.focusFilter(),
  );
  // *Clear Filter*: what the filter bar's × does, from a key or the palette.
  const clearFilter = vscode.commands.registerCommand("captainGrid.clearFilter", () =>
    tabInFront()?.clearFilter(),
  );
  // *Next Match* and *Previous Match*: the filter bar's chevrons, from F3,
  // Shift+F3 or the palette (ADR-0113).
  const nextMatch = vscode.commands.registerCommand("captainGrid.nextMatch", () =>
    tabInFront()?.stepMatch("next"),
  );
  const previousMatch = vscode.commands.registerCommand("captainGrid.previousMatch", () =>
    tabInFront()?.stepMatch("previous"),
  );

  // Go to column of the tab in front, from its key or the palette (ADR-0093).
  const goToColumn = vscode.commands.registerCommand("captainGrid.goToColumn", () =>
    tabInFront()?.goToColumn(),
  );

  // Read as of the tab in front, from its key or the palette (ADR-0093).
  const readAs = vscode.commands.registerCommand("captainGrid.readAs", () =>
    tabInFront()?.readAs(),
  );

  // The refresh of the tab in front, from its key or the palette (ADR-0093).
  const refresh = vscode.commands.registerCommand("captainGrid.refresh", () =>
    tabInFront()?.refresh(),
  );

  // The viewer's text table in VS Code's text editor, in the viewer's group,
  // from the title bar (ADR-0076). The "default" editor, so that a setting
  // that names Captain Grid for the file does not open a viewer again.
  const openAsText = vscode.commands.registerCommand("captainGrid.openAsText", async () => {
    const front = viewerInFront();
    if (front?.textFile === undefined) {
      return;
    }
    await vscode.commands.executeCommand(
      "vscode.openWith",
      vscode.Uri.file(front.textFile),
      "default",
      front.column,
    );
  });

  // Every setting Captain Grid has, in VS Code's own editor, filtered to them.
  const openSettings = vscode.commands.registerCommand("captainGrid.openSettings", () =>
    vscode.commands.executeCommand("workbench.action.openSettings", `@ext:${context.extension.id}`),
  );

  // A setting changed is every open comparison compared again under it: the
  // rules and epsilon are how the user compares, so no tab keeps the old ones.
  // The row numbers are how a grid is drawn, so every open tab redraws under
  // them and none reads again (the output viewers follow in `notebook-outputs.ts`).
  const settingsChanged = vscode.workspace.onDidChangeConfiguration((change) => {
    if (change.affectsConfiguration("captainGrid.showEngineMemory")) {
      const on = showEngineMemory();
      engineMemoryItem.settingChanged(on);
      if (!on) {
        // A wait's clock line says no number from now.
        for (const tab of [...tabs, ...viewerTabs]) {
          tab.engineMemory(undefined);
        }
      }
    }
    if (change.affectsConfiguration("captainGrid")) {
      for (const tab of tabs) {
        tab.reapplySettings();
      }
    }
    if (
      change.affectsConfiguration("captainGrid.rowNumbers") ||
      change.affectsConfiguration("captainGrid.firstRowNumber")
    ) {
      for (const tab of [...tabs, ...viewerTabs]) {
        tab.renumber();
      }
    }
  });

  const showLog = vscode.commands.registerCommand("captainGrid.showEngineLog", () =>
    log.show(true),
  );

  /** What the setup status-bar item's click runs: not in the palette, as there is no setup to show most of the time. */
  const showSetup = vscode.commands.registerCommand("captainGrid.showSetup", () =>
    showSetupTab(false),
  );

  const buildEnvironmentCommand = vscode.commands.registerCommand(
    "captainGrid.buildEnvironment",
    buildManagedEnvironment,
  );

  context.subscriptions.push(
    log,
    vscode.workspace.onDidGrantWorkspaceTrust(() => trustWaits.openAgain()),
    // Every engine still running goes when the window does, whatever route it
    // was started by. One process per comparison is only a memory guarantee if
    // nothing outlives the thing it belongs to.
    new vscode.Disposable(() => {
      for (const tab of [...tabs]) {
        tab.dispose();
      }
      for (const tab of [...viewerTabs]) {
        tab.dispose();
      }
      comparisons.dispose();
      viewers.dispose();
      // After the engines, which were reading from it.
      cache?.dispose();
      selectedSnapshot?.folder.remove();
      for (const snapshots of comparedSnapshots.values()) {
        snapshots.folder.remove();
      }
      for (const copies of copiedChanges.values()) {
        copies.remove();
      }
      for (const frames of comparedFrames.values()) {
        frames.remove();
      }
    }),
    ...viewerEditors,
    diffSides,
    comparisonsRevived,
    viewersRevived,
    changesTaken,
    openViewer,
    pickViewer,
    snapshotViewer,
    installCommandInPath,
    addAgentInstructionsCommand,
    // A notebook's DataFrame opens as a breakpoint's does, in its kernel.
    notebooks,
    notebookOutputs,
    { dispose: () => rmSync(probe, { recursive: true, force: true }) },
    { dispose: () => selectedSnapshot?.ended.dispose() },
    selectVariableForCompare,
    compareWithSelectedVariable,
    selectForCompare,
    compareWithSelected,
    compareSelected,
    compareTwoFiles,
    linkHandler,
    ...agentTools,
    nextDifference,
    previousDifference,
    exchangeSides,
    applyProfile,
    revertProfile,
    cancelApply,
    useSelectedRow,
    showFullValue,
    copySelection,
    copyRow,
    help,
    saveShownRows,
    switchPage,
    showColumns,
    showRows,
    focusFilter,
    clearFilter,
    nextMatch,
    previousMatch,
    goToColumn,
    readAs,
    refresh,
    openAsText,
    openSettings,
    settingsChanged,
    showLog,
    showSetup,
    buildEnvironmentCommand,
    showSetupStatus(),
    engineMemoryStatus,
    { dispose: () => setupTab?.dispose() },
  );

  // Setup starts as Captain Grid starts, with no click, when the environment
  // is `absent` or `stale` (ADR-0080): the provisioner finds a `current` one
  // and does nothing. A file opened while it runs joins it. An `absent` one is
  // a fresh install, or a setup that did not end before, and opens the setup
  // tab; an update does not.
  void inspect()
    .then((found) => {
      if (found.state === "absent") {
        showSetupTab(true);
      }
    })
    .catch((failure: unknown) => {
      log.appendLine(`Captain Grid could not look at its environment: ${sentence(failure)}`);
    })
    .finally(startSetup);

  /** Start setup, or join the one that runs; nothing when the environment is current. */
  function startSetup(): void {
    void provisioner.interpreter().catch((failure: unknown) => {
      log.appendLine(`Captain Grid could not start setup: ${sentence(failure)}`);
    });
  }

  /**
   * Open the [[setup tab]], or bring it to the front if it is open: there is
   * never a second one. With `preserveFocus`, the focus stays where it is.
   */
  function showSetupTab(preserveFocus: boolean): void {
    if (setupTab) {
      return setupTab.reveal(preserveFocus);
    }
    const opened = new SetupTab(assets(), setup, setupButtons.press, preserveFocus);
    setupTab = opened;
    opened.onClose(() => {
      if (setupTab === opened) {
        setupTab = undefined;
      }
    });
  }

  /**
   * Close the setup tab, if it is open, when a viewer or comparison tab opens
   * after the current setup ended in Ready: the setup tab has done its work.
   * A tab opened before Ready leaves it open, so the user sees Ready.
   */
  function closeSetupTabAfterReady(): void {
    if (setup.current?.ended?.state === "ready") {
      setupTab?.dispose();
    }
  }

  /**
   * The status-bar item, there while setup runs, a fresh install's or an
   * update's, with the current step in its tooltip, and gone when it ends
   * (ADR-0080). A click opens the setup tab.
   */
  function showSetupStatus(): vscode.Disposable {
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    item.name = "Captain Grid Setup";
    item.command = "captainGrid.showSetup";
    const unsubscribe = setup.subscribe((progress) => {
      const status = setupStatus(progress);
      if (!status) {
        return item.hide();
      }
      item.text = status.text;
      item.tooltip = status.tooltip;
      item.show();
    });
    return {
      dispose: () => {
        unsubscribe();
        item.dispose();
      },
    };
  }
}

export function deactivate() {}

/**
 * What the explorer has highlighted, handed to a context-menu command.
 *
 * VS Code hands over the file that was clicked and the whole selection it
 * belongs to, and the selection is the authoritative one — the clicked file
 * arrives on its own only on versions that send no list at all.
 */
function highlighted(clicked: vscode.Uri | undefined, selection: vscode.Uri[] | undefined) {
  return selection ?? (clicked ? [clicked] : []);
}

/**
 * The debug session a Variables pane's click came from — `sessionId`, or the
 * one in focus — as the origin of snapshots: whatever frame of it is paused
 * when one is taken, and ended when the session terminates.
 */
function debugOrigin(clickedSessionId?: string): SnapshotOrigin {
  const sessionId = clickedSessionId ?? vscode.debug.activeStackItem?.session.id;
  return {
    session: async () => focusedSession(sessionId),
    onEnded: (listener) =>
      vscode.debug.onDidTerminateDebugSession((session) => {
        if (session.id === sessionId) {
          listener();
        }
      }),
  };
}

/**
 * What a snapshot is taken in: the frame the debugger has in focus, which
 * refuses when none is paused.
 *
 * Only in `sessionId` when one is named — the session whose Variables pane was
 * clicked — so a variable is never evaluated in another program being debugged.
 */
function focusedSession(sessionId?: string): SnapshotSession {
  const focused = vscode.debug.activeStackItem;
  if (
    !(focused instanceof vscode.DebugStackFrame) ||
    (sessionId !== undefined && focused.session.id !== sessionId)
  ) {
    return pausedSession(undefined);
  }
  return pausedSession({
    session: focused.session,
    threadId: focused.threadId,
    frameId: focused.frameId,
  });
}

/** Where one tab's snapshots or copies are written: a temp folder of its own, at `path`. */
type SnapshotFolder = { path: string; next(): string; remove(): void };

/** A snapshot taken, and the folder that holds it until whatever reads it is done. */
type Held = { taken: Snapshot; folder: SnapshotFolder };

/** A variable a snapshot was taken of, and where it was taken, to take it again. */
type SnapshotOf = { variable: Variable; origin: SnapshotOrigin };

/** A comparison of two snapshots: the folder that holds them, and what each side was taken of. */
type ComparedSnapshots = { folder: SnapshotFolder } & Record<Side, SnapshotOf>;

/**
 * A temp folder for one snapshot tab, handing out a fresh file name per snapshot.
 *
 * Made by the extension and written by the session's Python, which is on this
 * machine: a local debugpy, or a local kernel (a remote one is refused).
 */
function snapshotFolder(prefix = "captain-grid-snapshot-"): SnapshotFolder {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  let taken = 0;
  return {
    path: folder,
    next: () => join(folder, `${++taken}.parquet`),
    remove: () => rmSync(folder, { recursive: true, force: true }),
  };
}

/**
 * Watch the file at `path`, and be told each time it is written.
 *
 * Deleted and created as well as changed: a pipeline that writes over its own
 * output does it by replacing the file, and a view of a file that has been
 * deleted is as stale as one of a file that was edited. An event that wrote
 * nothing — Windows tells of a file being read — is dropped by `Writes`.
 */
function watchWrites(path: string, written: () => void): vscode.Disposable {
  const watcher = vscode.workspace.createFileSystemWatcher(
    // The directory and the file name rather than the path, which is what
    // lets a file outside the workspace be watched at all.
    new vscode.RelativePattern(vscode.Uri.joinPath(vscode.Uri.file(path), ".."), basename(path)),
  );
  // A file that cannot be stat'd yet is watched from nothing: its first event
  // then counts as a write, which is what every event did before `Writes`.
  const writes = new Writes(stampOf(path) ?? undefined);
  const moved = (): void => {
    const now = stampOf(path);
    // Held open by something else, a virus scanner most often: nothing is
    // known of it, and the next event asks again.
    if (now === null) {
      return;
    }
    if (writes.landed(now)) {
      written();
    }
  };
  watcher.onDidChange(moved);
  watcher.onDidCreate(moved);
  watcher.onDidDelete(moved);
  return watcher;
}

/** What is at `path` on disk, as the swap decision asks it (`swap.ts`). */
function onDisk(path: string): OnDisk {
  try {
    const held = statSync(path, { throwIfNoEntry: false });
    return held === undefined ? "missing" : held.isDirectory() ? "folder" : "file";
  } catch {
    return "missing";
  }
}

/** The last segment of a path, whichever separator the platform wrote it with. */
function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** A side an agent asked git for that git holds nothing at, with the agent's failure that says so. */
class NothingThere extends Error {
  readonly reply: FailureReply;

  constructor(reply: FailureReply) {
    super(reply.error.message);
    this.reply = reply;
  }
}
