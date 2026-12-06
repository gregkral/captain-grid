/**
 * The group a ⋮ menu starts with when several columns are selected, away from
 * the DOM: when it shows, which items it holds, how many columns each changes,
 * and when an item is the undo.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { NOTHING } from "./selecting.ts";
import type { GridSelection } from "./selecting.ts";
import { selectedColumnsGroup } from "./selected-columns.ts";
import type { GroupRoles } from "./selected-columns.ts";

const LAYOUT = ["id", "name", "city", "price", "date"];

/** The columns `keys` selected from their headers, and nothing else. */
function columns(...keys: string[]): GridSelection {
  return { ...NOTHING, columns: new Set(keys) };
}

describe("the selected columns' group in a ⋮ menu", () => {
  test("is not there with one column selected", () => {
    const group = selectedColumnsGroup({
      selection: columns("name"),
      column: "name",
      layout: LAYOUT,
      pinned: [],
    });

    assert.equal(group, undefined);
  });

  test("is not there on the ⋮ of a column that is not selected", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "city"),
      column: "name",
      layout: LAYOUT,
      pinned: [],
    });

    assert.equal(group, undefined);
  });

  test("is not there with a block of cells selected", () => {
    const group = selectedColumnsGroup({
      selection: {
        ...NOTHING,
        cells: {
          side: "left",
          rows: { order: "", from: 0, to: 4 },
          columns: ["id", "name", "city"],
          start: { at: { alignment: 0, sorted: 0 }, column: "id", order: "" },
          end: { at: { alignment: 4, sorted: 4 }, column: "city" },
        },
      },
      column: "name",
      layout: LAYOUT,
      pinned: [],
    });

    assert.equal(group, undefined);
  });

  test("counts the selected columns and not the selected rows", () => {
    const group = selectedColumnsGroup({
      selection: { ...columns("id", "name"), rows: [{ order: "", from: 0, to: 9 }] },
      column: "name",
      layout: LAYOUT,
      pinned: [],
    });

    assert.deepEqual(group?.[1]?.keys, ["id", "name"]);
  });

  test("pins and hides every selected column, in their order on screen", () => {
    const group = selectedColumnsGroup({
      selection: columns("price", "id", "city"),
      column: "city",
      layout: LAYOUT,
      pinned: [],
    });

    assert.deepEqual(group, [
      { action: "pin", keys: ["id", "city", "price"], undo: false, disabled: undefined },
      { action: "hide", keys: ["id", "city", "price"], undo: false, disabled: undefined },
    ]);
  });

  test("pins only the selected columns not pinned yet, and hides them all", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "city", "price"),
      column: "id",
      layout: ["city", "id", "name", "price", "date"],
      pinned: ["city"],
    });

    assert.deepEqual(group, [
      { action: "pin", keys: ["id", "price"], undo: false, disabled: undefined },
      { action: "hide", keys: ["city", "id", "price"], undo: false, disabled: undefined },
    ]);
  });

  test("unpins them all when every selected column is pinned", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "city"),
      column: "id",
      layout: ["city", "id", "name", "price", "date"],
      pinned: ["city", "id"],
    });

    assert.deepEqual(group?.[0], {
      action: "pin",
      keys: ["city", "id"],
      undo: true,
      disabled: undefined,
    });
  });

  test("has no key or ignore where roles are not offered", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "name"),
      column: "name",
      layout: LAYOUT,
      pinned: [],
      roles: undefined,
    });

    assert.deepEqual(
      group?.map(({ action }) => action),
      ["pin", "hide"],
    );
  });
});

describe("the selected columns' group in a comparison with roles offered", () => {
  /** The roles of a comparison: `key` and `ignored` columns, and none in one file only. */
  function roles(key: string[], ignored: string[] = []): GroupRoles {
    return { key, ignored, oneSided: new Map() };
  }

  test("adds to the key and ignores before it pins and hides", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "name", "city"),
      column: "name",
      layout: LAYOUT,
      pinned: [],
      roles: roles([]),
    });

    assert.deepEqual(
      group?.map(({ action }) => action),
      ["key", "ignore", "pin", "hide"],
    );
  });

  test("adds to the key only the selected columns not in it yet", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "name", "city"),
      column: "name",
      layout: LAYOUT,
      pinned: [],
      roles: roles(["id"], ["city"]),
    });

    assert.deepEqual(group?.[0], {
      action: "key",
      keys: ["name", "city"],
      undo: false,
      disabled: undefined,
    });
  });

  test("removes them all from the key when every selected column is a key column", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "name"),
      column: "name",
      layout: LAYOUT,
      pinned: [],
      roles: roles(["name", "id", "date"]),
    });

    assert.deepEqual(group?.[0], {
      action: "key",
      keys: ["id", "name"],
      undo: true,
      disabled: undefined,
    });
  });

  test("ignores a key column with the others", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "name", "city"),
      column: "name",
      layout: LAYOUT,
      pinned: [],
      roles: roles(["id"], ["city"]),
    });

    assert.deepEqual(group?.[1], {
      action: "ignore",
      keys: ["id", "name"],
      undo: false,
      disabled: undefined,
    });
  });

  test("stops ignoring them all when every selected column is ignored", () => {
    const group = selectedColumnsGroup({
      selection: columns("city", "date"),
      column: "date",
      layout: LAYOUT,
      pinned: [],
      roles: roles([], ["date", "city"]),
    });

    assert.deepEqual(group?.[1], {
      action: "ignore",
      keys: ["city", "date"],
      undo: true,
      disabled: undefined,
    });
  });

  test("offers the key with a one-sided column but cannot press it, and says why", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "name", "city", "price"),
      column: "id",
      layout: LAYOUT,
      pinned: [],
      roles: {
        key: [],
        ignored: [],
        oneSided: new Map([
          ["price", { name: "Price", side: "right" }],
          ["city", { name: "City", side: "left" }],
        ]),
      },
    });

    assert.deepEqual(group?.[0], {
      action: "key",
      keys: ["id", "name", "city", "price"],
      undo: false,
      disabled: "City is only in the left file, so it cannot be a key column.",
    });
    assert.deepEqual(
      group?.slice(1).map(({ keys, disabled }) => [keys.length, disabled]),
      [
        [4, undefined],
        [4, undefined],
        [4, undefined],
      ],
    );
  });

  test("counts every selected column on the key it cannot press, a key column too", () => {
    const group = selectedColumnsGroup({
      selection: columns("id", "name", "city"),
      column: "id",
      layout: LAYOUT,
      pinned: [],
      roles: {
        key: ["id"],
        ignored: [],
        oneSided: new Map([["city", { name: "City", side: "right" }]]),
      },
    });

    assert.deepEqual(group?.[0], {
      action: "key",
      keys: ["id", "name", "city"],
      undo: false,
      disabled: "City is only in the right file, so it cannot be a key column.",
    });
  });
});
