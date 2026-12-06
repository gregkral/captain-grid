/**
 * Which of the three entry points the explorer's context menu offers, which is
 * decided entirely by the manifest and so is asserted against the manifest.
 *
 * A highlight of several files has already said which files, so the two-step
 * route that builds a pair one file at a time has nothing left to ask and is
 * not offered, and the one-step route is offered in its place at any count —
 * the selection can hold items the user cannot see, so the count of items is
 * not the count of files they meant (ADR-0037). The clauses are read as text
 * because that is what VS Code reads.
 *
 * Every extension a clause or an "Open with" pattern names is held to the
 * selection's list, `TABULAR`, so a format is added there and missed nowhere.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BINARY_TABLES,
  TABULAR,
  TEXT_TABLES,
  TEXT_TABLE_VIEWER_TYPE,
  VIEWER_TYPE,
} from "./selection.ts";
import { DIFFERENCE_KEYS, TAB_KEYS } from "./view/keys.ts";
import { COLUMN_MENU, GRID_MENU, SWAP_SIDES } from "./view/messages.ts";

const manifest = JSON.parse(
  // npm runs the tests from the package root, which is where the manifest is.
  readFileSync("package.json", "utf8"),
);

/** The `when` clause of a Captain Grid tab in front: a comparison or a viewer. */
const TABS =
  "activeWebviewPanelId == captainGrid.comparison || activeWebviewPanelId == captainGrid.viewerPanel";

const clause = (command: string): string => {
  const item = manifest.contributes.menus["explorer/context"].find(
    (entry: { command: string }) => entry.command === command,
  );
  assert.ok(item, `${command} is not on the explorer's context menu`);
  return item.when as string;
};

describe("workspace trust", () => {
  test("the extension runs in a folder that is not trusted, and says what it leaves out", () => {
    const { supported, description } = manifest.capabilities.untrustedWorkspaces;
    assert.equal(supported, "limited");
    assert.match(description, /reads no file content until the folder is trusted/);
  });
});

/** `TABULAR` as a clause or a pattern spells an extension: without its dot, sorted. */
const offered = TABULAR.map((extension) => extension.slice(1)).sort();

/** The extensions a clause's `resourceExtname` regex names, sorted. */
const extensionsIn = (when: string): string[] => {
  const extensions = /resourceExtname =~ \/\\\.\((?<listed>[a-z|]+)\)\$\//.exec(when);
  assert.ok(extensions?.groups, when);
  return extensions.groups.listed.split("|").sort();
};

describe("the explorer's context menu", () => {
  test("offers the two-step route only when one item is highlighted", () => {
    assert.match(clause("captainGrid.selectForCompare"), /!listMultiSelection/);
    assert.match(clause("captainGrid.compareWithSelected"), /!listMultiSelection/);
  });

  test("offers the one-step route whenever several are, not only at exactly two", () => {
    const when = clause("captainGrid.compareSelected");
    assert.match(when, /(?<!!)listMultiSelection/);
    assert.doesNotMatch(when, /listDoubleSelection/);
  });

  test("asks every entry point for a file Captain Grid reads, by each extension the selection's list names", () => {
    for (const command of [
      "captainGrid.selectForCompare",
      "captainGrid.compareWithSelected",
      "captainGrid.compareSelected",
    ]) {
      assert.deepEqual(extensionsIn(clause(command)), offered, command);
    }
  });

  test("names no extension, on any menu, but those in the selection's list", () => {
    const items: { command: string; when?: string }[] = Object.values(
      manifest.contributes.menus,
    ).flat() as { command: string; when?: string }[];
    for (const { command, when } of items) {
      if (when && /resourceExtname/.test(when)) {
        assert.deepEqual(extensionsIn(when), offered, command);
      }
    }
  });
});

describe("opening a viewer from the explorer", () => {
  test("offers Open with Captain Grid on one highlighted file and on many", () => {
    const when = clause("captainGrid.openViewer");
    assert.doesNotMatch(when, /listMultiSelection|listDoubleSelection/);
    assert.match(when, /!explorerResourceIsFolder/);
  });

  test("still offers Compare Selected beside it on several", () => {
    assert.match(clause("captainGrid.compareSelected"), /(?<!!)listMultiSelection/);
  });

  test("asks for a file the viewer opens, and names each extension it does", () => {
    assert.deepEqual(extensionsIn(clause("captainGrid.openViewer")), offered);
  });

  test("is labelled with the product's name", () => {
    const command = manifest.contributes.commands.find(
      (entry: { command: string }) => entry.command === "captainGrid.openViewer",
    );
    assert.equal(command.title, "Open with Captain Grid");
  });

  test("offers Captain Grid: Viewer in the palette, and the explorer's entry only in the explorer", () => {
    const palette = manifest.contributes.menus.commandPalette;
    const hidden = (command: string) =>
      palette.some(
        (entry: { command: string; when?: string }) =>
          entry.command === command && entry.when === "false",
      );
    assert.ok(hidden("captainGrid.openViewer"));
    assert.ok(!hidden("captainGrid.pickViewer"));
    // Under the id *Open with Captain Grid…* had, so a binding on it holds.
    const command = manifest.contributes.commands.find(
      (entry: { command: string }) => entry.command === "captainGrid.pickViewer",
    );
    assert.equal(command.title, "Viewer");
    assert.equal(command.category, "Captain Grid");
    assert.ok(
      !manifest.contributes.commands.some(
        (one: { title: string }) => one.title === "Open with Captain Grid…",
      ),
    );
  });

  const patterns = (editor: { selector: { filenamePattern: string }[] }) =>
    editor.selector.map((entry) => entry.filenamePattern).sort();
  const spelled = (extensions: readonly string[]) =>
    extensions.map((extension) => `*${extension}`).sort();

  test("opens a binary table in the viewer by default, under the view type settings already name", () => {
    assert.equal(VIEWER_TYPE, "captainGrid.viewer");
    const binary = manifest.contributes.customEditors.find(
      (editor: { viewType: string }) => editor.viewType === VIEWER_TYPE,
    );
    // A plain string: `diffEditor` stays VS Code's, and the tab watcher takes the diff.
    assert.equal(binary.priority, "default");
    assert.deepEqual(patterns(binary), spelled(BINARY_TABLES));
  });

  test("offers the viewer for a text table under Open With… only", () => {
    const text = manifest.contributes.customEditors.find(
      (editor: { viewType: string }) => editor.viewType === TEXT_TABLE_VIEWER_TYPE,
    );
    assert.equal(text.priority, "option");
    assert.equal(text.displayName, "Captain Grid");
    assert.deepEqual(patterns(text), spelled(TEXT_TABLES));
  });

  test("a format is a binary table or a text table, never both", () => {
    assert.deepEqual([...TEXT_TABLES, ...BINARY_TABLES].sort(), [...TABULAR].sort());
  });

  test("offers Captain Grid once for each format under Open With…", () => {
    const named = manifest.contributes.customEditors.flatMap(patterns).sort();
    assert.deepEqual(named, spelled(TABULAR));
    assert.equal(manifest.contributes.customEditors.length, 2);
  });
});

describe("opening a snapshot from the debugger's Variables pane", () => {
  const entry = () => {
    const item = manifest.contributes.menus["debug/variables/context"]?.find(
      (one: { command: string }) => one.command === "captainGrid.snapshotViewer",
    );
    assert.ok(item, "captainGrid.snapshotViewer is not on the Variables pane's context menu");
    return item as { when: string };
  };

  test("is offered by the variable's type alone, on each type a snapshot is taken of", () => {
    // Jupyter's data-viewer mark is not asked for: Jupyter puts it only on
    // sessions that started after Jupyter activated, so a run begun before any
    // Python file was opened had no entry on its DataFrames.
    const when = entry().when;
    assert.doesNotMatch(when, /debugProtocolVariableMenuContext/);
    const types = /^variableType =~ \/\^\((?<listed>[A-Za-z|]+)\)\$\/$/.exec(when);
    assert.ok(types?.groups, when);
    assert.deepEqual(types.groups.listed.split("|").sort(), ["DataFrame", "LazyFrame", "Series"]);
  });

  test("is labelled as the explorer's entry is, and kept out of the palette", () => {
    const command = manifest.contributes.commands.find(
      (one: { command: string }) => one.command === "captainGrid.snapshotViewer",
    );
    assert.equal(command.title, "Open with Captain Grid");
    assert.ok(
      manifest.contributes.menus.commandPalette.some(
        (one: { command: string; when?: string }) =>
          one.command === "captainGrid.snapshotViewer" && one.when === "false",
      ),
    );
  });
});

describe("comparing two snapshots from the debugger's Variables pane", () => {
  const variables = () => manifest.contributes.menus["debug/variables/context"];
  const clauseOf = (command: string): string => {
    const item = variables().find((one: { command: string }) => one.command === command);
    assert.ok(item, `${command} is not on the Variables pane's context menu`);
    return item.when as string;
  };
  const opened = () => clauseOf("captainGrid.snapshotViewer");

  test("offers Select for Compare on every variable Open with Captain Grid is offered on", () => {
    assert.equal(clauseOf("captainGrid.selectVariableForCompare"), opened());
  });

  test("offers Compare with Selected on those same variables, once one has been selected", () => {
    assert.equal(
      clauseOf("captainGrid.compareWithSelectedVariable"),
      `captainGrid.hasSelectedVariable && (${opened()})`,
    );
  });

  test("is labelled as the explorer's two-step route is, and kept out of the palette", () => {
    const title = (command: string) =>
      manifest.contributes.commands.find((one: { command: string }) => one.command === command)
        .title;
    assert.equal(
      title("captainGrid.selectVariableForCompare"),
      title("captainGrid.selectForCompare"),
    );
    assert.equal(
      title("captainGrid.compareWithSelectedVariable"),
      title("captainGrid.compareWithSelected"),
    );
    for (const command of [
      "captainGrid.selectVariableForCompare",
      "captainGrid.compareWithSelectedVariable",
    ]) {
      assert.ok(
        manifest.contributes.menus.commandPalette.some(
          (one: { command: string; when?: string }) =>
            one.command === command && one.when === "false",
        ),
        `${command} is in the palette`,
      );
    }
  });
});

describe("opening a snapshot from a notebook's variables views", () => {
  const debugClause = () =>
    manifest.contributes.menus["debug/variables/context"].find(
      (one: { command: string }) => one.command === "captainGrid.snapshotViewer",
    ).when as string;

  test("offers Open with Captain Grid in the Notebook Variables view on a polars or pandas frame, by its full type", () => {
    // The view is handed the Jupyter extension's full type, module and all
    // (2025.9's `getFullType`), where the debugger's pane has the bare name.
    const item = manifest.contributes.menus["notebook/variables/context"]?.find(
      (one: { command: string }) => one.command === "captainGrid.snapshotViewer",
    );
    assert.ok(
      item,
      "captainGrid.snapshotViewer is not on the Notebook Variables view's context menu",
    );
    const pattern = /^variableType =~ \/(?<source>.+)\/$/.exec(item.when)?.groups?.source;
    assert.ok(pattern, item.when);
    const offered = new RegExp(pattern);
    for (const type of [
      "polars.dataframe.frame.DataFrame",
      "polars.lazyframe.frame.LazyFrame",
      "polars.series.series.Series",
      "pandas.core.frame.DataFrame",
    ]) {
      assert.match(type, offered);
    }
    for (const type of [
      "int",
      "str",
      "DataFrame",
      "pyspark.sql.dataframe.DataFrame",
      "polars.Expr",
    ]) {
      assert.doesNotMatch(type, offered);
    }
  });

  test("is one data viewer of the Jupyter pane, for each type the menus offer it on", () => {
    const viewers: { command: string; title: string; dataTypes: string[] }[] =
      manifest.contributes.jupyterVariableViewers;
    assert.equal(viewers.length, 1);
    const [viewer] = viewers;
    assert.equal(viewer.command, "captainGrid.snapshotViewer");
    assert.equal(viewer.title, "Open with Captain Grid");
    const listed = /\((?<types>[A-Za-z|]+)\)/.exec(debugClause())?.groups?.types.split("|");
    assert.deepEqual([...viewer.dataTypes].sort(), listed?.sort());
  });
});

describe("comparing two snapshots from the Notebook Variables view", () => {
  const clauseOf = (command: string): string => {
    const item = manifest.contributes.menus["notebook/variables/context"]?.find(
      (one: { command: string }) => one.command === command,
    );
    assert.ok(item, `${command} is not on the Notebook Variables view's context menu`);
    return item.when as string;
  };
  const opened = () => clauseOf("captainGrid.snapshotViewer");

  test("offers Select for Compare on every variable Open with Captain Grid is offered on", () => {
    assert.equal(clauseOf("captainGrid.selectVariableForCompare"), opened());
  });

  test("offers Compare with Selected on those same variables, once one has been selected", () => {
    // The debugger's pane shares the one selection, so a notebook's `df` is
    // offered a comparison with one selected at a breakpoint.
    assert.equal(
      clauseOf("captainGrid.compareWithSelectedVariable"),
      `captainGrid.hasSelectedVariable && (${opened()})`,
    );
  });
});

describe("the difference cursor's commands", () => {
  const command = (name: string) =>
    manifest.contributes.commands.find((one: { command: string }) => one.command === name);

  test("are not in the editor title bar: the tab's own bar draws their arrows, beside the counts (ADR-0069)", () => {
    const titled = new Set(
      manifest.contributes.menus["editor/title"].map((one: { command: string }) => one.command),
    );
    assert.ok(!titled.has("captainGrid.previousDifference"));
    assert.ok(!titled.has("captainGrid.nextDifference"));
  });

  test("are off where the cursor would have to wrap to go on (ADR-0012)", () => {
    assert.equal(
      command("captainGrid.previousDifference").enablement,
      "captainGrid.hasPreviousDifference",
    );
    assert.equal(command("captainGrid.nextDifference").enablement, "captainGrid.hasNextDifference");
  });

  test("are bound to the keys the bar's arrows name in their tooltips", () => {
    const key = (name: string) =>
      manifest.contributes.keybindings.find((one: { command: string }) => one.command === name)
        ?.key;
    assert.equal(key("captainGrid.nextDifference"), DIFFERENCE_KEYS.next);
    assert.equal(key("captainGrid.previousDifference"), DIFFERENCE_KEYS.previous);
  });
});

describe("the tab's keys (ADR-0093)", () => {
  /** A tab in front, and the focus in no side bar, no panel and no secondary side bar. */
  const IN_THE_TAB = `(${TABS}) && !sideBarFocus && !panelFocus && !auxiliaryBarFocus`;
  const bound = (command: string) =>
    manifest.contributes.keybindings.filter(
      (one: { command: string }) => one.command === command,
    ) as { key: string; mac?: string; when: string }[];

  for (const [name, chord] of Object.entries(TAB_KEYS)) {
    const command = `captainGrid.${name}`;

    test(`bind ${command} to the chord the page names, Cmd on a Mac, while the focus is in a Captain Grid tab`, () => {
      assert.deepEqual(bound(command), [
        { command, key: chord, mac: chord.replace(/^ctrl\+/, "cmd+"), when: IN_THE_TAB },
      ]);
    });

    test(`put ${command} in the palette, for a Captain Grid tab only`, () => {
      const titled = manifest.contributes.commands.find(
        (one: { command: string }) => one.command === command,
      );
      assert.ok(titled?.title, command);
      assert.equal(titled?.category, "Captain Grid");
      const palette = manifest.contributes.menus.commandPalette.find(
        (one: { command: string }) => one.command === command,
      );
      assert.equal(palette?.when, TABS);
    });
  }

  test("leave Show Rows and Show Columns bindable, with no key and out of the palette", () => {
    for (const command of ["captainGrid.showRows", "captainGrid.showColumns"]) {
      assert.ok(
        manifest.contributes.commands.some((one: { command: string }) => one.command === command),
        command,
      );
      assert.deepEqual(bound(command), []);
      const palette = manifest.contributes.menus.commandPalette.find(
        (one: { command: string }) => one.command === command,
      );
      assert.equal(palette?.when, "false");
    }
  });

  test("leave Ctrl+1 and Ctrl+2 (Cmd on a Mac) to VS Code's editor groups", () => {
    const chords = new Set(
      manifest.contributes.keybindings
        .filter((one: { command: string }) => one.command.startsWith("captainGrid."))
        .flatMap((one: { key: string; mac?: string }) => [one.key, one.mac]),
    );
    for (const taken of ["ctrl+1", "ctrl+2", "cmd+1", "cmd+2"]) {
      assert.ok(!chords.has(taken), taken);
    }
  });
});

describe("a new comparison from the palette", () => {
  const command = () =>
    manifest.contributes.commands.find(
      (one: { command: string }) => one.command === "captainGrid.compareTwoFiles",
    );

  test("is Captain Grid: New Comparison, under the id Compare Two Files... had, so a binding on it holds", () => {
    assert.equal(command()?.title, "New Comparison");
    assert.equal(command()?.category, "Captain Grid");
    assert.ok(
      !manifest.contributes.commands.some((one: { title: string }) =>
        one.title.startsWith("Compare Two Files"),
      ),
    );
  });

  test("is not hidden from the palette", () => {
    assert.ok(
      !manifest.contributes.menus.commandPalette.some(
        (one: { command: string }) => one.command === "captainGrid.compareTwoFiles",
      ),
    );
  });
});

describe("Swap Sides", () => {
  const COMPARISON = "activeWebviewPanelId == captainGrid.comparison";
  const command = () =>
    manifest.contributes.commands.find(
      (one: { command: string }) => one.command === "captainGrid.exchangeSides",
    );

  test("is named by the one string the tab says it with, and has no icon, as no menu draws it", () => {
    assert.equal(command()?.title, SWAP_SIDES);
    assert.equal(command()?.category, "Captain Grid");
    assert.equal(command()?.icon, undefined);
  });

  test("is off in the palette while the tab cannot exchange", () => {
    assert.equal(command()?.enablement, "captainGrid.canExchange");
  });

  test("is not in the editor title bar: the tab draws it on the path row's divider (ADR-0070)", () => {
    const titled = manifest.contributes.menus["editor/title"].map(
      (one: { command: string }) => one.command,
    );
    assert.deepEqual(titled, [
      "captainGrid.openAsText",
      "captainGrid.help",
      "captainGrid.openSettings",
    ]);
  });

  test("is in the palette for a comparison tab, with no key of its own", () => {
    const palette = manifest.contributes.menus.commandPalette.find(
      (one: { command: string }) => one.command === "captainGrid.exchangeSides",
    );
    assert.equal(palette?.when, COMPARISON);
    assert.ok(
      !manifest.contributes.keybindings.some(
        (one: { command: string }) => one.command === "captainGrid.exchangeSides",
      ),
    );
  });
});

describe("Help", () => {
  const command = () =>
    manifest.contributes.commands.find(
      (one: { command: string }) => one.command === "captainGrid.help",
    );
  const titled = () =>
    manifest.contributes.menus["editor/title"] as {
      command: string;
      when: string;
      group: string;
    }[];

  test("is Captain Grid: Help, with a ? icon", () => {
    assert.equal(command()?.title, "Help");
    assert.equal(command()?.category, "Captain Grid");
    assert.equal(command()?.icon, "$(question)");
  });

  test("is in the title bar of a viewer and a comparison, just left of the Settings gear (ADR-0072)", () => {
    const help = titled().find((one) => one.command === "captainGrid.help");
    const gear = titled().find((one) => one.command === "captainGrid.openSettings");
    assert.equal(help?.when, TABS);
    assert.equal(gear?.when, TABS);
    const order = (group = "") => Number(group.split("@")[1]);
    assert.equal(help?.group.split("@")[0], gear?.group.split("@")[0]);
    assert.equal(order(help?.group), order(gear?.group) - 1);
  });

  test("is in the palette for a viewer and a comparison only", () => {
    const palette = manifest.contributes.menus.commandPalette.find(
      (one: { command: string }) => one.command === "captainGrid.help",
    );
    assert.equal(palette?.when, TABS);
  });
});

describe("Open as Text", () => {
  const command = () =>
    manifest.contributes.commands.find(
      (one: { command: string }) => one.command === "captainGrid.openAsText",
    );
  const titled = () =>
    manifest.contributes.menus["editor/title"] as {
      command: string;
      when: string;
      group: string;
    }[];

  test("is Captain Grid: Open as Text, with a go-to-file icon", () => {
    assert.equal(command()?.title, "Open as Text");
    assert.equal(command()?.category, "Captain Grid");
    assert.equal(command()?.icon, "$(go-to-file)");
  });

  test("is in a viewer's title bar while it holds a text table, just left of Help (ADR-0076)", () => {
    const text = titled().find((one) => one.command === "captainGrid.openAsText");
    const help = titled().find((one) => one.command === "captainGrid.help");
    assert.equal(
      text?.when,
      "activeWebviewPanelId == captainGrid.viewerPanel && captainGrid.textTableInFront",
    );
    const order = (group = "") => Number(group.split("@")[1]);
    assert.equal(text?.group.split("@")[0], help?.group.split("@")[0]);
    assert.equal(order(text?.group), order(help?.group) - 1);
  });

  test("is not in the palette", () => {
    const palette = manifest.contributes.menus.commandPalette.find(
      (one: { command: string }) => one.command === "captainGrid.openAsText",
    );
    assert.equal(palette?.when, "false");
  });
});

describe("the grid's context menu", () => {
  const ITEMS = ["captainGrid.showFullValue", "captainGrid.copySelection", "captainGrid.copyRow"];
  const items = () =>
    manifest.contributes.menus["webview/context"] as { command: string; when: string }[];
  const titled = (command: string) =>
    manifest.contributes.commands.find((one: { command: string }) => one.command === command);

  test("names its items by the words the tab holds, the same in a viewer and a comparison", () => {
    assert.equal(titled("captainGrid.showFullValue")?.title, GRID_MENU.showFullValue);
    assert.equal(titled("captainGrid.copySelection")?.title, GRID_MENU.copySelection);
    assert.equal(titled("captainGrid.copyRow")?.title, GRID_MENU.copyRow);
  });

  test("is offered in a comparison and in a viewer, on what the view says was right-clicked", () => {
    const when = (command: string) => items().find((item) => item.command === command)?.when ?? "";
    for (const command of ITEMS) {
      assert.match(when(command), /webviewId == 'captainGrid\.comparison'/, command);
      assert.match(when(command), /webviewId == 'captainGrid\.viewerPanel'/, command);
    }
    assert.match(when("captainGrid.showFullValue"), /captainGridMenu == 'value'/);
    assert.match(when("captainGrid.copySelection"), /\(value\|row\|header\)/);
    assert.match(when("captainGrid.copyRow"), /\(value\|row\)\$/);
  });

  test("keeps its items out of the palette, where nothing was right-clicked", () => {
    const palette = manifest.contributes.menus.commandPalette as {
      command: string;
      when: string;
    }[];
    for (const command of ITEMS) {
      assert.equal(palette.find((item) => item.command === command)?.when, "false", command);
    }
  });
});

/**
 * The small words Title Case leaves in lower case after the first word, as
 * VS Code's own commands do ("Go to Definition", "Copy as Path").
 */
const SMALL = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

/**
 * Whether `words` is in Title Case. A quoted name, such as 'captain-grid', is kept as it
 * is spelled, and a count, as in "Pin 3 Columns", stays a number.
 */
function isTitleCase(words: string): boolean {
  return words
    .replace(/'[^']*'/g, "Name")
    .split(" ")
    .every((word, at) => /^[A-Z0-9]/.test(word) || (at > 0 && SMALL.has(word)));
}

describe("every menu item and command title", () => {
  test("is in Title Case, as VS Code's own menus are", () => {
    const said = [
      ...manifest.contributes.commands.map((one: { title: string }) => one.title),
      ...Object.values(GRID_MENU),
      ...Object.values(COLUMN_MENU).map((said) => (typeof said === "string" ? said : said(3))),
    ];
    assert.deepEqual(
      said.filter((title) => !isTitleCase(title)),
      [],
    );
  });

  test("the check reads a sentence-case item as wrong", () => {
    assert.equal(isTitleCase("Sort ascending"), false);
    assert.equal(isTitleCase("Add to Key"), true);
    assert.equal(isTitleCase("Pin 3 Columns"), true);
  });
});
