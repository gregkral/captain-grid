/**
 * The swap decision: one side of a comparison pointed at another file.
 *
 * The user types or pastes a path into a [[pane]]'s path field and presses
 * Enter, and that side is read at once rather than staged (ADR-0055). What
 * that comes to is decided here: the new pair and the [[comparison profile]] it
 * starts with, or nothing to do, or a refusal in words to show under the field.
 *
 * A relative path is found from the folder of that side's current file, so the
 * next version beside it is just its name. A pair compared before starts with
 * the profile remembered for it. One never compared carries the [[column
 * role]]s in force across, since swapping a file is most often swapping in the
 * next version of it and a key the user chose should not be chosen twice —
 * except a key the engine proposed, which was a guess about the old files and
 * is proposed again for the new ones (ADR-0013). A carried role naming a column
 * the new layout lacks is dropped by the engine as a remembered one is, and one
 * the old layout lacked is carried all the same, as an apply remembers it. How
 * the swapped side was read is not carried: a sheet or a delimiter was picked
 * for the file that is gone. Nothing is remembered for the new pair until an
 * apply lands.
 *
 * A side's browse button asks for a file in VS Code's dialog instead, which
 * opens where that side's file is; the file picked is pointed at as a typed
 * path is, so these rules are its rules too.
 *
 * A [[new comparison]] chooses its sides the same way before it has a pair:
 * refused in the same words, a relative path in an empty side found from the
 * first workspace folder, and nothing read until both sides are chosen.
 *
 * A [[viewer]]'s path is pointed elsewhere by the same rules (`pointViewer`,
 * ADR-0061), as one pane: found beside its file, or from the first workspace
 * folder while a viewer opened from the palette has none, and refused in the
 * same words. It carries nothing to the new file, so there is no profile to
 * decide.
 *
 * A [[sheet tabs|sheet tab]] pressed is decided here too (`switchSheet`): another
 * sheet is another table, read at once as another file is (ADR-0032's
 * 2026-10-03 amendment), so it is a swap with the path unchanged. It starts
 * with what was kept for that pair of sheets, or with nothing, so the engine
 * proposes a key; nothing of the old sheet comes across.
 *
 * Swap Sides is decided here too (`exchange`): the [[exchange]] of the two
 * sides (ADR-0067). It is not a swap, since no side is pointed at another file:
 * each side takes what is its own to the other side.
 *
 * Nothing here imports `vscode` or reads the disk: what is at a path, what is
 * remembered for a pair and where home is are handed in, so the rules can be
 * asked about without either.
 */
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { exchanged, exchangedProfile } from "./engine/comparison.ts";
import type {
  ComparisonPaths,
  DroppedRoles,
  Files,
  Profile,
  Remembered,
  Unowned,
} from "./engine/comparison.ts";
import { sheetsRead, type Sheets } from "./memory.ts";
import { TABULAR, tabular } from "./selection.ts";
import type { Side } from "./stale.ts";
import type { Widths } from "./view/geometry.ts";
import { remembered, rememberedProfile } from "./view/profile.ts";

/** What is at a path on disk. */
export type OnDisk = "file" | "folder" | "missing";

/** A side pointed at a typed path, and what the decision is told about the world. */
export type Pointing = {
  /** The pair in force. */
  paths: ComparisonPaths;
  side: Side;
  /** What the user typed or pasted, as typed. */
  text: string;
  /** The profile the comparison on screen is under, which a new pair carries. */
  inForce: Profile;
  /** The roles the layout on screen could not place, which are carried too. */
  dropped: DroppedRoles;
  onDisk: (path: string) => OnDisk;
  /** What the host opens a pair under, or nothing for a pair it has kept nothing of. */
  remembered: (paths: ComparisonPaths) => Remembered | Unowned | undefined;
  /** What `~` stands for. */
  home: string;
};

/** What pointing a side at a path comes to. */
export type Pointed =
  /** Nothing to read: the field was emptied, or names the file already there. */
  | { kind: "kept" }
  /** Not a file that can be compared, in words for under the field. */
  | { kind: "refused"; reason: string }
  /**
   * The pair to read in place of the one in force, and the profile it opens
   * under: the one remembered for it, or the one in force carried across.
   */
  | { kind: "swapped"; paths: ComparisonPaths; profile: Remembered | Unowned };

/**
 * Whether a side is a file on disk the user can point elsewhere.
 *
 * Not a side with no file (a deleted file's), and neither side of a pair
 * named for where it was taken rather than by its file: a [[snapshot]] is a
 * temp parquet standing for a variable, and *Open Changes* names both its
 * sides, one of them a revision copied out of git.
 */
export function swappable(paths: ComparisonPaths, side: Side): boolean {
  if (paths[side] === null) {
    return false;
  }
  return paths.snapshots ? !paths.snapshots[side] : paths.names === undefined;
}

/** The open dialog a side's browse button asks for: VS Code's options, less where it starts. */
export type Browsing = {
  /** The folder of that side's file, so its neighbours are one click away. */
  from: string;
  canSelectMany: false;
  /** What the file is for: which side, or a viewer. */
  title: string;
  filters: Record<string, string[]>;
};

/**
 * The dialog a side's browse button opens, or none for a side that cannot be
 * pointed elsewhere. What is picked in it is pointed at as a typed path is,
 * so it is refused in the same words; the dialog offers every file after the
 * ones Captain Grid reads for that reason, rather than hiding a file without one.
 */
export function browsing(paths: ComparisonPaths, side: Side): Browsing | undefined {
  const current = paths[side];
  if (current === null || !swappable(paths, side)) {
    return undefined;
  }
  return dialog(dirname(current), `Compare on the ${side}`);
}

/**
 * A pane's browse dialog, starting in `from`, titled for what it is for. It
 * offers the files Captain Grid reads, then every file, so one it does not
 * read is refused in words rather than hidden.
 */
function dialog(from: string, title: string): Browsing {
  return {
    from,
    canSelectMany: false,
    title,
    filters: {
      "Tabular files": TABULAR.map((extension) => extension.slice(1)),
      "All files": ["*"],
    },
  };
}

/**
 * What pointing a side at a typed path comes to: the new pair and what it
 * starts with, nothing to do, or why not.
 */
export function swap(pointing: Pointing): Pointed {
  const { paths, side } = pointing;
  const current = paths[side];
  if (current === null || !swappable(paths, side)) {
    return {
      kind: "refused",
      reason: "This side is not a file on disk, so it cannot be pointed at another.",
    };
  }
  const typed = unquoted(pointing.text.trim());
  if (typed === "") {
    return { kind: "kept" };
  }
  const path = located(typed, dirname(current), pointing.home);
  if (path === current) {
    return { kind: "kept" };
  }
  const reason = refusal(path, pointing.onDisk);
  if (reason !== undefined) {
    return { kind: "refused", reason };
  }
  const next = { ...paths, [side]: path };
  const profile = pointing.remembered(next) ?? carried(pointing);
  return { kind: "swapped", paths: next, profile };
}

/** A side pressed to another of its workbook's sheets, and what the decision is told. */
export type Switching = {
  /** The profile the comparison on screen is under. */
  inForce: Profile;
  /** What each file offered and how it was read. */
  files: Files;
  side: Side;
  /** The sheet whose tab was pressed. */
  sheet: string;
  /** What the host keeps for a pair of sheets of these files, as it keeps it: anything, or nothing. */
  remembered: (sheets: Sheets) => unknown;
};

/** What pressing a sheet's tab comes to. */
export type Switched =
  /** Nothing to read: the sheet on screen, or one the workbook does not have. */
  | { kind: "kept" }
  /** The profile to read the pair again under, with the side on the sheet pressed. */
  | { kind: "switched"; profile: Remembered | Unowned };

/**
 * What pressing a side's sheet tab comes to: the profile the pair is read
 * again under, or nothing to read.
 *
 * The side's [[source]] names the sheet and keeps the rest of itself, and the
 * other side is read as it is, so only the side pressed is converted (ADR-0020).
 * The pair of sheets is asked for by what each side is on — a remembered sheet
 * that has gone being what its side is still on, until another tab is pressed
 * — and takes the profile kept for it, or none: no roles and no word on whose
 * the key is, so the engine proposes one. The spine is the engine's own, which
 * nothing in the tab sets, rather than the old sheets'.
 */
export function switchSheet(switching: Switching): Switched {
  const { inForce, files, side, sheet } = switching;
  const described = files[side];
  if (
    described.format !== "xlsx" ||
    !described.sheets.includes(sheet) ||
    described.sheet === sheet
  ) {
    return { kind: "kept" };
  }
  const sources = { ...inForce, [side]: { ...inForce[side], sheet } };
  const { left, right } = sources;
  const kept = rememberedProfile(switching.remembered({ ...sheetsRead(files), [side]: sheet }));
  if (kept !== undefined) {
    return { kind: "switched", profile: { ...kept, left, right } };
  }
  return {
    kind: "switched",
    profile: { key: [], ignored: [], rules: inForce.rules, spine: "left", left, right },
  };
}

/** What a comparison tab holds of its pair as it [[exchange]]s the sides, or holds after. */
export type Exchanging = {
  /** Each side's path, and the title it goes by where it is not a file of its own. */
  paths: ComparisonPaths;
  /**
   * The profile in force, with each side's [[source]] and so its sheet. After,
   * it is what the new order remembers.
   */
  applied: Profile;
  /** The [[column width]]s the user set, by column key. */
  widths: Widths;
  /** The share of the room the left pane has at the [[pane divider]]. */
  split: number;
};

/**
 * The result of Swap Sides (ADR-0067): each side's path or title, and with it
 * whether it can be pointed at another file, its [[source]] and its sheet, on
 * the other side. The roles stay, and whose the key is stays with them: the
 * columns are the same. That profile is the one the new order remembers, in
 * place of a record it had, so the user's roles do not change. The widths
 * stay, since they are by column and not by side. Each file keeps its share
 * of the room, so the left pane gets what the right one had.
 */
export function exchange(exchanging: Exchanging): Exchanging {
  return {
    paths: exchanged(exchanging.paths),
    applied: exchangedProfile(exchanging.applied),
    widths: exchanging.widths,
    split: 1 - exchanging.split,
  };
}

/** The files a [[new comparison]]'s sides hold so far: none, one or both. */
export type Chosen = Partial<Record<Side, string>>;

/** A side of a new comparison pointed at a typed path, and what the decision is told. */
export type Choosing = {
  chosen: Chosen;
  side: Side;
  /** What the user typed or pasted, as typed. */
  text: string;
  onDisk: (path: string) => OnDisk;
  /** The first workspace folder, which a relative path in an empty side is found from. */
  workspace: string | undefined;
  /** What `~` stands for. */
  home: string;
};

/** What choosing a side of a new comparison comes to. */
export type Chose =
  /** Nothing chosen: the field was emptied, or names the file already there. */
  | { kind: "kept" }
  /** Not a file that can be compared, in words for under the field. */
  | { kind: "refused"; reason: string }
  /** What the sides hold now. */
  | { kind: "chosen"; chosen: Chosen };

/**
 * What pointing a side of a [[new comparison]] at a typed path comes to.
 *
 * Refused in a swap's words, and nothing is read here: the comparison opens
 * once both sides are chosen (`paired`). A relative path in an empty side has
 * no file to be found beside, so it is found from the first workspace folder;
 * once the side holds a file it is found beside that, as a swap's is. An empty
 * field keeps the side as it was, so a side once filled stays filled.
 */
export function choose(choosing: Choosing): Chose {
  const { chosen, side } = choosing;
  const decided = pointViewer({ ...choosing, current: chosen[side] });
  return decided.kind === "chosen"
    ? { kind: "chosen", chosen: { ...chosen, [side]: decided.path } }
    : decided;
}

/** A new comparison's pair, once both sides are chosen; nothing until then. */
export function paired(chosen: Chosen): ComparisonPaths | undefined {
  const { left, right } = chosen;
  return left === undefined || right === undefined ? undefined : { left, right };
}

/**
 * The dialog a new comparison's browse button opens: a swap's, starting in the
 * folder of the side's file once it has one, and before that in the first
 * workspace folder, or at home with none open.
 */
export function browsingNew(
  chosen: Chosen,
  side: Side,
  workspace: string | undefined,
  home: string,
): Browsing {
  return dialog(from(chosen[side], workspace, home), `Compare on the ${side}`);
}

/** A [[viewer]] pointed at a typed path, and what the decision is told. */
export type Viewing = {
  /** The file on screen, or none in a viewer opened from the palette with none chosen yet. */
  current: string | undefined;
  /** What the user typed or pasted, as typed. */
  text: string;
  onDisk: (path: string) => OnDisk;
  /** The first workspace folder, which a relative path is found from while there is no file. */
  workspace: string | undefined;
  /** What `~` stands for. */
  home: string;
};

/** What pointing a viewer at a typed path comes to. */
export type Viewed =
  /** Nothing to read: the field was emptied, or names the file already there. */
  | { kind: "kept" }
  /** Not a file that can be viewed, in words for under the field. */
  | { kind: "refused"; reason: string }
  /** The file to read in place of the one on screen, or as the first. */
  | { kind: "chosen"; path: string };

/**
 * What pointing a [[viewer]]'s path field at a typed path comes to: a side of
 * a new comparison's rules, since a viewer is one pane. A relative path is
 * found beside the file on screen, or from the first workspace folder while
 * there is none; it is refused in a swap's words; and an empty field keeps
 * what is there. Nothing comes across from the file it replaces, so there is
 * no profile to decide.
 */
export function pointViewer(viewing: Viewing): Viewed {
  const { current, workspace } = viewing;
  const typed = unquoted(viewing.text.trim());
  if (typed === "") {
    return { kind: "kept" };
  }
  const folder = current === undefined ? workspace : dirname(current);
  const fromHome = typed === "~" || typed.startsWith("~/");
  if (folder === undefined && !fromHome && !isAbsolute(typed)) {
    return {
      kind: "refused",
      reason: `No folder is open to find ${typed} from. Type the whole path.`,
    };
  }
  const path = located(typed, folder ?? viewing.home, viewing.home);
  if (path === current) {
    return { kind: "kept" };
  }
  const reason = refusal(path, viewing.onDisk);
  if (reason !== undefined) {
    return { kind: "refused", reason };
  }
  return { kind: "chosen", path };
}

/**
 * The dialog a viewer's browse button opens: a new comparison side's, starting
 * in the folder of the file on screen, else the first workspace folder, else
 * at home.
 */
export function browsingViewer(
  current: string | undefined,
  workspace: string | undefined,
  home: string,
): Browsing {
  return dialog(from(current, workspace, home), "View a file");
}

/** Where a dialog for a pane opens: beside its file, else in the workspace, else at home. */
function from(current: string | undefined, workspace: string | undefined, home: string): string {
  return current === undefined ? (workspace ?? home) : dirname(current);
}

/**
 * The profile in force as a new pair starts with it: with the roles its layout
 * dropped, and without the swapped side's [[source]], so the new file is read
 * as detection finds it. A key the engine proposed goes, with the word that it
 * was the engine's, so the engine proposes one again over the roles that stay.
 */
function carried({ inForce, dropped, side }: Pointing): Remembered | Unowned {
  const { [side]: _source, ...kept } = remembered(inForce, dropped);
  if (kept.origin === "chosen") {
    return kept;
  }
  const { origin: _origin, ...unowned } = kept;
  return { ...unowned, key: [] };
}

/** A pasted path without the quotes a terminal or a file manager put round it. */
function unquoted(text: string): string {
  const quoted = /^(["'])(.*)\1$/.exec(text);
  return quoted ? quoted[2]!.trim() : text;
}

/** Where a typed path points: from home, as it is, or from `folder`. */
function located(typed: string, folder: string, home: string): string {
  if (typed === "~" || typed.startsWith("~/")) {
    return join(home, typed.slice(1));
  }
  return isAbsolute(typed) ? resolve(typed) : resolve(folder, typed);
}

/** Why a path cannot be compared, or nothing when it names a file Captain Grid reads. */
function refusal(path: string, onDisk: (path: string) => OnDisk): string | undefined {
  const found = onDisk(path);
  if (found === "missing") {
    return `There is no file at ${path}.`;
  }
  if (found === "folder") {
    return `${path} is a folder. Type the path of a file in it.`;
  }
  return tabular(path) ? undefined : unread(path);
}

/** Why a file Captain Grid does not read was refused, and what it does read. */
function unread(path: string): string {
  const extension = extname(basename(path));
  const what = extension ? `${extension} files` : "files with no extension";
  return `Captain Grid does not read ${what}. It reads ${TABULAR.join(", ")}.`;
}
