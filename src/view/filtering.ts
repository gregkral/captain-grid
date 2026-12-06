/**
 * The [[filter bar]]: what the user typed, read as the [[filter]] the engine runs.
 *
 * Parsed here rather than in the engine because the webview already knows
 * everything the text can mean, so an error is said as it is typed with no
 * round trip (ADR-0040). The engine is handed the tree and never the text.
 *
 * The text is [[search term]]s joined by `and`, `or` and `not`, in any case,
 * with parentheses. A run of bare words is one term, up to the next keyword or
 * parenthesis — `new york or atlanta` is two terms, not four — and a term that
 * holds a keyword is quoted, in double or single quotes: `"rock and roll"`. A
 * quote runs on with the words beside it, so `live "rock and roll"` is one term.
 * `not` binds tightest, then `and`, then `or`, and a run of one keyword is one
 * node of many rather than a nest of pairs.
 *
 * **A column condition names its column in brackets**: `[cost] > 32.32`. A `]`
 * in a name is written `]]`, and the second of two columns sharing a name is
 * `[name#2]`. The value after the operator is one word or one quote, and is
 * read here at the column's [[column type]] — quoting groups spaces and
 * keywords and changes nothing else, so `'7'` on a number column is 7 — which
 * is why the parser is handed the columns. A bare `null` is missing; `"null"`
 * is the word. `!~` is `~` negated, sent as a `not` over the `~`, so a
 * missing cell, which contains nothing, passes it. The brackets are required,
 * so `qty > 5` is a search for that phrase, and the bar hints that `[qty]` may
 * have been meant.
 *
 * No DOM, as `sort.ts` is not.
 */
import { numeral, shortCount } from "./numeral.ts";
import type {
  ColumnType,
  FilterNode,
  FilterValue,
  Operator,
  ViewerColumn,
} from "../engine/viewer.ts";
import type { Column, LeftOut } from "../engine/comparison.ts";
import { matching } from "./finding.ts";
import { FILTER_PLACEHOLDER } from "./messages.ts";
import { bracketing, rightSpelling, sharedByKey, writtenAs } from "./shared-names.ts";

/**
 * The text read: a filter, or none at all for an empty bar, with a hint where
 * it looks like it meant something it does not say; or what is wrong, and where.
 */
export type Parsed = { tree: FilterNode | null; hint?: string } | { error: string; at: number };

/**
 * What the parser needs of a column: the key a condition names it by, its name,
 * and its type. A comparison's [[column slot]] adds what its right file says
 * where that differs from its left (ADR-0062): `name` and `type` are the left's,
 * or the right's for a column only the right has, which `only` marks.
 */
export type FilterColumn = Pick<ViewerColumn, "key" | "name" | "type"> & {
  /** The right file's spelling, where it is not `name`. Typing it reaches the column too. */
  right_name?: string;
  /** The right file's type, where it is not `type`. A value is read at either. */
  right_type?: ColumnType;
  /** The one file that has the column, in a comparison where only one does. */
  only?: "left" | "right";
};

type Keyword = "and" | "or" | "not";

type Token =
  | { kind: Keyword | "(" | ")"; at: number }
  /** A bare word or a quote's contents: a piece of a search term, or a condition's value. */
  | { kind: "piece"; text: string; quoted: boolean; at: number }
  /** A bracketed column name, `]]` already read as `]`. */
  | { kind: "column"; name: string; at: number }
  | { kind: "operator"; op: AsTyped; at: number };

/** An operator as typed: the engine's, and `!~`, which the parser says as a `not` over `~`. */
type AsTyped = Operator | "!~";

/** An operator, read only straight after a column: longest first, so `>=` is not `>` and `=`. */
const OPERATOR = /^\s*(!=|!~|>=|<=|=|>|<|~)/;

/** What follows a column's name in a phrase that meant a condition: an operator and a value. */
const MEANT = /^\s*(?:!=|!~|>=|<=|=|>|<|~)\s*\S/;

/** The operators that order, which a column has to be ordered to take. */
const ORDERING: ReadonlySet<AsTyped> = new Set([">", ">=", "<", "<="]);

/** The column types whose values have an order a person means by `>`. */
const ORDERED: ReadonlySet<ColumnType> = new Set(["integer", "float", "date", "datetime"]);

/** A number as a developer writes one: `32.32`, `-5`, `1e6`, `1_000`. Never a comma. */
const NUMBER = /^[+-]?(?:\d+(?:_\d+)*(?:\.(?:\d+(?:_\d+)*)?)?|\.\d+(?:_\d+)*)(?:e[+-]?\d+)?$/i;

const BOOLEANS: ReadonlyMap<string, boolean> = new Map([
  ["true", true],
  ["yes", true],
  ["1", true],
  ["false", false],
  ["no", false],
  ["0", false],
]);

/** A date, month and day with or without a leading nought, and a time of day after it or not. */
const DATE_TIME =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,6})?)?)?$/;

const KEYWORDS: ReadonlySet<string> = new Set(["and", "or", "not"]);

const QUOTES = `"'`;

/** What ends a bare word. */
const BREAKS = /[\s()]/;

/** An error, where it is. Thrown inside the parser and caught once, at `parseFilter`. */
class Wrong extends Error {
  readonly at: number;

  constructor(message: string, at: number) {
    super(message);
    this.at = at;
  }
}

/** A quote the text ends inside, which holds everything after it: no column is named in there. */
class OpenQuote extends Wrong {}

/** A `[` the text ends inside: what the picklist is open on. */
class Unclosed extends Wrong {
  readonly name: string;

  constructor(name: string, at: number) {
    super("This [ is never closed.", at);
    this.name = name;
  }
}

/** Read the filter bar's text, its conditions against `columns`. */
export function parseFilter(text: string, columns: readonly FilterColumn[] = []): Parsed {
  try {
    const tokens = tokenize(text);
    if (tokens.length === 0) {
      return { tree: null };
    }
    const parser = new Parser(tokens, columns);
    const tree = parser.or();
    parser.end();
    return parser.hint === undefined ? { tree } : { tree, hint: parser.hint };
  } catch (wrong) {
    if (wrong instanceof Wrong) {
      return { error: wrong.message, at: wrong.at };
    }
    throw wrong;
  }
}

/**
 * What the filter bar says the filter let through: so many of all the rows, the
 * source's in a viewer and the aligned rows in a comparison, each number short
 * from 10,000 (`2.18M of 21.7M rows`).
 */
export function filterCount(shown: number, rows: number): string {
  return counted(shown, rows, shortCount);
}

/**
 * The count's short form, which a bar out of room draws (`room.ts`,
 * `fraction`): its two numbers with `/` and no word, each short from 10,000
 * as in the whole count (`1,204/904K`). Its accessible name and its hover
 * card stay the exact whole count (`filterCountName`).
 */
export function filterFraction(shown: number, rows: number): string {
  return `${shortCount(shown)}/${shortCount(rows)}`;
}

/** The count's accessible name: the exact numbers (`2,183,808 of 21,702,944 rows`). */
export function filterCountName(shown: number, rows: number): string {
  return counted(shown, rows, numeral);
}

/**
 * What a screen reader hears of a filter's result, from the bar's status, the
 * only live region for it: the exact count, and at zero that no row matches.
 * Never the filter's text, which can be thousands of characters.
 */
export function filterSaid(shown: number, rows: number): string {
  const count = `${filterCountName(shown, rows)}.`;
  return shown === 0 ? `No row matches the filter. ${count}` : count;
}

/** The [[no-match card]]'s headline, before the filter. */
export const NO_ROW_MATCHES = "No row matches";

/** The name of the two controls that clear the filter: the box's × and the [[no-match card]]'s button. */
export const CLEAR_FILTER = "Clear filter";

/** The [[no-match card]]'s line where a [[column filter]] is on, a second reason why no row is left. */
export const WITH_COLUMN_FILTER = "With the column filter on.";

/**
 * The [[no-match card]]'s second line: the tab's own file, or its two, or which
 * file was not asked all of the filter, so that the card does not say a false
 * thing. The hint under the box names each condition (`leftOutSaid`).
 */
export function askedOf([first, second]: readonly [string, string?], leftOut?: LeftOut): string {
  const left = (leftOut?.left.length ?? 0) > 0;
  const right = (leftOut?.right.length ?? 0) > 0;
  if (left && right) {
    return "Not all of it was asked of each file.";
  }
  if (left || right) {
    return `Not all of it was asked of the ${left ? "left" : "right"} file.`;
  }
  return second === undefined
    ? `Asked of ${first}.`
    : `Asked of both files: ${first} and ${second}.`;
}

/** The count with each number written by `write`. */
function counted(shown: number, rows: number, write: (value: number) => string): string {
  return `${write(shown)} of ${write(rows)} ${rows === 1 ? "row" : "rows"}`;
}

/**
 * The widest short count of each unit: `9,999`, `99.9K`, `999K`, `9.99M` and
 * more. The filter can let through any number of rows up to the file's, so the
 * bar keeps room for each of these that is below it.
 */
const WIDEST_SHORT = [9_999, 99_999, 999_999, 9_999_999, 99_999_999, 999_999_999, 9_999_999_999];

/** The start of what the filter bar says while a filter runs: all that a bar with no room for the count draws. */
export const FILTERING_SHORT = "Filtering…";

/** The rest of it, always in the status. */
export const FILTERING_REST = " Esc stops it.";

/** What the filter bar says while a filter runs, in place of the count. */
export const FILTERING = `${FILTERING_SHORT}${FILTERING_REST}`;

/**
 * The longest things the count can say of a file of `rows`, which the bar
 * measures and keeps room for whether it says anything or not, so the box
 * beside it keeps its width as the count comes and goes.
 */
export function countSayings(rows: number): string[] {
  return [...widestCounts(rows).map((shown) => filterCount(shown, rows)), FILTERING];
}

/** The same for the count's short form (`filterFraction`), and a run's first word. */
export function fractionSayings(rows: number): string[] {
  return [...widestCounts(rows).map((shown) => filterFraction(shown, rows)), FILTERING_SHORT];
}

/** The counts of a file of `rows` whose sayings are the widest: all of its rows, and each `WIDEST_SHORT` below it. */
function widestCounts(rows: number): number[] {
  return [rows, ...WIDEST_SHORT.filter((shown) => shown < rows)];
}

/**
 * Whether the box holds text that Enter would run: anything but the filter on
 * screen or running (`ran`), and not an empty box, which runs itself.
 */
export function unrun(typed: string, ran: string): boolean {
  return typed.trim() !== "" && typed.trim() !== ran.trim();
}

/**
 * `text` with each run of line breaks (CR, LF or both) as one space, inside
 * quotes too: the box's lines come only from wrapping, and the grammar has no
 * way to write a break, so a pasted one keeps the words on each side apart.
 */
export function unbroken(text: string): string {
  return text.replace(/[\r\n]+/g, " ");
}

/** Where the `[` the picklist is open on sits, and the name typed after it so far. */
export type Picking = { from: number; query: string };

/**
 * Where the [ picklist is open: on the `[` the text before the caret ends
 * inside, narrowed by what has been typed after it. Nothing where the caret is
 * not inside a column's name — past its `]`, in a quote, or in a word.
 */
export function picking(text: string, caret: number): Picking | undefined {
  const open = opened(text, caret);
  return open instanceof Unclosed ? { from: open.at, query: open.name } : undefined;
}

/**
 * The `[` or quote the text before the caret ends inside, where it opens; nothing
 * where it ends in neither. A mistake earlier in the text is read past, one
 * character on, so an empty quote or bracket typed before does not count.
 */
function opened(text: string, caret: number): Unclosed | OpenQuote | undefined {
  for (let start = 0; start < caret;) {
    try {
      tokenize(text.slice(start, caret));
      return undefined;
    } catch (wrong) {
      if (wrong instanceof Unclosed) {
        return new Unclosed(wrong.name, start + wrong.at);
      }
      if (wrong instanceof OpenQuote) {
        return wrong;
      }
      if (!(wrong instanceof Wrong)) {
        throw wrong;
      }
      start += wrong.at + 1;
    }
  }
  return undefined;
}

/**
 * The text once a `]` is typed straight after a column's name that was never
 * opened with `[`, and where the caret goes: `qty]` is `[qty]`, the `[` the
 * user forgot put where it belonged. The name is the longest one the text
 * before the caret ends with, in any case, standing as a term of its own, and
 * is spelled as the bar spells it (`written`). Nothing where no column's name
 * ends there, or where the caret is inside a `[` or a quote, so the `]` is
 * typed as ever.
 */
export function closing(
  text: string,
  caret: number,
  columns: readonly FilterColumn[],
): { text: string; caret: number } | undefined {
  const ends = (column: FilterColumn): boolean => {
    const from = caret - column.name.length;
    return (
      column.name !== "" &&
      from >= 0 &&
      text.slice(from, caret).toLowerCase() === column.name.toLowerCase() &&
      (from === 0 || /[\s(]/.test(text[from - 1]))
    );
  };
  // The longest name, and of two that differ only in case, the one typed as it is spelled.
  const exact = (column: FilterColumn): number =>
    text.slice(caret - column.name.length, caret) === column.name ? 0 : 1;
  const [named] = columns
    .filter(ends)
    .sort((a, b) => b.name.length - a.name.length || exact(a) - exact(b));
  if (named === undefined || opened(text, caret) !== undefined) {
    return undefined;
  }
  const from = caret - named.name.length;
  const column = written(named, columns);
  return {
    text: text.slice(0, from) + column + text.slice(caret),
    caret: from + column.length,
  };
}

/**
 * The picklist for the caret where it is: the `[` it is open on, and the
 * columns holding what was typed after it, nearest first as Go to column
 * narrows. Nothing where no column does, so a name the file does not have is
 * typed on without a list in the way.
 */
export function picklist<T extends FilterColumn>(
  columns: readonly T[],
  text: string,
  caret: number,
): { at: Picking; choices: T[] } | undefined {
  const at = picking(text, caret);
  const choices = at ? matching(columns, at.query) : [];
  return at && choices.length > 0 ? { at, choices } : undefined;
}

/**
 * A column as the bar spells it: bracketed, its `]`s doubled, and `#n` after
 * the name of every column that shares it, the first included (`sharedNames`),
 * so the bar says what the lists say and the parser reads back this column.
 */
export function written(column: Named, columns: readonly Named[]): string {
  return writtenAs(column.name, sharedByKey(columns).get(column.key));
}

/** A column as `written` needs it: its key and its name. */
type Named = Pick<FilterColumn, "key" | "name">;

/**
 * What the copy button's hover card says, since the button is only an icon:
 * that it copies the Python code that reads the file, and whether the
 * filter on screen goes with it. It is always there, filter or no filter, so
 * the heading, which is also the button's name, says which a press copies.
 */
export function copyTip(filtered: boolean): { heading: string; body: string } {
  return {
    heading: filtered ? "Copy filter as Python" : "Copy file as Python",
    body: filtered
      ? "Puts on the clipboard the Python code that reads this file and keeps the rows the filter lets through, to paste into a script or a debug console."
      : "Puts on the clipboard the Python code that reads this file, to paste into a script or a debug console. Run a filter and the code keeps its rows too.",
  };
}

/**
 * What the filter box's hover card says: the grammar in groups, each row an
 * example on a column of orders and what it keeps. Every operator and keyword
 * is in it, where the examples in the empty bar show them only in time.
 */
export const FILTER_HELP: readonly {
  heading: string;
  rows: readonly [string, string][];
}[] = [
  {
    heading: "Search every cell",
    rows: [
      ["glenn", "rows with glenn in any cell, ignoring case"],
      ['"rock and roll"', "quote a phrase that holds and / or / not"],
    ],
  },
  {
    heading: "Test one column",
    rows: [
      ["[customer] ~ glenn", "contains glenn"],
      ["[customer] !~ glenn", "does not contain glenn"],
      ["[qty] = 5", "is exactly 5"],
      ["[qty] != 5", "is anything but 5"],
      ["[qty] > 5", "is over 5; also >= < <=, on numbers and dates"],
      ["[qty] = null", "is missing; != null has a value"],
    ],
  },
  {
    heading: "Combine",
    rows: [
      ["glenn or [qty] > 5", "either"],
      ["glenn and not [qty] = 5", "both; not turns one round"],
      ["(glenn or ada) and [qty] < 3", "parentheses group"],
    ],
  },
];

/** The longest column name the help's examples are rewritten to; past it the card runs wide. */
const EXAMPLE_NAME = 24;

/**
 * A help example in the open file's own columns: `[customer]`, which the
 * examples search with `~`, becomes its first text column, and `[qty]`, which
 * they compare with numbers, its first number column, each spelled as the bar
 * spells it. Either stays as it is where the file has no such column with a
 * name short enough to read in the card.
 */
export function exampled(example: string, columns: readonly FilterColumn[]): string {
  const named: Record<string, string | undefined> = {
    "[customer]": firstWritten(["text"], columns),
    "[qty]": firstWritten(["integer", "float"], columns),
  };
  return example.replaceAll(
    /\[customer\]|\[qty\]/g,
    (placeholder) => named[placeholder] ?? placeholder,
  );
}

/**
 * The first column of one of `types`, spelled as the bar spells it, or
 * `undefined` where there is none that reads in the card (`exampled`).
 */
function firstWritten(
  types: readonly ColumnType[],
  columns: readonly FilterColumn[],
): string | undefined {
  // In a comparison, only a column both files have at one type reads alike in both.
  const found = columns.find(
    (column) =>
      types.includes(column.type) &&
      column.only === undefined &&
      column.right_type === undefined &&
      column.name !== "" &&
      column.name.length <= EXAMPLE_NAME,
  );
  return found && written(found, columns);
}

/**
 * The example the filter box's placeholder gives: a test on the file's first
 * number column, as `[qty] > 10`, or `undefined` where the file has none
 * (the box keeps its shipped words then).
 *
 * The column is not always the first number column that the spec names. It
 * is the one the `?` card's examples use (`firstWritten`), so the box and the
 * card give one example. Thus a number column is skipped:
 * - when it has no name, or a name longer than `EXAMPLE_NAME` (24)
 *   characters: the example would be too long to read in the box;
 * - in a comparison, when only one file has it, or its type is not the same
 *   in the two files: the example must be correct for both files.
 */
export function placeholderExample(columns: readonly FilterColumn[]): string | undefined {
  const column = firstWritten(["integer", "float"], columns);
  return column && `${column} > 10`;
}

/**
 * The forms the empty filter box can say, longest first: a comparison with the
 * focus (`both`) says that the filter asks both files, and a viewer, or a
 * comparison at rest (`viewer`), does not. The file's `example` follows the
 * words, where the file has one. Each form is a whole phrase (`fittingForm`).
 */
export function placeholderForms(key: "viewer" | "both", example: string | undefined): string[] {
  const words = [
    ...(key === "both" ? [FILTER_PLACEHOLDER.both] : []),
    FILTER_PLACEHOLDER.viewer,
    FILTER_PLACEHOLDER.short,
  ];
  const withExample =
    example === undefined ? [] : [words[0]! + FILTER_PLACEHOLDER.example(example)];
  return [...withExample, ...words];
}

/**
 * The first of `forms` (longest first) whose `width` is inside `room`, so that
 * the box never cuts a form. Where none fits, the last, which is the shortest.
 */
export function fittingForm(
  forms: readonly string[],
  room: number,
  width: (text: string) => number,
): string {
  return forms.find((form) => width(form) <= room) ?? forms[forms.length - 1]!;
}

/**
 * The line a comparison's `?` card adds to the grammar: the one rule a
 * comparison has that a viewer has not (ADR-0062).
 */
export const COMPARISON_CARD =
  "A row is shown when the row of either file matches the whole filter, and its partner comes with it.";

/**
 * A comparison's columns as its [[filter bar]] offers them: each [[column slot]]
 * once, by its key, under its left file's name and type, with the right's where
 * they differ (ADR-0062). A column only one file has is under that file's.
 */
export function compared(columns: readonly Column[]): FilterColumn[] {
  return columns.flatMap((column): FilterColumn[] => {
    const name = column.left_name ?? column.right_name;
    const type = column.left_type ?? column.right_type;
    if (name === null || type === null) {
      return [];
    }
    if (column.left_name === null || column.right_name === null) {
      return [
        {
          key: column.key,
          name,
          type,
          only: column.left_name === null ? "right" : "left",
        },
      ];
    }
    return [
      {
        key: column.key,
        name,
        type,
        ...(column.right_name !== name && { right_name: column.right_name }),
        ...(column.right_type !== null &&
          column.right_type !== type && { right_type: column.right_type }),
      },
    ];
  });
}

/**
 * What a comparison's bar says after a run that left conditions out: each
 * file's, as the bar writes them (ADR-0062). Such a condition fails on that
 * file, so that part of the answer is about the other file alone. Nothing where
 * no condition was left out.
 */
export function leftOutSaid(
  leftOut: LeftOut,
  columns: readonly FilterColumn[],
): string | undefined {
  const said = (side: string, conditions: readonly FilterNode[]): string[] =>
    conditions.length === 0
      ? []
      : [
          `Not asked of the ${side} file: ${conditions.map((each) => writtenCondition(each, columns)).join(", ")}.`,
        ];
  const lines = [...said("left", leftOut.left), ...said("right", leftOut.right)];
  return lines.length === 0 ? undefined : lines.join(" ");
}

/**
 * A condition as the bar writes it: its column, its operator and its value,
 * quoted where it must be, in single quotes where it holds a double one.
 */
function writtenCondition(node: FilterNode, columns: readonly FilterColumn[]): string {
  if (node.kind !== "condition") {
    return "";
  }
  const column = columns.find((each) => each.key === node.column);
  const named = column ? written(column, columns) : bracketing(node.column);
  return `${named} ${node.op} ${writtenValue(node.value)}`;
}

/**
 * A condition's value as the bar writes it: quoted where a bare word would
 * read as something else, in single quotes where it holds a double one. A
 * whole number past 2^53 takes an exponent, as the bar reads only a safe
 * whole number without one.
 */
function writtenValue(value: FilterValue): string {
  if (value === null) {
    return "null";
  }
  if (typeof value === "number") {
    return Number.isInteger(value) && !Number.isSafeInteger(value)
      ? value.toExponential()
      : String(value);
  }
  const quoted =
    typeof value === "string" &&
    (value === "" ||
      /[\s()"']/.test(value) ||
      value.startsWith("[") ||
      KEYWORDS.has(value.toLowerCase()) ||
      value.toLowerCase() === "null");
  const quote = typeof value === "string" && value.includes('"') ? "'" : '"';
  return quoted ? `${quote}${value}${quote}` : String(value);
}

/**
 * Whether the bar can write `value` so that it reads back the same: not a
 * text with both kinds of quote or a line break (`unbroken`), and not a number
 * that is not finite. A link of the [[column details]] is drawn only for such a value.
 */
export function writable(value: FilterValue): boolean {
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  return (
    typeof value !== "string" || !(/[\r\n]/.test(value) || (/"/.test(value) && /'/.test(value)))
  );
}

/**
 * The filter `filter` with `conditions` added with `and`, as the bar writes it:
 * a link of the [[column details]] (ADR-0109). The user's filter stays, in
 * parentheses where it is an `or`, so the `and` holds over all of it.
 */
export function narrowed(
  filter: string,
  conditions: readonly FilterNode[],
  columns: readonly FilterColumn[],
): string {
  const added = conditions.map((each) => writtenCondition(each, columns)).join(" and ");
  if (filter.trim() === "") {
    return added;
  }
  const parsed = parseFilter(filter, columns);
  const kept =
    "tree" in parsed && parsed.tree?.kind !== "or" ? filter.trim() : `(${filter.trim()})`;
  return `${kept} and ${added}`;
}

/** What the hover card says under the groups: how to run a filter, clear it and step through its matches. */
export const FILTER_HELP_FOOT =
  "Type [ to pick a column, or ] after a name to bracket it. Enter runs the filter; empty the box to show every row. F3 goes to the next match, Shift+F3 to the previous.";

/**
 * What the hover card says in a notebook's output instead: a line each, the
 * examples run along it. The output is a few hundred pixels tall, so the card
 * is a reminder and the whole grammar is a tab away.
 */
export const FILTER_HELP_SHORT: readonly {
  label: string;
  examples: readonly string[];
}[] = [
  { label: "Search", examples: ["glenn", '"rock and roll"'] },
  {
    label: "Column",
    examples: ["[qty] > 5", "[customer] ~ glenn", "[qty] = null"],
  },
  {
    label: "Combine",
    examples: ["glenn or ada", "not [qty] = 5", "(glenn or ada) and [qty] < 3"],
  },
];

/** What the short card says under its lines. */
export const FILTER_HELP_SHORT_FOOT =
  "Type [ to pick a column. F3 goes to the next match. Every operator is in a Captain Grid tab, opened from the cell or Variables.";

/**
 * The text once a column is chosen from the picklist, and where the caret goes.
 *
 * The chosen name replaces the whole of the one being typed — up to its `]`
 * where it has one, so a name edited in the middle is not left half there —
 * and one space follows it, so the operator can be typed straight away.
 */
export function inserting(
  text: string,
  caret: number,
  open: Picking,
  column: string,
): { text: string; caret: number } {
  const closed = bracketed(text, open.from);
  const end = closed === undefined ? caret : closed.end;
  const after = text.slice(end);
  const spaced = /^\s/.test(after) ? column : `${column} `;
  return {
    text: text.slice(0, open.from) + spaced + after,
    caret: open.from + column.length + 1,
  };
}

/** The name in the brackets opening at `at`, and where they close; nothing when they never do. */
function bracketed(text: string, at: number): { name: string; end: number } | undefined {
  let name = "";
  for (let next = at + 1; next < text.length; next += 1) {
    if (text[next] !== "]") {
      name += text[next];
    } else if (text[next + 1] === "]") {
      name += "]";
      next += 1;
    } else {
      return { name, end: next + 1 };
    }
  }
  return undefined;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const one = text[at];
    if (/\s/.test(one)) {
      at += 1;
    } else if (one === "(" || one === ")") {
      tokens.push({ kind: one, at });
      at += 1;
    } else if (one === "[") {
      const closed = bracketed(text, at);
      if (closed === undefined) {
        throw new Unclosed(text.slice(at + 1).replaceAll("]]", "]"), at);
      }
      if (closed.name === "") {
        throw new Wrong("These brackets hold no column name.", at);
      }
      tokens.push({ kind: "column", name: closed.name, at });
      at = closed.end;
      // An operator is only read here, so `a=b` in a search term stays a word.
      const op = OPERATOR.exec(text.slice(at));
      if (op) {
        tokens.push({
          kind: "operator",
          op: op[1] as AsTyped,
          at: at + op[0].length - op[1].length,
        });
        at += op[0].length;
      }
    } else if (QUOTES.includes(one)) {
      const close = text.indexOf(one, at + 1);
      if (close < 0) {
        throw new OpenQuote(`This ${one} is never closed.`, at);
      }
      tokens.push({
        kind: "piece",
        text: text.slice(at + 1, close),
        quoted: true,
        at,
      });
      at = close + 1;
    } else {
      let end = at;
      while (end < text.length && !BREAKS.test(text[end])) {
        end += 1;
      }
      const word = text.slice(at, end);
      const folded = word.toLowerCase();
      tokens.push(
        KEYWORDS.has(folded)
          ? { kind: folded as Keyword, at }
          : { kind: "piece", text: word, quoted: false, at },
      );
      at = end;
    }
  }
  return tokens;
}

/** A recursive descent over the tokens, one method per level of binding. */
class Parser {
  #tokens: Token[];
  #columns: readonly FilterColumn[];
  #next = 0;
  /** The first bare phrase read that looks like a condition without its brackets. */
  hint: string | undefined;

  constructor(tokens: Token[], columns: readonly FilterColumn[]) {
    this.#tokens = tokens;
    this.#columns = columns;
  }

  or(): FilterNode {
    return this.#joined("or", () => this.and());
  }

  and(): FilterNode {
    return this.#joined("and", () => this.not());
  }

  not(): FilterNode {
    const token = this.#peek();
    if (token?.kind !== "not") {
      return this.primary();
    }
    this.#next += 1;
    this.#followed(token);
    return { kind: "not", of: this.not() };
  }

  primary(): FilterNode {
    const token = this.#peek();
    if (token === undefined) {
      // Only reached past a keyword, which says so itself (`#followed`).
      throw new Error("the parser ran past the end");
    }
    if (token.kind === "(") {
      this.#next += 1;
      if (this.#peek()?.kind === ")") {
        throw new Wrong("These parentheses hold nothing.", token.at);
      }
      const inside = this.or();
      if (this.#peek()?.kind !== ")") {
        throw new Wrong("This ( is never closed.", token.at);
      }
      this.#next += 1;
      return inside;
    }
    if (token.kind === ")") {
      throw new Wrong("This ) closes nothing.", token.at);
    }
    if (token.kind === "column") {
      return this.#condition(token);
    }
    if (token.kind !== "piece") {
      throw new Wrong(`Nothing comes before “${token.kind}”.`, token.at);
    }
    const pieces: string[] = [];
    let bare = true;
    for (let piece = this.#peek(); piece?.kind === "piece"; piece = this.#peek()) {
      if (piece.text === "") {
        // A condition's value may be empty text; a search for nothing finds every row.
        throw new Wrong("This quote holds nothing.", piece.at);
      }
      pieces.push(piece.text);
      bare &&= !piece.quoted;
      this.#next += 1;
    }
    const text = pieces.join(" ");
    if (bare) {
      this.hint ??= this.#meant(text);
    }
    return { kind: "term", text };
  }

  /** Everything is read: anything left over is a stray `)`, or two things with nothing joining them. */
  end(): void {
    const token = this.#peek();
    if (token === undefined) {
      return;
    }
    if (token.kind === ")") {
      throw new Wrong("This ) closes nothing.", token.at);
    }
    throw new Wrong("Put “and” or “or” before this.", token.at);
  }

  /** `[column] op value`, the column found and the value read at its type. */
  #condition(named: Extract<Token, { kind: "column" }>): FilterNode {
    this.#next += 1;
    const column = this.#column(named);
    const op = this.#peek();
    if (op?.kind !== "operator") {
      throw new Wrong(`Put = != > >= < <= ~ or !~ after ${bracketing(named.name)}.`, named.at);
    }
    this.#next += 1;
    const value = this.#peek();
    if (value?.kind !== "piece") {
      throw new Wrong(`Nothing comes after “${op.op}”.`, op.at);
    }
    this.#next += 1;
    const after = this.#peek();
    if (after?.kind === "piece") {
      throw new Wrong("Put “and” or “or” before this, or quote a value that has spaces.", after.at);
    }
    const read = valueAt(column, op, value);
    return op.op === "!~"
      ? {
          kind: "not",
          of: { kind: "condition", column: column.key, op: "~", value: read },
        }
      : { kind: "condition", column: column.key, op: op.op, value: read };
  }

  /**
   * The column a bracketed name means: the first of that name, or of that
   * right file's spelling. Then, for `name#n`, the nth of that name, or the
   * nth whose right file spells it so. An exact name always wins, so a column
   * whose own name is `category#2` keeps it.
   */
  #column(named: Extract<Token, { kind: "column" }>): FilterColumn {
    const exact =
      this.#columns.find((column) => column.name === named.name) ??
      this.#columns.find((column) => column.right_name === named.name);
    if (exact) {
      return exact;
    }
    const nth = /^(.*)#(\d+)$/.exec(named.name);
    const at = nth ? Number(nth[2]) - 1 : -1;
    const found =
      nth &&
      (this.#columns.filter((column) => column.name === nth[1])[at] ??
        this.#columns.filter((column) => rightSpelling(column) === nth[1])[at]);
    if (!found) {
      throw new Wrong(`No column is named “${named.name}”.`, named.at);
    }
    return found;
  }

  /**
   * The hint for a bare phrase holding a column's name, then an operator and a
   * value: at the start of the phrase or of any word in it.
   */
  #meant(phrase: string): string | undefined {
    const starts = [...phrase.matchAll(/(?:^|\s)(?=\S)/g)].map(
      (found) => found.index + found[0].length,
    );
    const column = this.#columns.find(
      (each) =>
        each.name !== "" &&
        starts.some(
          (at) =>
            phrase.startsWith(each.name, at) && MEANT.test(phrase.slice(at + each.name.length)),
        ),
    );
    return column && `Did you mean ${written(column, this.#columns)}?`;
  }

  /** One or more of `operand`, joined by `keyword`: one node however many there are. */
  #joined(keyword: "and" | "or", operand: () => FilterNode): FilterNode {
    const of = [operand()];
    for (let token = this.#peek(); token?.kind === keyword; token = this.#peek()) {
      this.#next += 1;
      this.#followed(token);
      of.push(operand());
    }
    return of.length === 1 ? of[0] : { kind: keyword, of };
  }

  /** A keyword has something after it to work on. */
  #followed(keyword: Token): void {
    const next = this.#peek();
    if (next === undefined || next.kind === ")" || next.kind === "and" || next.kind === "or") {
      throw new Wrong(`Nothing comes after “${keyword.kind}”.`, keyword.at);
    }
  }

  #peek(): Token | undefined {
    return this.#tokens[this.#next];
  }
}

/**
 * A condition's value at its column's type, or why it cannot be.
 *
 * Missing is tested for on any column, and `~` and `!~` look in the drawn text of any
 * column; everything else wants a column whose type it can be read at, and an
 * ordering wants one whose values are ordered — text is refused rather than
 * compared alphabetically, since `2025-12-9` sorts after `2025-12-10` as text.
 */
function valueAt(
  column: FilterColumn,
  op: Extract<Token, { kind: "operator" }>,
  value: Extract<Token, { kind: "piece" }>,
): FilterValue {
  if (column.right_type === undefined) {
    return valueAtType(column.name, column.type, op, value);
  }
  // A comparison's column of two types: read at either, the left's first, so
  // a side that cannot read it leaves it out there (ADR-0062).
  try {
    return valueAtType(column.name, column.type, op, value);
  } catch (wrong) {
    try {
      return valueAtType(column.right_name ?? column.name, column.right_type, op, value);
    } catch {
      throw wrong;
    }
  }
}

/** A condition's value at one [[column type]], `name`'s, or why it cannot be. */
function valueAtType(
  name: string,
  type: ColumnType,
  op: Extract<Token, { kind: "operator" }>,
  value: Extract<Token, { kind: "piece" }>,
): FilterValue {
  const said = value.text;
  if (!value.quoted && said.toLowerCase() === "null") {
    if (op.op === "=" || op.op === "!=") {
      return null;
    }
    throw new Wrong("Only = and != test for null.", value.at);
  }
  if (op.op === "~" || op.op === "!~") {
    return said;
  }
  if (ORDERING.has(op.op) && !ORDERED.has(type)) {
    throw new Wrong(`${name} is ${type}; “${op.op}” needs a number or date column.`, op.at);
  }
  if (type === "integer" || type === "float") {
    if (said.includes(",")) {
      throw new Wrong(`${name} holds numbers: write “${said}” without commas.`, value.at);
    }
    if (!NUMBER.test(said)) {
      throw new Wrong(`${name} holds numbers, and “${said}” is not one.`, value.at);
    }
    const number = Number(said.replaceAll("_", ""));
    // Past 2^53 a whole number is the nearest double, which is another number.
    if (/^[+-]?[\d_]+$/.test(said) && !Number.isSafeInteger(number)) {
      throw new Wrong(
        `${name} holds numbers, and “${said}” is too long to compare exactly.`,
        value.at,
      );
    }
    return number;
  }
  if (type === "boolean") {
    const flag = BOOLEANS.get(said.toLowerCase());
    if (flag === undefined) {
      throw new Wrong(`${name} holds true or false, and “${said}” is neither.`, value.at);
    }
    return flag;
  }
  if (type === "date") {
    const day = dateTime(said);
    if (day === undefined || day.includes("T")) {
      throw new Wrong(`${name} holds dates like 2025-12-09, and “${said}” is not one.`, value.at);
    }
    return day;
  }
  if (type === "datetime") {
    const when = dateTime(said);
    if (when === undefined) {
      throw new Wrong(
        `${name} holds dates and times like 2025-12-09 or '2025-12-09 08:30', and “${said}” is neither.`,
        value.at,
      );
    }
    return when;
  }
  if (type === "text") {
    return said;
  }
  throw new Wrong(
    `${name} is ${type}; “${op.op}” needs a number, date, boolean or text column.`,
    op.at,
  );
}

/**
 * A date as `2025-12-09`, or a date and time as `2025-12-09T08:30:00`: what the
 * engine is sent. Nothing for a day or a time there is not, like 2025-02-30.
 */
function dateTime(said: string): string | undefined {
  const parts = DATE_TIME.exec(said);
  if (!parts) {
    return undefined;
  }
  const [, year, month, day, hour, minute, second = "0", fraction = ""] = parts;
  const [y, m, d] = [Number(year), Number(month), Number(day)];
  const real = new Date(Date.UTC(y, m - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) {
    return undefined;
  }
  const two = (part: string): string => part.padStart(2, "0");
  const date = `${year}-${two(month)}-${two(day)}`;
  if (hour === undefined) {
    return date;
  }
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) {
    return undefined;
  }
  return `${date}T${two(hour)}:${minute}:${two(second)}${fraction}`;
}
