/**
 * Which kind of session a variable handed to a snapshot command belongs to,
 * told by its shape alone: the debugger's Variables pane, VS Code's Notebook
 * Variables view and the cell's status bar, and the Jupyter extension's
 * Variables pane each hand over something different.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { clickedVariable } from "./clicked-variable.ts";

const NOTEBOOK = "file:///work/analysis.ipynb";

describe("clickedVariable", () => {
  test("a debug variable keeps its session and the whole variable the debugger handed", () => {
    const variable = {
      name: "df",
      evaluateName: "self.df",
      value: "shape: (3, 3)",
      type: "DataFrame",
    };
    assert.deepEqual(clickedVariable({ sessionId: "s1", container: {}, variable }), {
      kind: "debug",
      sessionId: "s1",
      variable,
    });
  });

  test("a debug variable with no session named is taken in the one in focus", () => {
    assert.deepEqual(clickedVariable({ variable: { name: "df" } }), {
      kind: "debug",
      sessionId: undefined,
      variable: { name: "df" },
    });
  });

  test("the Notebook Variables view's variable is its notebook's, evaluated by its expression", () => {
    const clicked = {
      source: NOTEBOOK,
      name: "a",
      value: "shape: (3, 3)",
      type: "DataFrame",
      expression: "frames['a']",
      language: "python",
      extensionId: "ms-toolsai.jupyter",
    };
    assert.deepEqual(clickedVariable(clicked), {
      kind: "notebook",
      notebook: { uri: NOTEBOOK },
      variable: { name: "a", evaluateName: "frames['a']" },
    });
  });

  test("the cell status bar's variable is handed as the Notebook Variables view's is", () => {
    assert.deepEqual(clickedVariable({ source: NOTEBOOK, name: "df" }), {
      kind: "notebook",
      notebook: { uri: NOTEBOOK },
      variable: { name: "df", evaluateName: undefined },
    });
  });

  test("the Jupyter pane's variable names its notebook by the path of its file", () => {
    const fileName = { $mid: 1, scheme: "file", path: "/work/analysis.ipynb" };
    assert.deepEqual(clickedVariable({ name: "df", type: "DataFrame", fileName, value: "…" }), {
      kind: "notebook",
      notebook: { path: "/work/analysis.ipynb" },
      variable: { name: "df" },
    });
  });

  test("the Jupyter pane's file may come as a path", () => {
    assert.deepEqual(clickedVariable({ name: "df", type: "DataFrame", fileName: "/w/a.ipynb" }), {
      kind: "notebook",
      notebook: { path: "/w/a.ipynb" },
      variable: { name: "df" },
    });
  });

  test("the Jupyter pane's variable with no file is the active notebook's", () => {
    assert.deepEqual(clickedVariable({ name: "df", type: "DataFrame" }), {
      kind: "notebook",
      notebook: {},
      variable: { name: "df" },
    });
  });

  test("nothing, or something without a name, is no variable", () => {
    for (const clicked of [undefined, null, "df", {}, { variable: {} }, { source: NOTEBOOK }]) {
      assert.equal(clickedVariable(clicked), undefined, JSON.stringify(clicked));
    }
  });
});
