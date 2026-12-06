/**
 * What a comparison remembers of a pair of files: the [[comparison profile]]
 * the user last applied and the [[column width]]s they set, per pair of paths
 * *and* pair of sheets, and which sheets the pair was last on.
 *
 * Another sheet is another table (ADR-0032's 2026-10-03 amendment): a key
 * chosen on *Customers* says nothing about *Orders*, and a width that lands on a
 * column of the same name is a coincidence. So each pair of sheets keeps its
 * own, and a user who looked at another sheet and came back finds what they
 * chose on this one. A file that is not a workbook has no sheet, so a pair of
 * csv files keeps one of each, as it always did.
 *
 * Held in one record per pair of paths. A record written before sheets were
 * kept apart — a profile under `captainGrid.profile:`, widths under
 * `captainGrid.widths:` — is read as the memory of the sheets its profile's
 * sources name, `null` being the first, since that is the pair of sheets it
 * was written on. It is left where it is and only ever read: the first write
 * for its sheets takes the half it does not write across, so nothing a user
 * remembered is lost to an upgrade.
 *
 * Nothing here imports `vscode`: the store is handed in, so what is remembered
 * is testable against a map.
 */
import type {
  ComparisonPaths,
  Described,
  Files,
  Profile,
  Remembered,
  Source,
  Unowned,
} from "./engine/comparison.ts";
import type { AgentOptions } from "./links.ts";
import type { SheetStore } from "./sheets.ts";
import type { Widths } from "./view/geometry.ts";
import { PROFILE_VERSION, rememberedProfile, rememberedRecord } from "./view/profile.ts";

/** The sheet each side shows, or `null` for a side that is not a workbook. */
export type Sheets = { left: string | null; right: string | null };

/** The sheets a comparison was read on: what the sources named, where the workbook has none of it. */
export function sheetsRead(files: Files): Sheets {
  const of = (file: Described) =>
    file.format === "xlsx" ? (file.missing_sheet ?? file.sheet) : null;
  return { left: of(files.left), right: of(files.right) };
}

/** Whether two pairs of sheets are the same pair. */
export function sameSheets(one: Sheets, other: Sheets): boolean {
  return sheetsKey(one) === sheetsKey(other);
}

/** The sheets a pair of sources asks for of these files, a `null` sheet being the first. */
export function sheetsAsked(sources: { left?: Source; right?: Source }, files: Files): Sheets {
  const of = (source: Source | undefined, file: Described) =>
    file.format === "xlsx" ? (source?.sheet ?? file.sheets[0] ?? null) : null;
  return { left: of(sources.left, files.left), right: of(sources.right, files.right) };
}

/** What one pair of sheets keeps: the profile as the store writes it, and the widths. */
type Kept = { profile?: unknown; widths?: Widths };

/** The widths a pair of sheets keeps: none, where every column is at the default. */
function keptWidths(widths: Widths): Widths | undefined {
  return Object.keys(widths).length ? widths : undefined;
}

/** One pair of paths' record: the sheets it was last on, and what each pair of sheets keeps. */
type PairRecord = { last: Sheets; sheets: { [sheets: string]: Kept } };

export class PairMemory {
  #store: SheetStore;

  constructor(store: SheetStore) {
    this.#store = store;
  }

  /**
   * The profile a pair opens under: the one kept for the sheets it was last
   * on, or one written before sheets were kept apart, which names its own.
   * Sheets it was last on with nothing kept for them open on those sheets with
   * no roles, so the engine proposes a key. Nothing, for a pair never
   * remembered or one whose record does not read as a profile.
   */
  opening(paths: ComparisonPaths): Remembered | Unowned | undefined {
    const record = this.#record(paths);
    if (record === undefined) {
      return rememberedProfile(this.#store.get(legacyKey("profile", paths)));
    }
    const kept = rememberedProfile(record.sheets[sheetsKey(record.last)]?.profile);
    return kept ?? onSheets(record.last);
  }

  /** The profile kept for a pair of sheets of these files, or nothing. */
  profile(paths: ComparisonPaths, sheets: Sheets, files: Files): unknown {
    return this.#kept(paths, sheets, files)?.profile;
  }

  /** The widths kept for a pair of sheets of these files, or nothing. */
  widths(paths: ComparisonPaths, sheets: Sheets, files: Files): Widths | undefined {
    return this.#kept(paths, sheets, files)?.widths;
  }

  /** An apply landed on these sheets: keep what it settled on, and that the pair is on them. */
  remember(paths: ComparisonPaths, sheets: Sheets, files: Files, profile: Profile): void {
    this.#write(paths, sheets, files, { profile: rememberedRecord(profile) });
  }

  /**
   * The user set these widths on these sheets. A pair of sheets with nothing
   * resized keeps none, so returning every column to the default leaves no
   * widths behind.
   */
  resize(paths: ComparisonPaths, sheets: Sheets, files: Files, widths: Widths): void {
    this.#write(paths, sheets, files, { widths: keptWidths(widths) });
  }

  /**
   * An [[exchange]] landed, and `paths` is the new order (ADR-0067): keep the
   * profile in force and the widths for it. Both replace what this order had
   * kept, so the user's roles do not change when they press the button. The
   * other order keeps its own record, since the store is by ordered pair.
   */
  exchanged(
    paths: ComparisonPaths,
    sheets: Sheets,
    files: Files,
    profile: Profile,
    widths: Widths,
  ): void {
    this.#write(paths, sheets, files, {
      profile: rememberedRecord(profile),
      widths: keptWidths(widths),
    });
  }

  /**
   * A read landed on these sheets: they are what the pair opens on next, with
   * whatever each pair of sheets keeps left as it was. A record from before
   * sheets were kept apart is taken across under the sheets it names, since
   * once a record is written it is what is read.
   */
  visit(paths: ComparisonPaths, sheets: Sheets, files: Files): void {
    const record = this.#record(paths) ?? this.#migrated(paths, files);
    this.#store.update(recordKey(paths), {
      version: PROFILE_VERSION,
      last: sheets,
      sheets: record?.sheets ?? {},
    });
  }

  /**
   * The [[header row]] remembered for one side is past the end of its file,
   * which has got shorter since: that side opens from its first row next time,
   * and the other side keeps its own (ADR-0064). An apply writes it again. The
   * row is taken out rather than set to 0, which a record of a version that
   * counted from 1 would read as no row.
   */
  forgetHeaderRow(paths: ComparisonPaths, side: "left" | "right"): void {
    const record = this.#record(paths);
    const key = record && sheetsKey(record.last);
    const kept = key === undefined ? undefined : record?.sheets[key];
    const held = kept?.profile as { profile?: { [field: string]: unknown } } | undefined;
    const source = held?.profile?.[side];
    if (!record || key === undefined || typeof source !== "object" || source === null) {
      return;
    }
    const { header_row: _gone, ...rest } = source as { [field: string]: unknown };
    const profile = { ...held!.profile, [side]: rest };
    this.#store.update(recordKey(paths), {
      version: PROFILE_VERSION,
      last: record.last,
      sheets: { ...record.sheets, [key]: { ...kept, profile: { ...held, profile } } },
    });
  }

  #write(paths: ComparisonPaths, sheets: Sheets, files: Files, kept: Kept): void {
    const record = this.#record(paths) ?? { last: sheets, sheets: {} };
    const key = sheetsKey(sheets);
    const before = record.sheets[key] ?? this.#legacy(paths, sheets, files) ?? {};
    this.#store.update(recordKey(paths), {
      version: PROFILE_VERSION,
      last: sheets,
      sheets: { ...record.sheets, [key]: { ...before, ...kept } },
    });
  }

  #kept(paths: ComparisonPaths, sheets: Sheets, files: Files): Kept | undefined {
    return this.#record(paths)?.sheets[sheetsKey(sheets)] ?? this.#legacy(paths, sheets, files);
  }

  /** What was written before sheets were kept apart, if it was written on these sheets. */
  #legacy(paths: ComparisonPaths, sheets: Sheets, files: Files): Kept | undefined {
    const migrated = this.#migrated(paths, files);
    return migrated === undefined || !sameSheets(migrated.last, sheets)
      ? undefined
      : migrated.sheets[sheetsKey(sheets)];
  }

  /**
   * What was written before sheets were kept apart, as a record of the sheets
   * its profile names, or nothing where nothing was.
   */
  #migrated(paths: ComparisonPaths, files: Files): PairRecord | undefined {
    const profile = this.#store.get(legacyKey("profile", paths));
    const widths = this.#store.get(legacyKey("widths", paths));
    if (profile === undefined && widths === undefined) {
      return undefined;
    }
    const named = sheetsAsked(rememberedProfile(profile) ?? {}, files);
    const kept: Kept = {
      ...(profile === undefined ? {} : { profile }),
      ...(widths === undefined ? {} : { widths: widths as Widths }),
    };
    return { last: named, sheets: { [sheetsKey(named)]: kept } };
  }

  /** The pair's record, or nothing when none was written or what was is not one. */
  #record(paths: ComparisonPaths): PairRecord | undefined {
    const held = this.#store.get(recordKey(paths));
    if (typeof held !== "object" || held === null) {
      return undefined;
    }
    const record = held as { [field: string]: unknown };
    const last = record.last as { [side: string]: unknown } | null;
    const sheet = (value: unknown) => value === null || typeof value === "string";
    if (
      typeof last !== "object" ||
      last === null ||
      !sheet(last.left) ||
      !sheet(last.right) ||
      typeof record.sheets !== "object" ||
      record.sheets === null
    ) {
      return undefined;
    }
    return held as PairRecord;
  }
}

/**
 * What a pair opens under when an agent asks for a key or a sheet (ADR-0066):
 * what was `kept`, with the agent's choice over it, as a person's choice would be.
 *
 * A key is chosen, so the engine proposes none, and a key column is not also
 * ignored. What was kept is for the sheets the pair was on last, not for the
 * agent's sheet. So a sheet opens with nothing kept, and the engine proposes
 * what the agent did not choose (ADR-0013). Where the agent asks for neither,
 * it is `kept`.
 *
 * A link's whole profile, carried by a tab opened again (ADR-0081), is the
 * opening as it stands: it says every role and each side's source, and its
 * `origin` says whose the key is, so nothing kept goes under it.
 */
export function askedOpening(
  kept: Remembered | Unowned | undefined,
  asked: AgentOptions,
): Remembered | Unowned | undefined {
  if (asked.profile !== undefined) {
    return asked.profile;
  }
  const opening =
    asked.sheet === undefined ? kept : onSheets({ left: asked.sheet, right: asked.sheet });
  const key = asked.key;
  if (key === undefined) {
    return opening;
  }
  const base = opening ?? { key: [], ignored: [], rules: {}, spine: "left" };
  return {
    ...base,
    key,
    ignored: base.ignored.filter((column) => !key.includes(column)),
    origin: "chosen",
  };
}

/**
 * A pair opened on these sheets with nothing kept for them: each workbook's
 * source naming its sheet, and no roles or word on whose the key is, so the
 * engine proposes one. Nothing where neither side is a workbook.
 */
function onSheets(sheets: Sheets): Unowned | undefined {
  if (sheets.left === null && sheets.right === null) {
    return undefined;
  }
  const on = (sheet: string | null) =>
    sheet === null ? undefined : { sheet, delimiter: null, encoding: null, header_row: 0 };
  const left = on(sheets.left);
  const right = on(sheets.right);
  return {
    key: [],
    ignored: [],
    rules: {},
    spine: "left",
    ...(left ? { left } : {}),
    ...(right ? { right } : {}),
  };
}

function sheetsKey(sheets: Sheets): string {
  return JSON.stringify([sheets.left, sheets.right]);
}

/** Where a pair of paths' record is kept: one key per pair. */
function recordKey(paths: ComparisonPaths): string {
  return pathsKey("pair", paths);
}

/** Where a pair's profile or widths were kept before sheets were kept apart. */
function legacyKey(kind: "profile" | "widths", paths: ComparisonPaths): string {
  return pathsKey(kind, paths);
}

function pathsKey(kind: string, paths: ComparisonPaths): string {
  return `captainGrid.${kind}:${JSON.stringify([paths.left, paths.right])}`;
}
