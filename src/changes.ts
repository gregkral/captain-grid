/**
 * *Open Changes* on a tabular file, as a comparison rather than VS Code's diff.
 *
 * Source control opens a file's changes as a text diff, of the file against
 * what git holds (`git:` URIs, which only the git extension can read), and a
 * custom editor is never asked to draw one. So Captain Grid watches for the diff
 * tab instead: `extension.ts` closes it and opens a comparison of the same two
 * sides, copying each that is not a file on disk into a temp folder first.
 *
 * Only for a file that opens in Captain Grid, and its changes are the file too
 * (ADR-0075). That is a file whose setting in `workbench.editorAssociations`
 * (*Configure default editor*) names Captain Grid, or a [[binary table]] that
 * no setting names, because Captain Grid is its default editor. A setting that
 * names another editor, or `"default"` (text), keeps VS Code's diff. A
 * [[text table]] with no setting keeps its text diff. Captain Grid does not look
 * at other installed extensions: a binary table's text diff shows nothing.
 *
 * Pure, like `selection.ts`: the tabs and the copies are `extension.ts`'s.
 */
import { basename } from "node:path";
import type { LinkedPair } from "./engine/comparison.ts";
import { isRef } from "./links.ts";
import { SIDES, type Side } from "./stale.ts";
import { TEXT_TABLE_VIEWER_TYPE, VIEWER_TYPE, binaryTable, tabular } from "./selection.ts";

/** The viewer's view types, either of which a setting may name for any format. */
const VIEWERS: ReadonlySet<string> = new Set([VIEWER_TYPE, TEXT_TABLE_VIEWER_TYPE]);

/** One side of a diff tab, as much of its URI as the decision reads. */
export type DiffSide = { scheme: string; path: string; query: string };

/** What a side of the comparison is called, and whether it has to be copied to be read. */
export type TakenSide = { name: string; copied: boolean };

/**
 * The comparison a diff of `original` against `modified` becomes, or nothing
 * when the diff is not Captain Grid's to take.
 *
 * Both sides have to be tabular. The modified side, the one source control
 * names the diff after, has to have a matching setting that names a view type
 * of Captain Grid, or no matching setting and be a binary table.
 */
export function takenDiff(
  original: DiffSide,
  modified: DiffSide,
  associations: Readonly<Record<string, string>> | undefined,
): { left: TakenSide; right: TakenSide } | undefined {
  if (!tabular(original.path) || !tabular(modified.path)) {
    return undefined;
  }
  const named = Object.entries(associations ?? {})
    .filter(([pattern]) => matches(pattern, modified.path))
    .map(([, viewType]) => viewType);
  const ours =
    named.length > 0 ? named.some((viewType) => VIEWERS.has(viewType)) : binaryTable(modified.path);
  return ours ? { left: taken(original), right: taken(modified) } : undefined;
}

/**
 * A tab, as much of it as `diffSide` reads: a tab of one document (`file`), a
 * diff that names its two sides (`diff`), or a tab that VS Code gives the
 * extension no input for (`unknown`), by its label.
 */
export type EditorTab =
  | { kind: "file"; uri: DiffSide }
  | { kind: "diff"; original: DiffSide; modified: DiffSide }
  | { kind: "unknown"; label: string };

/**
 * Whether `tab` is a diff that `document` is one side of. Then the viewer
 * does not open for the document, and the diff becomes a comparison instead
 * (ADR-0075).
 *
 * VS Code before 1.130, and the editors built on it (Cursor), use a
 * `"default"` custom editor for a diff too. Then the custom editor draws the
 * diff, one document for each side. The diff's tab has no input in the API,
 * and its label names the file, such as `orders.xlsx (Working Tree)`. Other
 * tabs have no input too, such as Settings and Welcome. Their labels do not
 * name a table, so the label tells them apart.
 */
export function diffSide(document: DiffSide, tab: EditorTab | undefined): boolean {
  if (tab?.kind === "unknown") {
    return tab.label.includes(basename(document.path));
  }
  if (tab?.kind === "diff") {
    return [tab.original, tab.modified].some((side) => sameSide(side, document));
  }
  return false;
}

function sameSide(a: DiffSide, b: DiffSide): boolean {
  return a.scheme === b.scheme && a.path === b.path && a.query === b.query;
}

/**
 * The sides of the diffs that a custom editor draws, paired by their tab.
 *
 * VS Code asks for the original side first and for the modified side next.
 * The first side waits for the second. When no second side comes in `waitMs`,
 * `alone` shows the first side, but only when it is a file on disk: a version
 * git holds is not the file, and a viewer of it would say that it is.
 *
 * A second side that comes late still gets its first side, with `shown` true
 * when `alone` showed that first side. Then the caller opens no second viewer.
 * The same side again under the same tab is a new diff, not a second side:
 * the user opened the same changes again.
 *
 * The key is the tab's group and label. VS Code asks for the two sides of one
 * diff in one go, so the user has no time to move or rename the tab between
 * them (ADR-0075).
 */
export class DiffSides<Side extends DiffSide> {
  private readonly firsts = new Map<
    string,
    { side: Side; shown: boolean; alone?: NodeJS.Timeout }
  >();

  private readonly alone: (side: Side) => void;
  private readonly waitMs: number;

  constructor(alone: (side: Side) => void, waitMs: number) {
    this.alone = alone;
    this.waitMs = waitMs;
  }

  /** The first side of the diff, when `side` is its second side. */
  drawn(key: string, side: Side): { first: Side; shown: boolean } | undefined {
    const first = this.firsts.get(key);
    if (first) {
      clearTimeout(first.alone);
      this.firsts.delete(key);
      if (!sameSide(first.side, side)) {
        return { first: first.side, shown: first.shown };
      }
    }
    const waiting: { side: Side; shown: boolean; alone?: NodeJS.Timeout } = { side, shown: false };
    waiting.alone = setTimeout(() => {
      waiting.alone = undefined;
      if (side.scheme === "file") {
        waiting.shown = true;
        this.alone(side);
      }
    }, this.waitMs);
    this.firsts.set(key, waiting);
    return undefined;
  }

  /** Stops each wait, so that no side shows after the extension stops. */
  dispose(): void {
    for (const first of this.firsts.values()) {
      clearTimeout(first.alone);
    }
    this.firsts.clear();
  }
}

/**
 * The comparison a version git holds becomes when it is opened on its own and
 * its file is gone from disk (`onDisk`), or nothing when it is not that.
 *
 * Source control opens a deleted file's changes as the version it last had,
 * alone, not as a diff, and the viewer is asked to draw it as the file. It is
 * shown instead as the diff it is: that version against nothing, which the
 * engine reads as every row removed. The side with no file is named as source
 * control's own title names the change, `(Deleted)`.
 */
export function deletedFile(
  side: DiffSide,
  onDisk: boolean,
): { left: TakenSide; right: string } | undefined {
  if (side.scheme !== "git" || onDisk) {
    return undefined;
  }
  return { left: taken(side), right: `${basename(side.path)} (Deleted)` };
}

/** A side by its file name, and by the version git holds when it is git's. */
function taken(side: DiffSide): TakenSide {
  const name = basename(side.path);
  if (side.scheme === "file") {
    return { name, copied: false };
  }
  const version = side.scheme === "git" ? gitVersion(side.query) : undefined;
  return { name: version ? `${name} (${version})` : name, copied: true };
}

/** The version a `git:` URI's query names, as source control names it, or nothing if it names none. */
function gitVersion(query: string): string | undefined {
  const ref = gitRef(query);
  return ref === undefined ? undefined : version(ref);
}

/** The ref a `git:` URI's query names, or nothing if it names none. */
function gitRef(query: string): string | undefined {
  let ref: unknown;
  try {
    ref = (JSON.parse(query) as { ref?: unknown }).ref;
  } catch {
    return undefined;
  }
  return typeof ref === "string" ? ref : undefined;
}

/**
 * The pair of `sides` as a `vscode://` link names it, so that an [[orphaned
 * tab]]'s Reopen opens it again (ADR-0081): each side's file on disk, and the
 * ref of a side at a git version. Nothing when a side is something else: no
 * side at all (a deleted file's), another scheme, or a ref that a link cannot
 * carry (`isRef`).
 */
export function linkedPair(sides: Record<Side, DiffSide | undefined>): LinkedPair | undefined {
  const pair: LinkedPair = { left: "", right: "", refs: {} };
  for (const side of SIDES) {
    const taken = sides[side];
    if (taken?.scheme === "file") {
      pair[side] = taken.path;
      continue;
    }
    const ref = taken?.scheme === "git" ? gitRef(taken.query) : undefined;
    if (taken === undefined || ref === undefined || !isRef(ref)) {
      return undefined;
    }
    pair[side] = taken.path;
    pair.refs[side] = ref;
  }
  return pair;
}

/**
 * The file at `path` as git holds it at `ref`, named as source control's own
 * tab titles name it, such as `out.csv (HEAD)`: the name an agent's git side
 * gets too (ADR-0066).
 */
export function versionName(path: string, ref: string): string {
  return `${basename(path)} (${version(ref)})`;
}

/** A ref as source control names it: `~` and the empty ref are the index, a hash is cut to seven. */
function version(ref: string): string {
  if (ref === "" || ref === "~") {
    return "Index";
  }
  return ref.replace(/^([0-9a-f]{7})[0-9a-f]{33}/i, "$1");
}

/**
 * Whether an association's glob names the file, read as VS Code reads one:
 * against the whole path when it holds a slash, against the name when not,
 * and in either case whatever the case.
 */
function matches(pattern: string, path: string): boolean {
  const against = pattern.includes("/") ? path : basename(path);
  return new RegExp(`^${globSource(pattern.toLowerCase())}$`).test(against.toLowerCase());
}

/** A glob's `*`, `**`, `?` and `{a,b}` as a regular expression's source. */
function globSource(glob: string): string {
  let source = "";
  for (let at = 0; at < glob.length; at++) {
    const char = glob[at];
    if (glob.startsWith("**/", at)) {
      source += "(?:.*/)?";
      at += 2;
    } else if (glob.startsWith("**", at)) {
      source += ".*";
      at += 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else if (char === "{") {
      const close = glob.indexOf("}", at);
      if (close < 0) {
        source += "\\{";
        continue;
      }
      source += `(?:${glob
        .slice(at + 1, close)
        .split(",")
        .map(globSource)
        .join("|")})`;
      at = close;
    } else {
      source += char.replace(/[.+^$()|[\]\\]/g, "\\$&");
    }
  }
  return source;
}
