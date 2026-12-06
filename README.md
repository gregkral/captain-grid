# Captain Grid

See what changed between two data files, row by row and cell by cell, side by side, in VS Code. CSV, Parquet, Excel, Arrow and JSON lines.

Select two files in the Explorer and choose **Captain Grid: Compare Selected**. Or compare a file with its version in git, or two DataFrames in a Jupyter notebook. Captain Grid is also a fast viewer for one file.

![A comparison of two order files. Changed cells are red on the left and green on the right, a removed row and an added row are marked, and the unchanged rows collapse.](https://raw.githubusercontent.com/gregkral/captain-grid/main/media/readme/compare.png)

## Install

Install Captain Grid from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=gregkral.captain-grid): search for **Captain Grid** in the Extensions view, or run:

```bash
code --install-extension gregkral.captain-grid
```

VS Code then updates Captain Grid for you.

On a machine with no access to the Marketplace, download the `.vsix` file from the [latest release on GitHub](https://github.com/gregkral/captain-grid/releases/latest). Then run **Extensions: Install from VSIX...** in VS Code, or run:

```bash
code --install-extension captain-grid-<version>.vsix
```

Use the name of the file that you downloaded. A `.vsix` install does not update by itself: install each new release again.

Tell us what works and what does not on [GitHub Issues](https://github.com/gregkral/captain-grid/issues).

## Compare

Select two files in the Explorer and choose **Captain Grid: Compare Selected**, run **Captain Grid: New Comparison** and choose a file for each side, or use **Select for Compare** on one and **Compare with Selected** on the other. **Open Changes** on a tabular file under git opens a comparison too.

In a Jupyter notebook, compare two DataFrames, or a DataFrame with a file, from a cell:

```python
import captain_grid

captain_grid.compare(df_before, df_after)
captain_grid.compare(df_clean, "data/raw.parquet")
```

A comparison tab opens when the cell runs, with the first argument on the left. Each side is a polars DataFrame, Series or LazyFrame, or a pandas DataFrame or Series, as it was when the cell ran. A side can also be a path to a file, as a `str` or a `pathlib.Path`, relative to the kernel's working folder. That side is the file, as in any comparison: you can point it at another file, and Captain Grid tells you when the file changes on disk. The cell's output has an **Open comparison** button that opens the tab again while the kernel still holds the frames. A notebook opened again opens no tab by itself. To take the frames again, run the cell again.

- **Rows match by key.** Captain Grid proposes a key column for you; set your own, or several, from a column's header. See [How rows are matched](#how-rows-are-matched).
- **Ignore columns.** Mark columns to exclude them from row matching; their differences are treated as unimportant rather than removed from the comparison.
- **Columns match by name**, so a column added or moved in one file doesn't throw the rest out of line.
- **All or only the differences.** A comparison opens on **All**, every row. Click **Differences** in the bar to see only the changed, added and removed rows; the unchanged rows collapse into runs that say how many rows they hold. Columns with no difference are hidden, so you can focus on what's different.
- **Jump between differences** with Next and Previous Difference. The margins show where the differences are in the file.
- **Sort, filter and pin columns**, as in the viewer (see the filter bar below). Click a column's difference count to see only the rows that differ in that column.
- **Act on several columns at once**: select columns (Cmd-click or Shift-click their headers), then use any selected column's `⋮` menu to add them all to the key, ignore, pin or hide them. To act on one column, select only that column.
- **Ignore what doesn't matter**: padding, capitalization, the same date written two ways, an empty cell against a missing one, small numeric differences. Open Captain Grid Settings to turn these rules on or off. The differences they cover are still marked so you know they're there.
- `007` and `7` are the same value: numbers compare as numbers, whatever their text.

### How rows are matched

Before Captain Grid can show what changed, it must find which row in the left file is the same row in the right file. It does this in one of two ways.

**With a key.** A key column holds a value that identifies each row, for example an order number. Captain Grid pairs the rows that have the same key value, in any order. Two rows with the same key are the same row, and each difference between them is a changed cell. A key value that only one file has is an added or a removed row. You can set more than one key column, for example `region` and `order_id` together.

**The key that Captain Grid proposes.** When you open a pair of files for the first time, Captain Grid looks for a key for you. A column can be the key only when its values are unique and not empty in *both* files. Captain Grid counts uniqueness after its rules, so `007` and `7` count as one value. Of these columns, it takes the leftmost one that pairs at least half of the rows of the smaller file and holds values shaped like identifiers (whole numbers or UUIDs). When no column does all of this, it takes the column that pairs the most rows. When no column is unique in both files, or none pairs any row, Captain Grid proposes no key. A proposed key shows faded in its header, so you can see that Captain Grid chose it and you did not. Captain Grid proposes one column only. It never proposes a key made of several columns.

**Without a key.** When there is no key, Captain Grid matches rows by their content:

1. It finds the *anchor rows*: a row that is the same in every compared column in both files, and that occurs only one time in each file.
2. Where two anchors cross (a row moved up or down), it keeps the largest set of anchors that stay in order on both sides.
3. Between two anchors, it pairs the remaining rows in their order and compares them cell by cell. A row left over on one side is an added or a removed row.

This works well when the two files are mostly the same. When the files have few rows in common, Captain Grid has few anchors, and it must pair the rows between them only by their order. The comparison then shows a note that tells you this.

**For the best result, set the key columns yourself.** You know what identifies a row in your data, and Captain Grid can only guess. A column can be unique by chance, for example a timestamp or an amount, and a wrong key pairs rows that are not the same row. Without a key, an edited row can show as one row removed and one row added. Choose **Add to Key** from a column's `⋮` menu, add more columns when one column does not identify a row, then press **Apply**. To add several columns in one step, select them (Cmd-click or Shift-click their headers) and choose **Add N Columns to Key** from the `⋮` menu of one of them. Captain Grid remembers your key for this pair of files and does not propose a key for it again.

## Filter bar

Both the viewer and a comparison have a filter box in their bar, after **Rows · Columns** (and in a comparison, after the status switch, **All · Differences**). Press Ctrl+F (Cmd+F on a Mac), type, and press Enter. While a filter is on, the box is blue.

- A word, such as `harrow`, finds the rows that hold it in any cell, ignoring case.
- `[qty] > 5`, `[customer] ~ glenn` or `[status] = null` test one column. Type `[` to pick a column.
- Combine them with `and`, `or`, `not` and parentheses. The `?` inside the box shows every form while the box has the focus.
- Empty the box to show every row again.

In a comparison, the filter is asked of each file on its own. A row is shown when the left file's row matches or the right file's row does, and its partner is shown beside it. While a filter is on, every matching row is shown, changed or not, and Next and Previous Difference stay among them.

## View

Open any supported file with **Open with Captain Grid** from the Explorer or the editor tab.

A click opens Parquet, Excel (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`), `.ods` and Arrow (`.arrow`, `.feather`, `.ipc`) files in Captain Grid by default. CSV, TSV and JSON lines still open as text. To change this, run **Configure default editor** (**Reopen Editor With…** in the editor tab's menu).

- Scroll anywhere in the file at once, top to bottom.
- **Global row search**: Type a keyword and instantly get all rows that match this word in *any* cell.
- Filter rows by typing a filter on a specific column.
- Sort by one or more columns.
- **Column stats**: Click a column's type, or choose **Stats** from its `⋮` menu, to see how many values are missing or distinct. A text column also shows its most common values and patterns. A number or date column shows its range and how its values spread across it. The stats count only the rows that your filter shows.
- Pin columns so they stay on screen while you scroll sideways.
- **Hide columns** to clean up your view and focus on what matters.
- **Act on several columns at once**: select columns (Cmd-click or Shift-click their headers), then use any selected column's `⋮` menu to pin or hide them all. To act on one column, select only that column.
- Copy a selection and paste it straight into a spreadsheet.
- Choose Captain Grid's interactive viewer for polars or pandas DataFrame and Series outputs in a Jupyter notebook. To choose the viewer for one output, use **Change Presentation** on it. For all notebooks, use the `notebook.displayOrder` setting.
- **Row numbers** show the number of each row in its file. By default, the header row is 1 and the first data row is 2. If you count rows from 0 or -1, set `captainGrid.firstRowNumber`. The rows that Captain Grid reads do not change.

## Fast and light on memory

A Parquet file of 1 million rows and 50 columns opens almost instantly, and you can scroll at once to the middle or the very end. You don't wait for the file to load first, and you don't page through it a chunk at a time. A comparison of two such files is also quick, a little slower than the viewer.

Speed is not our only aim. Captain Grid must not fill your laptop's memory, so we measure the memory as carefully as the time. A file of 900,000 rows and 54 columns opens in about 0.3 GB, and a comparison of two such files stays under 2 GB. The engine reads only the rows that you see, gives back the memory it frees at once, and stops when you close the tab.

You can see this yourself. The status bar at the bottom of VS Code shows how much RAM each Captain Grid tab uses. We added it because we think memory is important, and we want you to see how much Captain Grid uses and know that it stays small.

## For agents

An agent can open a Captain Grid tab for you, and get back a short summary of what it shows. Use it to see what an agent did to a data file.

- **Copilot** has three tools: `#captain-grid_view`, `#captain-grid_compare` and `#captain-grid_compare_changes`. Ask for example: *"Change the discount in orders.csv, then show me what changed."* Copilot asks you once before a tool runs.
- **Claude Code, Codex and other agents in a terminal** run the `captain-grid` command. It is on PATH in every VS Code terminal. For a terminal outside VS Code, run **Captain Grid: Install 'captain-grid' Command in PATH** first.

```bash
captain-grid view orders.csv               # open a viewer
captain-grid compare old.csv new.csv       # compare two files
captain-grid changes orders.csv            # compare with the version in git (HEAD)
captain-grid --help                        # every option, and the reply
```

In Claude Code, ask for example: *"Fix the dates in orders.csv, then use captain-grid to show me what changed."* Claude runs `captain-grid changes orders.csv`, the comparison opens in VS Code, and Claude reads the summary: how many rows changed, were added or were removed, and in which columns.

The command prints JSON with counts and column names. It never holds a cell value, so your data does not go into the agent's context.

To tell your agents about the command, run **Captain Grid: Add Agent Instructions**. It adds one line to each of your workspace's `AGENTS.md` and `CLAUDE.md` that is there, so that Codex, which reads `AGENTS.md`, and Claude Code, which reads `CLAUDE.md`, both see it. When neither file is there, it makes a new `AGENTS.md`. When `CLAUDE.md` is a link to `AGENTS.md`, or imports it with `@AGENTS.md`, only `AGENTS.md` gets the line. It never writes to `.github/copilot-instructions.md`. Captain Grid never asks you about this. It writes the line only when you run the command, or click the button on the notice after the install, for example **Add to AGENTS.md and CLAUDE.md**. Or copy the line yourself:

```markdown
- To show the user a tabular file (CSV, Excel, Parquet and more), run `captain-grid view <file>`. To show what changed, run `captain-grid compare <old> <new>`, or `captain-grid changes <file>` to compare with git's HEAD. Each opens a Captain Grid tab in VS Code and prints a JSON summary with counts and column names, never a cell value. For your own checks, add `--no-tab`: you get the same JSON and no tab opens. Open a tab only when the user must see the file or the change. See `captain-grid --help`.
```

## Supported files

| Format | Extensions |
| --- | --- |
| Delimited text | `.csv`, `.tsv` |
| Excel and spreadsheets | `.xlsx`, `.xlsm`, `.xlsb`, `.xls`, `.ods` |
| Parquet | `.parquet` |
| Arrow / Feather | `.arrow`, `.feather`, `.ipc` |
| JSON lines | `.ndjson`, `.jsonl` |

When Captain Grid guesses a delimited file's delimiter or text encoding wrong, change it from **Read as** on the tab's bar. **Other…** takes any one-character delimiter or any text encoding Python knows.

## You don't need Python

Captain Grid runs on polars, which is a Python library, but you don't need Python on your machine. The first time you use Captain Grid it downloads its own Python environment with [uv](https://docs.astral.sh/uv/), separate from any Python you already have. That first run needs an internet connection (about 90 MB) and takes from about 10 seconds to a few minutes. It happens once.

If something goes wrong, **Captain Grid: Show Engine Log** shows what the engine said. If the environment gets into a bad state, run **Captain Grid: Rebuild Python Environment**.

## Platforms

Captain Grid needs desktop VS Code 1.95 or later, on Linux, Windows or macOS, x64 or Arm.

- **Tested:** Linux, Windows and macOS. The tests run on all three. The UI tests drive the real VS Code on Linux and on Windows.
- **Not tested yet:** Remote - SSH, Dev Containers, WSL and GitHub Codespaces. If you use Captain Grid in one of them, please tell us on [GitHub Issues](https://github.com/gregkral/captain-grid/issues) what works and what does not.
- **Not supported:** VS Code in the browser (vscode.dev, github.dev).

## Known limitations

- **Workbook error cells read as empty.** `#N/A`, `#DIV/0!` and other errors read as an empty cell, so two different errors compare as the same.
- **Workbook duration cells read as dates.** A time like `255:10:10`, formatted `[hh]:mm:ss`, reads as `1900-01-10 15:10:10`, or as `1904-01-11 15:10:10` in a workbook saved in the 1904 date system. Two workbooks that differ only in date system then show that cell as changed.
- **Workbook numbers are rounded to nine decimal places by default.** The engine that reads workbooks, calamine, rounds each number to nine decimal places. Thus `1e-10` reads as `0` and `1/3` reads as `0.333333333`. Turn on `captainGrid.exactWorkbookNumbers` to read all the digits. Captain Grid then reads each sheet again as numbers, and workbooks open about 60% slower. A comparison still ignores differences within `captainGrid.numberTolerance` (default `0.00001`). To see smaller differences, lower `captainGrid.numberTolerance` too. CSV and Parquet files always keep all their digits.
- **The first cell run in a new notebook kernel isn't drawn by Captain Grid.** The display hook is installed after Captain Grid first sees the kernel, so rerun that cell to get the inline viewer. Later runs, including after a kernel restart, are drawn. For a cell ending in a dataframe variable, **Open 'df' with Captain Grid** on its status bar opens a viewer tab instead. For the same reason, `import captain_grid` works from the second cell run in a new kernel. Pylance underlines the import as unresolved: this is expected, because the module exists only in the kernel.

## Privacy Policy
We respect your privacy. Captain Grid does not collect any personal information, telemetry, or usage metrics. No data is ever sent to third parties.

## Build from source

Install these first:

- [Node.js](https://nodejs.org/) 26, the version that CI uses.
- [uv](https://docs.astral.sh/uv/). It installs the Python 3.14 that the engine and its tests use.
- GNU make. On Windows, run the commands in Git Bash.

Then, from a clone:

```bash
npm ci          # install the build tools
make check      # run every gate: locks, lint, tests, typecheck and build
make build      # bundle the extension into dist/
make package    # build the .vsix
make install    # build the .vsix and install it into VS Code
```

To run the extension from source without installing it, build it and open an Extension Development Host:

```bash
make build
code --extensionDevelopmentPath="$PWD"
```

`make watch` builds `dist/` again each time you save. `make help` lists the targets.

## Development

We make changes to this repo with Claude Code and two plugins. `CLAUDE.md` gives the workflow.

- **mattpocock-skills** is the flow for each change: grill, spec, tickets, implement and review.
- **ui-ux-pro-max** is for UI mockups (the `ui-ux-pro-max:design` skill). The mattpocock-skills flow implements them.

`.claude/settings.json` declares the two plugins, so Claude Code offers to install them when you trust the folder. To install them yourself, run these commands in Claude Code:

```
/plugin marketplace add mattpocock/skills
/plugin install mattpocock-skills@mattpocock
/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill
/plugin install ui-ux-pro-max@ui-ux-pro-max-skill
```

These commands install the newest version of each plugin. `.claude/settings.json` pins mattpocock-skills to `v1.3.1` and ui-ux-pro-max to `v2.15.0`.

You need the plugins only for the agent workflow. You do not need them to build or test.

## Contributing

Issues are welcome on [GitHub Issues](https://github.com/gregkral/captain-grid/issues). When a file does not open, use **Report this file** on the notice. It opens a GitHub issue with the structure of the file, never its contents. You see the full report before you send it.

We do not accept pull requests at this time.

## License

MIT. See [LICENSE](LICENSE).
