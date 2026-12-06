/**
 * The two ways into a [[viewer]] that are more than one file clicked: a
 * selection of many, and the palette's picker.
 *
 * What is decided here is which paths get a viewer and when the user is asked
 * first; the tabs themselves are VS Code's, so the opener is a fake that
 * records what it was handed and the confirmation is a fake that answers.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { viewSelection } from "./viewing.ts";

/** A selection opened against a user who answers `answer`, and what was asked and opened. */
async function select(paths: readonly string[], answer = true) {
  const asked: string[] = [];
  const opened: string[][] = [];
  await viewSelection(paths, {
    confirm: async (question) => {
      asked.push(question);
      return answer;
    },
    open: async (chosen) => {
      opened.push([...chosen]);
    },
  });
  return { asked, opened: opened.flat() };
}

const files = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `/data/part-${index}.parquet`);

describe("viewSelection", () => {
  test("opens one viewer per tabular file, in the order the explorer handed them", async () => {
    const { opened, asked } = await select(["/data/b.csv", "/data/a.xlsx", "/data/c.parquet"]);
    assert.deepEqual(opened, ["/data/b.csv", "/data/a.xlsx", "/data/c.parquet"]);
    assert.deepEqual(asked, []);
  });

  test("opens the one file a single right-click hands over", async () => {
    assert.deepEqual((await select(["/data/a.csv"])).opened, ["/data/a.csv"]);
  });

  test("ignores folders and files the viewer does not read", async () => {
    const { opened } = await select(["/data", "/data/a.csv", "/data/notes.txt", "/data/b.xls"]);
    assert.deepEqual(opened, ["/data/a.csv", "/data/b.xls"]);
  });

  test("reads the extension whatever its case", async () => {
    assert.deepEqual((await select(["/data/A.CSV"])).opened, ["/data/A.CSV"]);
  });

  test("opens a file selected twice once", async () => {
    assert.deepEqual((await select(["/data/a.csv", "/data/a.csv"])).opened, ["/data/a.csv"]);
  });

  test("opens nothing, and asks nothing, when nothing selected is tabular", async () => {
    assert.deepEqual(await select(["/data", "/data/notes.txt"]), { asked: [], opened: [] });
  });

  test("opens five without asking", async () => {
    const { asked, opened } = await select(files(5));
    assert.deepEqual(asked, []);
    assert.equal(opened.length, 5);
  });

  test("asks before six, naming the count", async () => {
    const { asked, opened } = await select(files(6));
    assert.deepEqual(asked, ["Open 6 viewers?"]);
    assert.equal(opened.length, 6);
  });

  test("counts only the tabular files when it asks", async () => {
    const { asked } = await select(["/data", "/data/notes.txt", ...files(40)]);
    assert.deepEqual(asked, ["Open 40 viewers?"]);
  });

  test("opens none when the user declines", async () => {
    const { asked, opened } = await select(files(40), false);
    assert.deepEqual(asked, ["Open 40 viewers?"]);
    assert.deepEqual(opened, []);
  });
});
