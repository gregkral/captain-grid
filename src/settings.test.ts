/**
 * The [[rule]]s and [[epsilon]] as the user's settings hold them.
 *
 * Against a stand-in for `WorkspaceConfiguration.get`, so what is asserted is
 * what a comparison opened under those settings would be compared by; and
 * against the manifest, because VS Code shows the defaults it declares and the
 * reader has to fall back to the same ones.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  EXACT_NUMBERS_SETTING,
  FIRST_ROW_SETTING,
  ROW_NUMBERS_SETTING,
  RENAMED,
  SETTINGS,
  comparing,
  firstRow,
  moves,
  readingOldNames,
  reading,
  rowNumbers,
  sameSettings,
  underSettings,
} from "./settings.ts";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));

/** A configuration holding exactly these values, and nothing else. */
const holding =
  (values: Record<string, unknown>) =>
  (name: string): unknown =>
    values[name];

describe("the comparison settings", () => {
  test("say the engine's own defaults when nobody has set anything", () => {
    assert.deepEqual(comparing(holding({})), {
      rules: {
        whitespace: true,
        blank_kinds: true,
        date_format: true,
        case_only: false,
      },
      epsilon: 0.00001,
    });
  });

  test("turn each rule on or off by its own setting", () => {
    const said = comparing(
      holding({
        "unimportant.surroundingSpaces": false,
        "unimportant.emptyAgainstMissing": false,
        "unimportant.dateFormat": false,
        "unimportant.capitalization": true,
      }),
    );
    assert.deepEqual(said.rules, {
      whitespace: false,
      blank_kinds: false,
      date_format: false,
      case_only: true,
    });
  });

  test("take an epsilon of zero as exact equality, not as unset", () => {
    assert.equal(comparing(holding({ numberTolerance: 0 })).epsilon, 0);
  });

  test("fall back to the default for a value that is not one", () => {
    const said = comparing(holding({ numberTolerance: -1, "unimportant.capitalization": "yes" }));
    assert.equal(said.epsilon, 0.00001);
    assert.equal(said.rules.case_only, false);
    assert.equal(comparing(holding({ numberTolerance: "0.1" })).epsilon, 0.00001);
  });

  test("override what a remembered profile says about rules and epsilon, and nothing else", () => {
    const settings = comparing(holding({ numberTolerance: 0.5 }));
    const kept = {
      key: ["id"],
      ignored: [],
      rules: { whitespace: false },
      epsilon: 0,
      spine: "left",
      origin: "chosen" as const,
    };
    assert.deepEqual(underSettings(kept, settings), { ...kept, ...settings });
    assert.deepEqual(underSettings(undefined, settings), settings);
  });

  test("read the tolerance from its plain name, not from epsilon", () => {
    assert.equal(comparing(holding({ epsilon: 0.5 })).epsilon, 0.00001);
  });

  test("say whether a comparison is already under them, whatever order its rules come in", () => {
    const settings = comparing(holding({}));
    const reordered = {
      rules: Object.fromEntries(Object.entries(settings.rules).reverse()),
      epsilon: settings.epsilon,
    };
    assert.equal(sameSettings(reordered, settings), true);
    assert.equal(sameSettings({ ...settings, epsilon: 0 }, settings), false);
    assert.equal(
      sameSettings({ ...settings, rules: { ...settings.rules, case_only: true } }, settings),
      false,
    );
  });
});

describe("a renamed setting", () => {
  /** An `inspect` over these values, set per scope by setting name. */
  const set =
    (values: Record<string, { globalValue?: unknown; workspaceValue?: unknown }>) =>
    (name: string) =>
      values[name];

  test("is read under its old name while only the old name is set, so no value is lost before it moves", () => {
    const values = { epsilon: 0.5, numberTolerance: 0.00001 };
    const get = (name: string): unknown => values[name as keyof typeof values];
    const only = readingOldNames(get, set({ epsilon: { workspaceValue: 0.5 } }));
    assert.equal(comparing(only).epsilon, 0.5);
    const both = readingOldNames(
      get,
      set({
        epsilon: { globalValue: 0.5 },
        numberTolerance: { globalValue: 0.00001 },
      }),
    );
    assert.equal(comparing(both).epsilon, 0.00001);
    assert.equal(comparing(readingOldNames(get, set({}))).epsilon, 0.00001);
  });

  test("moves a value set under the old name to the new one, in each scope it is set", () => {
    assert.deepEqual(moves(set({ epsilon: { globalValue: 0, workspaceValue: 0.5 } })), [
      { from: "epsilon", to: "numberTolerance", scope: "global", value: 0 },
      {
        from: "epsilon",
        to: "numberTolerance",
        scope: "workspace",
        value: 0.5,
      },
    ]);
  });

  test("keeps a value already set under the new name, and only removes the old one", () => {
    assert.deepEqual(
      moves(
        set({
          epsilon: { globalValue: 0 },
          numberTolerance: { globalValue: 0.1 },
        }),
      ),
      [{ from: "epsilon", to: "numberTolerance", scope: "global" }],
    );
  });

  test("moves the capitalisation rule to its American spelling, as STE spells it", () => {
    assert.deepEqual(moves(set({ "unimportant.capitalisation": { globalValue: true } })), [
      {
        from: "unimportant.capitalisation",
        to: "unimportant.capitalization",
        scope: "global",
        value: true,
      },
    ]);
    const get = (name: string): unknown =>
      name === "unimportant.capitalisation" ? true : undefined;
    const only = readingOldNames(get, set({ "unimportant.capitalisation": { globalValue: true } }));
    assert.equal(comparing(only).rules.case_only, true);
  });

  test("moves nothing when the old name is not set", () => {
    assert.deepEqual(moves(set({})), []);
    assert.deepEqual(moves(set({ epsilon: {} })), []);
  });
});

describe("the reading settings", () => {
  const off = { CAPTAIN_GRID_EXACT_WORKBOOK_NUMBERS: "0" };

  test("tell the engine exact workbook numbers are off when nobody has turned them on", () => {
    assert.deepEqual(reading(holding({})), off);
    assert.deepEqual(reading(holding({ exactWorkbookNumbers: false })), off);
  });

  test("name exact workbook numbers to the engine when they are on", () => {
    assert.deepEqual(reading(holding({ exactWorkbookNumbers: true })), {
      CAPTAIN_GRID_EXACT_WORKBOOK_NUMBERS: "1",
    });
  });

  test("take a value that is not a boolean as off", () => {
    assert.deepEqual(reading(holding({ exactWorkbookNumbers: "true" })), off);
  });
});

describe("the row-number setting", () => {
  test("numbers the rows when nobody has turned it off", () => {
    assert.equal(rowNumbers(holding({})), true);
    assert.equal(rowNumbers(holding({ rowNumbers: true })), true);
  });

  test("numbers nothing when it is off", () => {
    assert.equal(rowNumbers(holding({ rowNumbers: false })), false);
  });

  test("take a value that is not a boolean as on", () => {
    assert.equal(rowNumbers(holding({ rowNumbers: "false" })), true);
  });
});

describe("the first row's number", () => {
  test("is 1, as Excel counts, when nobody has set another", () => {
    assert.equal(firstRow(holding({})), 1);
  });

  test("is -1, 0 or 1 as a developer sets it", () => {
    for (const first of [-1, 0, 1]) {
      assert.equal(firstRow(holding({ firstRowNumber: first })), first);
    }
  });

  test("takes any other value as 1", () => {
    for (const value of [2, -2, 0.5, "0", null]) {
      assert.equal(firstRow(holding({ firstRowNumber: value })), 1, String(value));
    }
  });
});

describe("the manifest's settings", () => {
  const declared = manifest.contributes.configuration.properties as Record<
    string,
    { default: unknown; description: string }
  >;
  const readme = readFileSync("README.md", "utf8");
  const limitations = readme.slice(readme.indexOf("## Known limitations"));

  test("declare every setting the reader reads, at the default it falls back to", () => {
    const defaults = comparing(holding({}));
    for (const { name, rule } of SETTINGS.rules) {
      assert.equal(declared[`captainGrid.${name}`]?.default, defaults.rules[rule], name);
    }
    assert.equal(declared[`captainGrid.${SETTINGS.epsilon}`]?.default, defaults.epsilon);
    assert.equal(declared[`captainGrid.${EXACT_NUMBERS_SETTING}`]?.default, false);
    assert.equal(declared[`captainGrid.${ROW_NUMBERS_SETTING}`]?.default, rowNumbers(holding({})));
    assert.equal(declared[`captainGrid.${FIRST_ROW_SETTING}`]?.default, firstRow(holding({})));
  });

  test("hide each renamed setting behind a note that names its new name", () => {
    for (const [from, to] of Object.entries(RENAMED)) {
      const old = declared[`captainGrid.${from}`] as {
        deprecationMessage?: string;
      };
      assert.match(old?.deprecationMessage ?? "", new RegExp(`captainGrid\\.${to}`), from);
    }
  });

  test("say each one applies to a comparison, since the viewer's gear opens them too", () => {
    for (const [name, { description }] of Object.entries(declared)) {
      assert.match(description, /comparison/i, name);
    }
  });

  test("say each one in at most two sentences of STE's descriptive length, plus where it applies", () => {
    const MOST_SENTENCES = 2;
    const MOST_WORDS = 25; // In ASD-STE100, a descriptive sentence has at most 25 words.
    for (const [name, { description }] of Object.entries(declared)) {
      const sentences = description.split(/(?<=\.)\s+/).filter((s) => !s.startsWith("Applies to "));
      assert.ok(sentences.length <= MOST_SENTENCES, `${name} has ${sentences.length} sentences`);
      for (const sentence of sentences) {
        const words = sentence.split(/\s+/).length;
        assert.ok(words <= MOST_WORDS, `${name} has a sentence of ${words} words: ${sentence}`);
      }
    }
  });

  test("leave why workbook numbers lose digits, and what reading them in full costs, to the README", () => {
    assert.doesNotMatch(declared[`captainGrid.${EXACT_NUMBERS_SETTING}`].description, /calamine/);
    assert.match(limitations, /calamine/);
    assert.match(limitations, /0\.333333333\b/);
    assert.match(limitations, /60% slower/);
  });

  test("leave the known limitations to the README, since a setting that sets nothing still shows an edit link", () => {
    assert.ok(!("captainGrid.knownLimitations" in declared));
    assert.match(limitations, /^## Known limitations/);
    assert.match(limitations, /#N\/A/, "an error cell reads as empty (file-robustness ticket 17)");
    assert.match(
      limitations,
      /1904-01-11 15:10:10/,
      "a duration cell reads as a date from its workbook's epoch (file-robustness ticket 21)",
    );
  });

  test("put the gear that opens them on a comparison's and a viewer's title bar", () => {
    const item = manifest.contributes.menus["editor/title"].find(
      (entry: { command: string }) => entry.command === "captainGrid.openSettings",
    );
    assert.ok(item, "captainGrid.openSettings is not on the editor title bar");
    assert.match(item.group, /^navigation/);
    assert.match(item.when, /activeWebviewPanelId == captainGrid\.comparison/);
    assert.match(item.when, /activeWebviewPanelId == captainGrid\.viewerPanel/);
    const command = manifest.contributes.commands.find(
      (entry: { command: string }) => entry.command === "captainGrid.openSettings",
    );
    assert.equal(command.icon, "$(gear)");
  });
});
