import { spawnSync } from "node:child_process";
import { copyFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { ROOT, runCommand, WORKSPACE } from "./vscode.ts";

/**
 * The files the suite opens, chosen from what the engine's tests already hold
 * rather than made for it (ADR-0050): a specimen's reading is approved in
 * engine/tests/specimens/, so the suite asserts only that the tab shows it.
 */
const SPECIMENS = join(ROOT, "engine", "tests", "specimens");

/**
 * The DataFrame that the debug spec's script and the notebook spec's cell
 * build: a column of each of text, int and float, each as its name, its type
 * and its values. Every value is one no other cell holds, so each is found by
 * its text alone. The values are written into the Python as JSON, which Python
 * reads as the same lists.
 */
export const FRAME_COLUMNS: [string, string, (string | number)[]][] = [
  ["city", "text", ["Lisbon", "Oslo", "Quito"]],
  ["visits", "int", [12, 7, 31]],
  ["rating", "float", [4.5, 3.25, 4.75]],
];

/** A header of three columns and three rows: `1, alice, 10` first. */
export const SHARED_ROWS_CSV = "shared-rows.csv";

export const WRAPPED_FOUR = "first\nsecond\nthird\nfourth";
export const WRAPPED_SEVEN = "one\ntwo\nthree\nfour\nfive\nsix\nseven";
export const WRAPPED_WIDE = Array.from(
  { length: 60 },
  () => "A long descriptive value made of ordinary words",
).join(", ");

/** Two changed rows, one fitting four lines and one exceeding the height cap. */
export async function placeWrappedTextPair(window: Page): Promise<{ left: string; right: string }> {
  const left = "wrapped-text-left.csv";
  const right = "wrapped-text-right.csv";
  writeFileSync(
    join(WORKSPACE, left),
    `id,description\n1,"${WRAPPED_FOUR}"\n2,"${WRAPPED_SEVEN}"\n3,"${WRAPPED_WIDE}"\n4,tail\n`,
  );
  writeFileSync(
    join(WORKSPACE, right),
    `id,description\n1,"red\ngreen\nblue\nblack"\n2,"R1\nR2\nR3\nR4\nR5\nR6\nR7"\n3,"${WRAPPED_WIDE}"\n4,end\n`,
  );
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * Two files with columns that share the name `category`: two on the left and
 * three on the right, so a comparison has a third slot only the right file has.
 * The second `category` says `red` in the first row and `orange` in the second.
 */
export async function placeSharedNames(window: Page): Promise<{ left: string; right: string }> {
  const left = "shared-names-left.csv";
  const right = "shared-names-right.csv";
  writeFileSync(
    join(WORKSPACE, left),
    "id,category,text,category\n1,fruit,apple pie,red\n2,veg,carrot soup,orange\n",
  );
  writeFileSync(
    join(WORKSPACE, right),
    "id,category,text,category,category\n1,fruit,apple pie,red,big\n2,veg,carrot soup,orange,small\n",
  );
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * Two files with two `category` columns, the first near the start and the
 * second after 16 other columns, far off the screen to the right. The right
 * file has one changed cell.
 */
export async function placeWideSharedNames(window: Page): Promise<{ left: string; right: string }> {
  const left = "wide-shared-names-left.csv";
  const right = "wide-shared-names-right.csv";
  const filler = Array.from({ length: 16 }, (_, at) => `filler_${at + 1}`);
  const csv = (last: string): string =>
    [
      ["id", "category", ...filler, "category"],
      ["1", "fruit", ...filler.map(() => "some long text"), "red"],
      ["2", "veg", ...filler.map(() => "some long text"), last],
    ]
      .map((row) => `${row.join(",")}\n`)
      .join("");
  writeFileSync(join(WORKSPACE, left), csv("orange"));
  writeFileSync(join(WORKSPACE, right), csv("green"));
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * Two files wider than any tab: thirty columns, `c01` to `c30`, each with a
 * long value, so the last ones are off the screen when the grid opens. The
 * right file changes one value of `c30`.
 */
export async function placeWidePair(window: Page): Promise<{ left: string; right: string }> {
  const left = "wide-left.csv";
  const right = "wide-right.csv";
  const names = Array.from({ length: 30 }, (_, at) => `c${String(at + 1).padStart(2, "0")}`);
  const row = (id: number, last: string): string =>
    names.map((name, at) => (at === 29 ? last : `${name}-value-of-row-${id}`)).join(",");
  const header = names.join(",");
  writeFileSync(join(WORKSPACE, left), `${header}\n${row(1, "x1")}\n${row(2, "x2")}\n`);
  writeFileSync(join(WORKSPACE, right), `${header}\n${row(1, "y1")}\n${row(2, "x2")}\n`);
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/** Two files whose second and fourth headers are blank, the right one with a changed row. */
export async function placeUnnamedPair(window: Page): Promise<{ left: string; right: string }> {
  const left = "unnamed-left.csv";
  const right = "unnamed-right.csv";
  writeFileSync(join(WORKSPACE, left), "id,,amount,\n1,a,10,x\n2,b,20,y\n");
  writeFileSync(join(WORKSPACE, right), "id,,amount,\n1,a,11,x\n2,b,20,y\n");
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * A small pair keyed on `id`, for Save as: ids 1 and 3 unchanged, 2 changed
 * (its name), 4 removed and 5 added.
 */
export async function placeSavePair(window: Page): Promise<{ left: string; right: string }> {
  const left = "save-left.csv";
  const right = "save-right.csv";
  writeFileSync(
    join(WORKSPACE, left),
    "id,name,price\n1,ann,1.5\n2,bob,2.5\n3,cy,3.5\n4,dee,4.5\n",
  );
  writeFileSync(
    join(WORKSPACE, right),
    "id,name,price\n1,ann,1.5\n2,bobby,2.5\n3,cy,3.5\n5,eve,5.5\n",
  );
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * A small pair whose `price` is text on the left (`gg`) and a number on the
 * right, for the difference file: id 2 changed in `price`, id 3 in `qty`, id
 * 1 the same.
 */
export async function placeMixedSavePair(window: Page): Promise<{ left: string; right: string }> {
  const left = "mixed-left.csv";
  const right = "mixed-right.csv";
  writeFileSync(join(WORKSPACE, left), "id,name,price,qty\n1,ann,1.5,1\n2,bob,gg,2\n3,cy,3.5,3\n");
  writeFileSync(
    join(WORKSPACE, right),
    "id,name,price,qty\n1,ann,1.5,1\n2,bob,2.5,2\n3,cy,3.5,4\n",
  );
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * Two files with a date column `day`, written at midnight as a workbook writes
 * a date, beside a text column `text` of days written with slashes. The grid
 * draws both as ten characters (ADR-0017). The right file changes one `text`.
 */
export async function placeMidnightPair(window: Page): Promise<{ left: string; right: string }> {
  const left = "midnight-left.csv";
  const right = "midnight-right.csv";
  const csv = (last: string): string =>
    `day,text\n2025-08-05 00:00:00,2025/08/05\n2025-08-06 00:00:00,${last}\n`;
  writeFileSync(join(WORKSPACE, left), csv("2025/08/06"));
  writeFileSync(join(WORKSPACE, right), csv("2025/08/07"));
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * A pair of csvs with an integer column, `count`, whose first row holds
 * 897987987 on both sides: the grid draws it `897,987,987` (ADR-0106). A float
 * column, `price`, holds `5.6` and `1234567`: the grid draws the whole one
 * `1,234,567`, without a `.0`.
 */
export async function placeGroupedPair(window: Page): Promise<{ left: string; right: string }> {
  const left = "grouped-left.csv";
  const right = "grouped-right.csv";
  const csv = (last: string): string =>
    `id,count,price\n1,897987987,5.6\n2,${last},1234567\n`;
  writeFileSync(join(WORKSPACE, left), csv("12"));
  writeFileSync(join(WORKSPACE, right), csv("13"));
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * A workbook LibreOffice saved: eight columns of int, text, float and date,
 * three rows, and accented text in them.
 */
export const ORDERS_XLSX = "libreoffice/orders.xlsx";

/**
 * A parquet of one text column and a thousand rows, more than a screenful:
 * `apple_banana_mango0` first and `apple_banana_mango998001` last.
 */
export const FRUIT_PARQUET = "vendored/parquet-testing/delta_length_byte_array.parquet";

/**
 * The two files of the column details mockup: 400 orders each. Their `qty`
 * has 3 values far above its fence of 270 in each file, and the right file
 * has 1 more far below its fence of -160, so a comparison has one far link
 * above and the right file's own link below (ADR-0111).
 */
export const CD_NOTES_LEFT = "cd-notes-a.csv";
export const CD_NOTES_RIGHT = "cd-notes-b.csv";

/** A file Captain Grid does not read: a licence, as text. */
export const LICENSE_TXT = "vendored/parquet-testing/LICENSE.txt";

/**
 * A corpus pair keyed on `order_id`, five rows on the left against three on the
 * right: its recorded verdict is `big-uneven-block.key=order_id.json`.
 */
export const UNEVEN_BLOCK = "big-uneven-block";

/**
 * A corpus pair where `order_id` repeats: three `A-1001` rows on the left
 * against two on the right. Unkeyed, or keyed on the `qty` the engine proposes,
 * the one left over is the middle one (`repeated-key-uneven.json`); keyed on
 * `order_id`, rows pair by order of occurrence and the last one is left over
 * (`repeated-key-uneven.key=order_id.json`).
 */
export const REPEATED_KEY = "repeated-key-uneven";

/**
 * Copy a specimen to the workspace's top level, and give back the name the
 * explorer shows it by. The explorer is refreshed by hand: its watcher can miss
 * a file written just after the window opened.
 */
export async function place(window: Page, specimen: string): Promise<string> {
  const name = basename(specimen);
  copyFileSync(join(SPECIMENS, specimen), join(WORKSPACE, name));
  await runCommand(window, "Refresh Explorer");
  return name;
}

/**
 * Write a corpus pair's two tables into the workspace as workbooks
 * (`e2e/corpus.py`), and give back where each is.
 */
export async function placePair(
  window: Page,
  fixture: string,
): Promise<{ left: string; right: string }> {
  const left = join(WORKSPACE, `${fixture}-left.xlsx`);
  const right = join(WORKSPACE, `${fixture}-right.xlsx`);
  const written = spawnSync(
    "uv",
    ["run", "python", join(ROOT, "e2e", "corpus.py"), fixture, left, right],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (written.status !== 0) {
    throw new Error(`Writing ${fixture} as xlsx failed:\n${written.stdout}${written.stderr}`);
  }
  await runCommand(window, "Refresh Explorer");
  return { left, right };
}

/**
 * Write a workbook of a sheet for each of `sheets` into the workspace
 * (`e2e/sheets.py`), each sheet's one row saying `on <its name>`, and give back
 * the name the explorer shows it by. A sheet given as `name=a,b` holds those
 * columns instead, two rows of each cell saying its column and row (`a 1`).
 */
export async function placeSheets(
  window: Page,
  name: string,
  sheets: readonly string[],
): Promise<string> {
  const written = spawnSync(
    "uv",
    ["run", "python", join(ROOT, "e2e", "sheets.py"), join(WORKSPACE, name), ...sheets],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (written.status !== 0) {
    throw new Error(`Writing ${name} failed:\n${written.stdout}${written.stderr}`);
  }
  await runCommand(window, "Refresh Explorer");
  return name;
}

/**
 * Write a parquet into the workspace as one written from a sheet with a title
 * row: its stored names are `Sales report` and `column_2`, and its real names,
 * `id` and `name`, are its first row, over `1, ann` and `2, bob` (ADR-0078).
 * Where `name` ends in `.arrow`, `.feather` or `.ipc`, it is an Arrow file of
 * the same rows, and where it ends in `.jsonl` or `.ndjson`, JSON lines of
 * them. Give back the name the explorer shows it by.
 */
export async function placeTitledTyped(window: Page, name: string): Promise<string> {
  return placeTyped(
    window,
    name,
    "{'Sales report': ['id', '1', '2'], 'column_2': ['name', 'ann', 'bob']}",
  );
}

/**
 * Write a typed file into the workspace with the columns `frame` says, a
 * Python dict polars makes a frame from, by the writer `name`'s extension
 * names, as `placeTitledTyped` does. Give back the name the explorer shows it by.
 */
export async function placeTyped(window: Page, name: string, frame: string): Promise<string> {
  const written = spawnSync(
    "uv",
    [
      "run",
      "python",
      "-c",
      `import sys, polars as pl; f = pl.DataFrame(${frame}); path = sys.argv[1]; ` +
        "(f.write_ipc if path.endswith(('.arrow', '.feather', '.ipc')) " +
        "else f.write_ndjson if path.endswith(('.jsonl', '.ndjson')) else f.write_parquet)(path)",
      join(WORKSPACE, name),
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (written.status !== 0) {
    throw new Error(`Writing ${name} failed:\n${written.stdout}${written.stderr}`);
  }
  await runCommand(window, "Refresh Explorer");
  return name;
}

/**
 * A pair of parquet files of `rows` rows keyed on `id`, equal but for the
 * last row of the right file: more rows than an Excel sheet holds, which Save
 * as strikes Excel through for. Polars writes them in one pass.
 */
export async function placeBigPair(
  window: Page,
  rows: number,
): Promise<{ left: string; right: string }> {
  const left = "big-left.parquet";
  const right = "big-right.parquet";
  await placeTyped(window, left, `{'id': range(${rows}), 'name': ['a'] * ${rows}}`);
  await placeTyped(window, right, `{'id': range(${rows}), 'name': ['a'] * ${rows - 1} + ['b']}`);
  return { left, right };
}

/**
 * A pair of parquet files taller and wider than any tab: thirty columns, `c01`
 * to `c30`, of two hundred rows. A value says its column and row (`c01 r0`),
 * but the last row's `c30` is `x` on the left and `y` on the right.
 */
export async function placeTallWidePair(window: Page): Promise<{ left: string; right: string }> {
  const frame = (last: string): string =>
    "{f'c{n:02}': [f'c{n:02} r{r}' for r in range(199)] + " +
    `[f'c{n:02} r199' if n < 30 else '${last}'] for n in range(1, 31)}`;
  const left = await placeTyped(window, "tall-wide-left.parquet", frame("x"));
  const right = await placeTyped(window, "tall-wide-right.parquet", frame("y"));
  return { left, right };
}

/**
 * A workbook Save as wrote, read back: its sheets, its first sheet's frozen
 * cell, filters, rows, hidden columns, and each conditional format's cells and
 * colour (its fill, or its underline's colour where it has no fill).
 */
export type Workbook = {
  sheets: string[];
  frozen: string | null;
  filters: boolean;
  rows: unknown[][];
  hidden: string[];
  colours: [string, string][];
};

/** Read the workbook at `path` with openpyxl: a date comes back as a date, a number as a number. */
export function readWorkbook(path: string): Workbook {
  const read = spawnSync(
    "uv",
    [
      "run",
      "python",
      "-c",
      "import sys, json, openpyxl; b = openpyxl.load_workbook(sys.argv[1]); s = b.worksheets[0]; " +
        "print(json.dumps({'sheets': b.sheetnames, 'frozen': s.freeze_panes, " +
        "'filters': bool(s.auto_filter.ref) or any(t.autoFilter is not None for t in s.tables.values()), " +
        "'rows': [list(r) for r in s.iter_rows(values_only=True)], " +
        "'hidden': [k for k, d in s.column_dimensions.items() if d.hidden], " +
        "'colours': [[str(f.sqref), (r.dxf.fill.bgColor.rgb if r.dxf.fill else r.dxf.border.bottom.color.rgb)] " +
        "for f in s.conditional_formatting for r in f.rules]}, default=str))",
      path,
    ],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (read.status !== 0) {
    throw new Error(`Reading ${path} failed:\n${read.stdout}${read.stderr}`);
  }
  return JSON.parse(read.stdout) as Workbook;
}

/** A CSV of `rows` rows, each `id` its own and `value` what `valued` says of it. */
export function longCsv(rows: number, valued: (id: number) => string = (id) => `v${id}`): string {
  const lines = Array.from({ length: rows }, (_, at) => `${at + 1},${valued(at + 1)}`);
  return `id,value\n${lines.join("\n")}\n`;
}

/** A frame with one column of each type that has a glyph, for `placeTyped`: `text`, `int`, `float`, `date`, `datetime`, `time`, `bool` and `nested`. */
export const EACH_TYPE_FRAME =
  "{'text': ['a'], 'int': [1], 'float': [1.5], " +
  "'date': [__import__('datetime').date(2024, 1, 2)], " +
  "'datetime': [__import__('datetime').datetime(2024, 1, 2, 3, 4)], " +
  "'time': [__import__('datetime').time(3, 4)], 'bool': [True], 'nested': [{'x': 1}]}";

/** The columns of `EACH_TYPE_FRAME`, in order. */
export const EACH_TYPE_COLUMNS = ["text", "int", "float", "date", "datetime", "time", "bool", "nested"];
