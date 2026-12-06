/**
 * The Columns page away from the DOM. A small fake of the document stands in
 * for the browser: only the calls that the page and its tables make.
 *
 * - Before the tab holds its file or its comparison. The UI suite cannot stop
 *   a tab at that moment, so this is the one check that each stats table then
 *   shows its header row only: no body row, no sentence, and no stats asked.
 * - The one selected cell: what a click, a double-click and each key select,
 *   and when the [[column details]] open and close.
 * - The row the page opens on, and what a copy puts on the clipboard.
 */
import { test, describe, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { ColumnsView } from "./columns-view.ts";
import type { ColumnsHost } from "./columns-view.ts";
import type { Clock } from "./loading.ts";
import type { Column } from "./messages.ts";
import type { ColumnStats } from "../engine/viewer.ts";

/** The event that the fake hands to a listener. */
type FakeEvent = {
  type: string;
  target: FakeElement;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  preventDefault(): void;
};
type Listener = (event: FakeEvent) => void;

/** An element's classes. */
class FakeClasses {
  readonly names = new Set<string>();

  add(...names: string[]): void {
    for (const name of names) {
      this.names.add(name);
    }
  }

  remove(...names: string[]): void {
    for (const name of names) {
      this.names.delete(name);
    }
  }

  toggle(name: string, force?: boolean): boolean {
    const on = force ?? !this.names.has(name);
    if (on) {
      this.names.add(name);
    } else {
      this.names.delete(name);
    }
    return on;
  }

  contains(name: string): boolean {
    return this.names.has(name);
  }
}

/** The element that has the focus, as `document.activeElement` says it. */
let focused: FakeElement | null = null;

/** An element: its tag, its classes, its children, and what it says. */
class FakeElement {
  readonly tagName: string;
  readonly children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  readonly #attributes = new Map<string, string>();
  readonly #listeners = new Map<string, Listener[]>();
  readonly dataset: Record<string, string> = {};
  readonly classList = new FakeClasses();
  /** A comparison measures and sets its stat columns' widths (`stats-table.ts`). */
  readonly style = { setProperty: () => {} } as unknown as Record<string, string>;
  id = "";
  hidden = false;
  title = "";
  type = "";
  innerHTML = "";
  tabIndex = -1;
  scrollLeft = 0;
  scrollTop = 0;
  scrollWidth = 0;
  clientWidth = 0;
  clientHeight = 0;
  #text = "";

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  get className(): string {
    return [...this.classList.names].join(" ");
  }

  set className(names: string) {
    this.classList.names.clear();
    this.classList.add(...names.split(" ").filter(Boolean));
  }

  get textContent(): string {
    return this.#text + this.children.map((child) => child.textContent).join("");
  }

  set textContent(said: string) {
    this.#text = said;
  }

  setAttribute(name: string, value: string): void {
    this.#attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.#attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.#attributes.delete(name);
  }

  /** Each child in order; a string is a text node, as the DOM's `append` takes it. */
  append(...children: (FakeElement | string)[]): void {
    for (const child of children) {
      const node = typeof child === "string" ? new FakeElement("#text") : child;
      if (typeof child === "string") {
        node.textContent = child;
      }
      node.parentElement = this;
      this.children.push(node);
    }
  }

  replaceChildren(...children: (FakeElement | string)[]): void {
    this.children.splice(0, this.children.length);
    this.append(...children);
  }

  contains(other: FakeElement | null): boolean {
    return other !== null && other.#upwards().includes(this);
  }

  focus(): void {
    takeFocus(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  /**
   * An event of `type` on this element, with the keys `held`, which goes up to
   * the page. Whether a listener held back its default.
   */
  fire(
    type: string,
    held: Partial<Pick<FakeEvent, "metaKey" | "ctrlKey" | "shiftKey">> = {},
  ): boolean {
    let prevented = false;
    const event: FakeEvent = {
      type,
      target: this,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      ...held,
      preventDefault: () => {
        prevented = true;
      },
    };
    const path = type === "focus" ? [this] : this.#upwards();
    for (const at of path) {
      for (const listener of at.#listeners.get(type) ?? []) {
        listener(event);
      }
    }
    return prevented;
  }

  /** The nearest element, this one or one above it, of a tag in `selector`: tags only, with `,` between them. */
  closest(selector: string): FakeElement | null {
    const tags = new Set(selector.split(",").map((tag) => tag.trim().toUpperCase()));
    return this.#upwards().find((at) => tags.has(at.tagName)) ?? null;
  }

  /** This element, then each element above it, to the top. */
  #upwards(): FakeElement[] {
    const above = this.parentElement;
    return [this, ...(above === null ? [] : above.#upwards())];
  }

  /** Nothing is laid out: every box is empty, at the top left. */
  getBoundingClientRect(): Record<
    "width" | "height" | "top" | "bottom" | "left" | "right",
    number
  > {
    return { width: 0, height: 0, top: 0, bottom: 0, left: 0, right: 0 };
  }

  /** Each element under this one with `tag`, in document order. */
  all(tag: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(child.tagName === tag.toUpperCase() ? [child] : []),
      ...child.all(tag),
    ]);
  }
}

/** `element` takes the focus, and hears it. */
function takeFocus(element: FakeElement): void {
  focused = element;
  element.fire("focus");
}

beforeEach(() => {
  focused = null;
  Object.assign(globalThis, {
    document: {
      createElement: (tag: string) => new FakeElement(tag),
      createElementNS: (_: string, tag: string) => new FakeElement(tag),
      get activeElement() {
        return focused;
      },
    },
  });
});

afterEach(() => Reflect.deleteProperty(globalThis, "document"));

/** A file's columns, as the tab holds them once it has read the file. */
const COLUMNS = [
  { key: "city", name: "city", type: "text" },
  { key: "visits", name: "visits", type: "int" },
] as unknown as Column[];

/** A comparison's or a viewer's columns, in the file's order, both sides of each. */
const SLOTS = ["city", "visits", "rating", "notes"].map((key) => ({
  key,
  name: key,
  left_type: "text",
  right_type: "text",
})) as unknown as Column[];

/** What a tab of `kind` gives its Columns page, with each hook a test can change. */
function host(kind: ColumnsHost["kind"], changed: Partial<ColumnsHost> = {}): ColumnsHost {
  return {
    kind,
    ready: () => false,
    ask: () => new Promise(() => {}),
    cancel: () => {},
    columns: () => COLUMNS,
    pins: () => [],
    hidden: () => new Set(),
    filter: () => null,
    filtering: () => false,
    cursorColumn: () => undefined,
    fileName: (side) => `${side}.csv`,
    keyboardFocus: () => false,
    nameCard: () => {},
    caseCard: () => {},
    between: () => document.createElement("div"),
    differ: () => {},
    showRows: () => {},
    ...changed,
  };
}

/** The headings of each stats table. */
/** The table's headings, in the order the spec gives (ADR-0109). */
const HEADINGS = [
  "Column",
  "Type",
  "Sum",
  "Distinct",
  "Length",
  "Min",
  "Max",
  "Mean",
  "Missing",
  "Median",
  "Std dev",
];

describe("before the tab holds its file or its comparison", () => {
  for (const [kind, count] of [
    ["viewer", 1],
    ["comparison", 2],
  ] as const) {
    test(`a ${kind}'s Columns page shows ${count} header row(s) only, and asks no stats`, () => {
      const asked: string[] = [];
      const view = new ColumnsView(
        host(kind, {
          ask: (column, side) => {
            asked.push(`${column} ${side}`);
            return new Promise(() => {});
          },
        }),
        CLOCK,
      );
      view.show(true);
      const page = view.page as unknown as FakeElement;
      assert.equal(page.hidden, false);
      const drawn = tables(view);
      assert.equal(drawn.length, count);
      for (const table of drawn) {
        assert.deepEqual(
          table.all("th").map((cell) => cell.textContent),
          HEADINGS,
        );
        assert.equal(bodyRows(table).length, 0);
      }
      // No details: there is no column to show.
      assert.equal(details(view).hidden, true);
      assert.deepEqual(asked, []);
    });
  }
});

describe("the rule under the fixed heading", () => {
  /** Whether each scroll part has the down state, left first. */
  const downs = (parts: FakeElement[]): boolean[] =>
    parts.map((part) => part.classList.contains("down"));

  for (const [kind, count] of [
    ["viewer", 1],
    ["comparison", 2],
  ] as const) {
    test(`a ${kind}'s scroll parts take the down state while scrolled, and lose it at the top`, () => {
      const view = counting(kind);
      const parts = tables(view).map((table) => table.parentElement!);
      assert.equal(parts.length, count);
      assert.deepEqual(
        downs(parts),
        parts.map(() => false),
      );
      parts[0]!.scrollTop = 40;
      parts[0]!.fire("scroll");
      assert.deepEqual(
        downs(parts),
        parts.map(() => true),
      );
      parts[0]!.scrollTop = 0;
      parts[0]!.fire("scroll");
      assert.deepEqual(
        downs(parts),
        parts.map(() => false),
      );
    });

    test(`a ${kind}'s rule is right after a reset to the top, with no scroll event`, () => {
      const view = counting(kind);
      const parts = tables(view).map((table) => table.parentElement!);
      parts[0]!.scrollTop = 40;
      parts[0]!.fire("scroll");
      for (const part of parts) {
        part.scrollTop = 0;
      }
      view.paint();
      assert.deepEqual(
        downs(parts),
        parts.map(() => false),
      );
    });

    test(`a ${kind}'s rule is firm at once for a place kept down, with no scroll event`, () => {
      const view = counting(kind);
      const parts = tables(view).map((table) => table.parentElement!);
      for (const part of parts) {
        part.scrollTop = 40;
      }
      view.paint();
      assert.deepEqual(
        downs(parts),
        parts.map(() => true),
      );
    });
  }

  test("a comparison's right side scrolled sets the down state on both sides", () => {
    const parts = tables(counting("comparison")).map((table) => table.parentElement!);
    parts[1]!.scrollTop = 40;
    parts[1]!.fire("scroll");
    assert.deepEqual(downs(parts), [true, true]);
    parts[1]!.scrollTop = 0;
    parts[1]!.fire("scroll");
    assert.deepEqual(downs(parts), [false, false]);
  });
});

/** The stats tables of a page, left first. */
function tables(view: ColumnsView): FakeElement[] {
  return (view.page as unknown as FakeElement)
    .all("table")
    .filter((one) => one.classList.contains("statstable"));
}

/** The column details of a page. */
function details(view: ColumnsView): FakeElement {
  const found = (view.page as unknown as FakeElement)
    .all("section")
    .find((one) => one.classList.contains("columnsdetails"));
  assert.ok(found, "no column details");
  return found;
}

/** The groups the column details draw now: a group drawn again is a new element. */
function detailsGroups(view: ColumnsView): FakeElement[] {
  const groups = details(view)
    .all("div")
    .find((one) => one.classList.contains("detailsgroups"));
  assert.ok(groups, "no groups");
  return [...groups.children];
}

/** The header of the stat `heading` in `table`. */
function header(table: FakeElement, heading: string): FakeElement {
  const found = table.all("th").find((cell) => cell.textContent === heading);
  assert.ok(found, `no header ${heading}`);
  return found;
}

/** The body rows of `table`, in order. */
function bodyRows(table: FakeElement): FakeElement[] {
  return table.all("tbody")[0]!.children;
}

/** The cell of the stat `heading` in the row of the column named `column` in `table`. */
function cell(table: FakeElement, column: string, heading: string): FakeElement {
  const at = table.all("th").findIndex((one) => one.textContent === heading);
  const row = bodyRows(table).find((one) =>
    one.children[0]?.textContent.replace(/^[+−] /, "").startsWith(column),
  );
  assert.ok(row, `no row ${column}`);
  return row.children[at]!;
}

/** A body cell of `table` as `row/heading`: its row's column name and its stat's heading. */
function named(table: FakeElement, one: FakeElement): string {
  const row = one.parentElement!;
  const headings = table.all("th").map((each) => each.textContent);
  const name = row.children[0]?.textContent.replace(/^[+−] /, "") || `row ${row.dataset.at}`;
  return `${name}/${headings[row.children.indexOf(one)]}`;
}

/** The cells `table` draws as selected, each as `row/heading` (`named`), in the table's order. */
function selectedCells(table: FakeElement): string[] {
  return bodyRows(table).flatMap((row) =>
    row.children.filter((one) => one.classList.contains("inblock")).map((one) => named(table, one)),
  );
}

/** The cell `table` rings, as `row/heading` (`named`), or `-` where it rings none. */
function ringed(table: FakeElement): string {
  const all = bodyRows(table).flatMap((row) =>
    row.children.filter((one) => one.classList.contains("ringed")),
  );
  assert.ok(all.length <= 1, "more than one ringed cell");
  return all[0] === undefined ? "-" : named(table, all[0]);
}

/** What the page shows: the ringed cell of each table, and the details' name, or `closed`. */
function shows(view: ColumnsView): string[] {
  const panel = details(view);
  return [
    ...tables(view).map(ringed),
    panel.hidden ? "closed" : (panel.getAttribute("aria-label") ?? ""),
  ];
}

/** The clock a page waits by, over `mock.timers`: a test moves it with `mock.timers.tick`. */
const CLOCK: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A tab of `kind` that holds its file, or its counted comparison, still counting every stat. */
function counting(kind: ColumnsHost["kind"], changed: Partial<ColumnsHost> = {}): ColumnsView {
  const view = new ColumnsView(
    host(kind, { ready: () => true, columns: () => SLOTS, ...changed }),
    CLOCK,
  );
  view.show(true);
  return view;
}

describe("one cell is selected on the Columns page", () => {
  test("the page opens on its first row's name cell with the details open, where there is no cursor cell", () => {
    assert.deepEqual(shows(counting("viewer")), ["city/Column", "Details of the column city"]);
  });

  test("the page opens on the name cell of the cursor cell's column with the details open, again when the cursor cell moved to another column", () => {
    let cursor: string | undefined = "rating";
    const view = counting("viewer", { cursorColumn: () => cursor });
    assert.deepEqual(shows(view), ["rating/Column", "Details of the column rating"]);
    view.closeDetails();
    cursor = "visits";
    view.show(false);
    view.show(true);
    assert.deepEqual(shows(view), ["visits/Column", "Details of the column visits"]);
  });

  test("a type click or Show in Columns opens the page on that column, not the cursor cell's, with the details open", () => {
    for (const kind of ["viewer", "comparison"] as const) {
      const view = counting(kind, { cursorColumn: () => "rating" });
      view.closeDetails();
      view.show(false);
      view.show(true, "visits");
      const rings = kind === "viewer" ? ["visits/Column"] : ["visits/Column", "-"];
      assert.deepEqual(shows(view), [...rings, "Details of the column visits"], kind);
    }
  });

  test("a click on a cell selects that cell alone and rings it, and no row is filled", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    assert.deepEqual(selectedCells(table!), ["visits/Min"]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
    assert.equal(
      bodyRows(table!).some((row) => row.classList.contains("picked")),
      false,
    );
  });

  test("a click on the name cell selects that cell alone, and opens the details", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    view.closeDetails();
    cell(table!, "rating", "Column").fire("click");
    assert.deepEqual(selectedCells(table!), ["rating/Column"]);
    assert.deepEqual(shows(view), ["rating/Column", "Details of the column rating"]);
  });

  test("a click on another cell of the same row keeps the details as they are", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    cell(table!, "rating", "Column").fire("click");
    const picture = detailsGroups(view)[0];
    cell(table!, "rating", "Type").fire("click");
    assert.deepEqual(shows(view), ["rating/Type", "Details of the column rating"]);
    assert.equal(detailsGroups(view)[0], picture);
  });

  test("a double-click does what a click does", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    view.closeDetails();
    cell(table!, "notes", "Column").fire("dblclick");
    assert.deepEqual(shows(view), ["notes/Column", "Details of the column notes"]);
  });

  test("in a comparison the cell is selected in the clicked table only, and one panel shows both files", () => {
    const view = counting("comparison");
    const [left, right] = tables(view);
    cell(right!, "rating", "Missing").fire("click");
    assert.deepEqual(shows(view), ["-", "rating/Missing", "Details of the column rating"]);
    assert.deepEqual(selectedCells(left!), []);
    assert.deepEqual(selectedCells(right!), ["rating/Missing"]);
    assert.deepEqual(
      details(view)
        .all("thead")[0]!
        .all("th")
        .map((one) => one.textContent),
      ["", "", "left.csv", "right.csv"],
    );
  });

  /** What the page's live region holds: what a screen reader said last. */
  function heard(view: ColumnsView): string {
    const news = (view.page as unknown as FakeElement)
      .all("div")
      .find((one) => one.getAttribute("aria-live") === "polite");
    assert.ok(news);
    return news.textContent;
  }

  test("each move in a viewer says the file column, the stat heading and the value", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Type").fire("click");
    assert.equal(heard(view), "visits, Type, text");
    // A move along the same row is heard too.
    cell(table!, "visits", "Missing").fire("click");
    assert.match(heard(view), /^visits, Missing, /);
  });

  test("each move in a comparison also says the file's side", () => {
    const view = counting("comparison");
    const [left, right] = tables(view);
    cell(left!, "visits", "Type").fire("click");
    assert.equal(heard(view), "visits left, Type, text");
    cell(right!, "visits", "Type").fire("click");
    assert.equal(heard(view), "visits right, Type, text");
  });

  test("a move in a comparison to a column this file does not have says so", () => {
    const view = counting("comparison", {
      columns: () =>
        SLOTS.map((column) =>
          column.key === "rating" ? ({ ...column, right_type: null } as unknown as Column) : column,
        ),
    });
    const [, right] = tables(view);
    cell(right!, "visits", "Min").fire("click");
    press(view, right!, "ArrowDown");
    assert.equal(heard(view), "rating right, Min, Only in left.csv");
  });
});

describe("the arrows and Alt+F5 on the Columns page", () => {
  /** Only the left file has `rating`, and only the right file has `notes`. */
  const ORPHANS = SLOTS.map((column) =>
    column.key === "rating"
      ? ({ ...column, right_type: null } as unknown as Column)
      : column.key === "notes"
        ? ({ ...column, left_type: null } as unknown as Column)
        : column,
  );

  test("in a comparison they step the active cell through the columns that differ, both ways, and go round", () => {
    const view = counting("comparison", { columns: () => ORPHANS });
    view.step("next");
    assert.deepEqual(shows(view), ["rating/Column", "-", "Details of the column rating"]);
    view.step("next");
    // The left table has no `notes`: its empty row is the one ringed.
    assert.deepEqual(shows(view), ["row 3/Column", "-", "Details of the column notes"]);
    view.step("next");
    assert.deepEqual(shows(view), ["rating/Column", "-", "Details of the column rating"]);
    view.step("previous");
    assert.deepEqual(shows(view), ["row 3/Column", "-", "Details of the column notes"]);
  });

  test("a step keeps the active cell's stat column and its table", () => {
    const view = counting("comparison", { columns: () => ORPHANS });
    const [, right] = tables(view);
    cell(right!, "visits", "Min").fire("click");
    view.step("next");
    // The right table has no `rating`: its empty row is the one ringed.
    assert.deepEqual(shows(view), ["-", "row 2/Min", "Details of the column rating"]);
    view.step("next");
    assert.deepEqual(shows(view), ["-", "notes/Min", "Details of the column notes"]);
    assert.deepEqual(selectedCells(right!), ["notes/Min"]);
  });

  test("the page tells the tab how many of its columns differ, each time it draws", () => {
    const told: { differ: number; of: number }[] = [];
    counting("comparison", {
      columns: () => ORPHANS,
      differ: (count) => told.push(count),
    });
    assert.deepEqual(told.at(-1), { differ: 2, of: 4 });
  });

  test("in a viewer no column differs, and a step does nothing", () => {
    const told: { differ: number; of: number }[] = [];
    const view = counting("viewer", { differ: (count) => told.push(count) });
    view.step("next");
    assert.deepEqual(shows(view), ["city/Column", "Details of the column city"]);
    assert.deepEqual(told.at(-1) ?? { differ: 0, of: 4 }, { differ: 0, of: 4 });
  });
});

/** A key pressed with the focus on `target`, with the keys `held`, as the tab hands it to the page. */
function press(
  view: ColumnsView,
  target: FakeElement,
  key: string,
  held: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean; repeat?: boolean } = {},
): boolean {
  return view.keyed({
    key,
    target,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    ...held,
    preventDefault: () => {},
  } as unknown as KeyboardEvent);
}

describe("the keys of the Columns page", () => {
  test("← → ↑ ↓ move the active cell one cell, and stop at the table's edges", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    assert.equal(press(view, table!, "ArrowDown"), true);
    assert.equal(ringed(table!), "visits/Column");
    assert.equal(press(view, table!, "ArrowRight"), true);
    assert.equal(ringed(table!), "visits/Type");
    press(view, table!, "ArrowLeft");
    press(view, table!, "ArrowLeft");
    assert.equal(ringed(table!), "visits/Column");
    press(view, table!, "ArrowUp");
    press(view, table!, "ArrowUp");
    assert.equal(ringed(table!), "city/Column");
    assert.deepEqual(selectedCells(table!), ["city/Column"]);
  });

  test("Home and End move the active cell to the first and the last row, in its stat column", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowRight");
    assert.equal(press(view, table!, "End"), true);
    assert.equal(ringed(table!), "notes/Type");
    press(view, table!, "ArrowDown");
    assert.equal(ringed(table!), "notes/Type");
    assert.equal(press(view, table!, "Home"), true);
    assert.deepEqual(shows(view), ["city/Type", "Details of the column city"]);
  });

  test("↑ and ↓ change the details at once; ← and → do not redraw them", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown");
    assert.deepEqual(shows(view), ["visits/Column", "Details of the column visits"]);
    const picture = detailsGroups(view)[0];
    press(view, table!, "ArrowRight");
    press(view, table!, "ArrowRight");
    press(view, table!, "ArrowLeft");
    assert.deepEqual(shows(view), ["visits/Type", "Details of the column visits"]);
    assert.equal(detailsGroups(view)[0], picture);
  });

  test("the table points assistive technology at the active cell", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown");
    press(view, table!, "ArrowRight");
    const id = table!.getAttribute("aria-activedescendant");
    const pointed = bodyRows(table!)
      .flatMap((row) => row.children)
      .find((each) => each.id === id);
    assert.ok(pointed);
    assert.equal(named(table!, pointed), "visits/Type");
    assert.equal(
      bodyRows(table!).some((row) => row.getAttribute("aria-selected") !== null),
      false,
    );
  });

  test("in a comparison, the table without the selection points at no cell", () => {
    const view = counting("comparison");
    const [left, right] = tables(view);
    cell(right!, "visits", "Min").fire("click");
    assert.equal(left!.getAttribute("aria-activedescendant"), null);
    assert.ok(right!.getAttribute("aria-activedescendant"));
  });

  test("a failed row's one cell stands for each stat it spans: the ring, the pointer and a block", async () => {
    const view = counting("viewer", {
      ask: (column, side) =>
        column === "rating"
          ? Promise.reject(new Error("The file is gone."))
          : Promise.resolve(stats(column, side)),
    });
    for (let turn = 0; turn < 20; turn += 1) {
      await new Promise((settle) => setImmediate(settle));
    }
    const [table] = tables(view);
    // The one cell of `rating`'s stats is at the place of Sum, its first stat.
    cell(table!, "rating", "Type").fire("click");
    press(view, table!, "ArrowRight");
    press(view, table!, "ArrowRight");
    assert.deepEqual(shows(view), ["rating/Sum", "Details of the column rating"]);
    const id = table!.getAttribute("aria-activedescendant");
    assert.ok(id);
    assert.equal(cell(table!, "rating", "Sum").id, id);
    cell(table!, "visits", "Mean").fire("click");
    press(view, table!, "ArrowDown", { shiftKey: true });
    assert.deepEqual(selectedCells(table!), ["visits/Mean", "rating/Sum"]);
  });

  test("in a comparison, Tab to the other table takes the active cell there, and the details stay", () => {
    const view = counting("comparison", { keyboardFocus: () => true });
    const [left, right] = tables(view);
    cell(left!, "visits", "Min").fire("click");
    const picture = detailsGroups(view)[0];
    right!.focus();
    assert.deepEqual(shows(view), ["-", "visits/Min", "Details of the column visits"]);
    assert.equal(detailsGroups(view)[0], picture);
    press(view, right!, "ArrowDown");
    assert.deepEqual(shows(view), ["-", "rating/Min", "Details of the column rating"]);
  });

  test("a key brings the active cell into view sideways, right of the stuck names; a comparison's two tables move together", () => {
    for (const kind of ["viewer", "comparison"] as const) {
      const view = counting(kind);
      const all = tables(view);
      const table = all.at(-1)!;
      for (const part of all.map((one) => one.parentElement!)) {
        Object.assign(part, { clientWidth: 300, scrollWidth: 1000 });
      }
      // The names stick at the left, 100px wide; Max is past the part's right edge.
      const box = (left: number, right: number) => () => ({
        left,
        right,
        top: 0,
        bottom: 0,
      });
      Object.assign(table.all("th")[0]!, {
        getBoundingClientRect: box(0, 100),
      });
      Object.assign(cell(table, "visits", "Max"), {
        getBoundingClientRect: box(350, 420),
      });
      cell(table, "visits", "Min").fire("click");
      press(view, table, "ArrowRight");
      assert.equal(ringed(table), "visits/Max", kind);
      assert.deepEqual(
        all.map((one) => one.parentElement!.scrollLeft),
        all.map(() => 120),
        kind,
      );
    }
  });

  test("a key in the table without the selection moves from the active cell, in that table", () => {
    const view = counting("comparison");
    const [left, right] = tables(view);
    cell(left!, "visits", "Min").fire("click");
    press(view, right!, "ArrowRight");
    assert.deepEqual(shows(view), ["-", "visits/Max", "Details of the column visits"]);
  });

  test("Enter opens or closes the details; Escape and ✕ close them", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    assert.equal(press(view, table!, "Enter"), true);
    assert.equal(details(view).hidden, true);
    press(view, table!, "Enter");
    assert.equal(details(view).hidden, false);
    assert.equal(view.clear(), true);
    assert.equal(details(view).hidden, true);
    assert.equal(view.clear(), false);
    press(view, table!, "Enter");
    const close = details(view)
      .all("button")
      .find((one) => one.getAttribute("aria-label") === "Close the details");
    assert.ok(close);
    close.fire("click");
    assert.equal(details(view).hidden, true);
    // The selection stays.
    assert.equal(ringed(table!), "city/Column");
  });

  test("a key with a modifier the selection does not take, or on another element, is not the page's", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    assert.equal(press(view, table!, "ArrowDown", { metaKey: true }), false);
    assert.equal(press(view, table!, "Enter", { shiftKey: true }), false);
    assert.equal(press(view, table!, "End", { shiftKey: true }), false);
    assert.equal(press(view, document.createElement("div") as never, "ArrowDown"), false);
    assert.equal(ringed(table!), "city/Column");
  });

  test("the details have no Tab stop, and a click on their ✕ closes them and leaves the focus on the table", () => {
    const view = counting("comparison", { keyboardFocus: () => true });
    const [left, right] = tables(view);
    assert.deepEqual(view.stops(), [left, right]);
    const close = details(view)
      .all("button")
      .find((one) => one.getAttribute("aria-label") === "Close the details");
    assert.equal(close!.tabIndex, -1);
    right!.focus();
    // A press on the ✕ does not take the focus; the click closes the details.
    assert.equal(close!.fire("mousedown"), true);
    close!.fire("click");
    assert.equal(focused, right);
    assert.equal(details(view).hidden, true);
    assert.deepEqual(view.stops(), [left, right]);
  });
});

/** Cmd on a Mac, Ctrl elsewhere: both held, so a test reads the same on each platform. */
const ADDING = { metaKey: true, ctrlKey: true };

/** The headings `table` draws as selected. */
function pickedHeadings(table: FakeElement): string[] {
  return table
    .all("th")
    .filter((one) => one.classList.contains("picked"))
    .map((one) => one.textContent);
}

/** The cells `table` draws in a selected stat column, each as `row/heading` (`named`). */
function pickedCells(table: FakeElement): string[] {
  return bodyRows(table).flatMap((row) =>
    row.children.filter((one) => one.classList.contains("picked")).map((one) => named(table, one)),
  );
}

/** The rows `table` draws as selected, by their column's name. */
function pickedRows(table: FakeElement): string[] {
  return bodyRows(table)
    .filter((row) => row.classList.contains("picked"))
    .map((row) => row.children[0]!.textContent);
}

/** The block edges a cell draws (`edge-top` and the rest), without the `edge-`. */
function edges(one: FakeElement): string[] {
  return [...one.classList.names]
    .filter((name) => name.startsWith("edge-"))
    .map((name) => name.slice(5))
    .sort();
}

describe("blocks, stat columns and rows on the Columns page", () => {
  test("Shift+click selects the block between the cell and the active cell; the ring and the details stay", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    const picture = detailsGroups(view)[0];
    cell(table!, "notes", "Mean").fire("click", { shiftKey: true });
    assert.deepEqual(selectedCells(table!), [
      "visits/Min",
      "visits/Max",
      "visits/Mean",
      "rating/Min",
      "rating/Max",
      "rating/Mean",
      "notes/Min",
      "notes/Max",
      "notes/Mean",
    ]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
    assert.equal(detailsGroups(view)[0], picture);
    // The grid's block edges, on the outside of the block only.
    assert.deepEqual(edges(cell(table!, "visits", "Min")), ["left", "top"]);
    assert.deepEqual(edges(cell(table!, "rating", "Max")), []);
    assert.deepEqual(edges(cell(table!, "notes", "Mean")), ["bottom", "right"]);
  });

  test("in a comparison, Shift+click in the other table acts as a plain click there", () => {
    const view = counting("comparison");
    const [left, right] = tables(view);
    cell(left!, "visits", "Min").fire("click");
    cell(right!, "notes", "Mean").fire("click", { shiftKey: true });
    assert.deepEqual(selectedCells(left!), []);
    assert.deepEqual(selectedCells(right!), ["notes/Mean"]);
    assert.deepEqual(shows(view), ["-", "notes/Mean", "Details of the column notes"]);
    cell(right!, "rating", "Max").fire("click", { shiftKey: true });
    assert.deepEqual(selectedCells(right!), [
      "rating/Max",
      "rating/Mean",
      "notes/Max",
      "notes/Mean",
    ]);
    assert.deepEqual(selectedCells(left!), []);
  });

  test("Shift+arrows grow and shrink the block from the active cell, and the details stay on its row", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    const picture = detailsGroups(view)[0];
    assert.equal(press(view, table!, "ArrowDown", { shiftKey: true }), true);
    assert.equal(press(view, table!, "ArrowRight", { shiftKey: true }), true);
    assert.deepEqual(selectedCells(table!), [
      "visits/Min",
      "visits/Max",
      "rating/Min",
      "rating/Max",
    ]);
    press(view, table!, "ArrowUp", { shiftKey: true });
    assert.deepEqual(selectedCells(table!), ["visits/Min", "visits/Max"]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
    assert.equal(detailsGroups(view)[0], picture);
  });

  test("a held Shift+↓ grows the block and leaves the details on the active cell's row", () => {
    mock.timers.enable({ apis: ["setTimeout", "Date"] });
    try {
      const view = counting("viewer");
      const [table] = tables(view);
      press(view, table!, "ArrowDown", { shiftKey: true, repeat: true });
      press(view, table!, "ArrowDown", { shiftKey: true, repeat: true });
      mock.timers.tick(300);
      table!.fire("keyup");
      assert.deepEqual(selectedCells(table!), ["city/Column", "visits/Column", "rating/Column"]);
      assert.deepEqual(shows(view), ["city/Column", "Details of the column city"]);
    } finally {
      mock.timers.reset();
    }
  });

  test("a click on a stat heading selects that stat column; the active cell's row and the details stay", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    const picture = detailsGroups(view)[0];
    header(table!, "Sum").fire("click");
    assert.deepEqual(pickedHeadings(table!), ["Sum"]);
    assert.deepEqual(pickedCells(table!), ["city/Sum", "visits/Sum", "rating/Sum", "notes/Sum"]);
    assert.deepEqual(selectedCells(table!), []);
    assert.deepEqual(shows(view), ["visits/Sum", "Details of the column visits"]);
    assert.equal(detailsGroups(view)[0], picture);
  });

  test("Cmd+click on a stat heading adds that stat column or takes it out; Shift+click selects the range from the last heading clicked", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    header(table!, "Sum").fire("click");
    header(table!, "Mean").fire("click", ADDING);
    assert.deepEqual(pickedHeadings(table!), ["Sum", "Mean"]);
    header(table!, "Sum").fire("click", ADDING);
    assert.deepEqual(pickedHeadings(table!), ["Mean"]);
    header(table!, "Min").fire("click");
    header(table!, "Mean").fire("click", { shiftKey: true });
    assert.deepEqual(pickedHeadings(table!), ["Min", "Max", "Mean"]);
    // The active cell stays in the column it was in.
    assert.deepEqual(shows(view), ["city/Min", "Details of the column city"]);
  });

  test("Shift+Space selects the rows of the selected cells, and Ctrl+Space their stat columns; the active cell stays", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    cell(table!, "rating", "Max").fire("click", { shiftKey: true });
    assert.equal(press(view, table!, " ", { shiftKey: true }), true);
    assert.deepEqual(pickedRows(table!), ["visits", "rating"]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
    cell(table!, "visits", "Min").fire("click");
    cell(table!, "rating", "Max").fire("click", { shiftKey: true });
    assert.equal(press(view, table!, " ", { ctrlKey: true }), true);
    assert.deepEqual(pickedHeadings(table!), ["Min", "Max"]);
    assert.deepEqual(pickedRows(table!), []);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
  });

  test("the first Escape clears a block, stat columns or rows to the active cell; a second closes the details", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    const selections: (() => void)[] = [
      () => cell(table!, "rating", "Max").fire("click", { shiftKey: true }),
      () => header(table!, "Min").fire("click", ADDING),
      () => press(view, table!, " ", { shiftKey: true }),
    ];
    for (const select of selections) {
      cell(table!, "visits", "Min").fire("click");
      select();
      assert.equal(view.clear(), true);
      assert.deepEqual(selectedCells(table!), ["visits/Min"]);
      assert.deepEqual(pickedHeadings(table!), []);
      assert.deepEqual(pickedRows(table!), []);
      assert.equal(details(view).hidden, false);
    }
    assert.equal(view.clear(), true);
    assert.deepEqual(shows(view), ["visits/Min", "closed"]);
    assert.equal(view.clear(), false);
  });

  test("in a comparison, stat columns and rows are drawn only in the table that holds them", () => {
    const view = counting("comparison");
    const [left, right] = tables(view);
    header(right!, "Max").fire("click");
    assert.deepEqual(pickedHeadings(right!), ["Max"]);
    assert.deepEqual(pickedHeadings(left!), []);
    assert.deepEqual(pickedCells(left!), []);
    assert.deepEqual(shows(view), ["-", "city/Max", "Details of the column city"]);
    press(view, right!, " ", { shiftKey: true });
    assert.deepEqual(pickedRows(right!), ["city"]);
    assert.deepEqual(pickedRows(left!), []);
  });

  test("a pin that moves the rows keeps the active cell on its column and stat, and clears a block", () => {
    let pins: string[] = [];
    const view = counting("viewer", { pins: () => pins });
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    cell(table!, "rating", "Max").fire("click", { shiftKey: true });
    pins = ["rating"];
    view.paint();
    assert.deepEqual(selectedCells(table!), ["visits/Min"]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
  });

  test("a difference step clears a block and keeps the stat column", () => {
    const orphans = SLOTS.map((column) =>
      column.key === "rating" ? ({ ...column, right_type: null } as unknown as Column) : column,
    );
    const view = counting("comparison", { columns: () => orphans });
    const [left] = tables(view);
    cell(left!, "city", "Min").fire("click");
    cell(left!, "visits", "Max").fire("click", { shiftKey: true });
    view.step("next");
    assert.deepEqual(selectedCells(left!), ["rating/Min"]);
    assert.deepEqual(shows(view), ["rating/Min", "-", "Details of the column rating"]);
  });
});

describe("the selection holds across a reorder", () => {
  test("a change to the Rows page and back keeps the block, the active cell and the details", () => {
    const view = counting("viewer", { cursorColumn: () => "city" });
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    cell(table!, "rating", "Max").fire("click", { shiftKey: true });
    view.show(false);
    view.show(true);
    assert.deepEqual(selectedCells(table!), [
      "visits/Min",
      "visits/Max",
      "rating/Min",
      "rating/Max",
    ]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
  });

  test("a pin made while the page is hidden keeps the active cell and clears the block when the page shows", () => {
    let pins: string[] = [];
    const view = counting("viewer", { pins: () => pins });
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    cell(table!, "rating", "Max").fire("click", { shiftKey: true });
    view.show(false);
    pins = ["notes"];
    view.show(true);
    assert.deepEqual(selectedCells(table!), ["visits/Min"]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
  });

  test("in a comparison, a pin keeps the active cell in its table, row and stat, and clears stat columns and rows", () => {
    let pins: string[] = [];
    const view = counting("comparison", { pins: () => pins });
    const [left, right] = tables(view);
    cell(right!, "rating", "Mean").fire("click");
    press(view, right!, " ", { ctrlKey: true });
    assert.deepEqual(pickedHeadings(right!), ["Mean"]);
    pins = ["notes"];
    view.paint();
    assert.deepEqual(pickedHeadings(right!), []);
    press(view, right!, " ", { shiftKey: true });
    assert.deepEqual(pickedRows(right!), ["rating"]);
    pins = [];
    view.paint();
    assert.deepEqual(pickedRows(right!), []);
    assert.deepEqual(selectedCells(right!), ["rating/Mean"]);
    assert.deepEqual(selectedCells(left!), []);
    assert.deepEqual(shows(view), ["-", "rating/Mean", "Details of the column rating"]);
  });

  test("a hidden column keeps the active cell and the block: the rows keep their order", () => {
    let hidden = new Set<string>();
    const view = counting("viewer", { hidden: () => hidden });
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    cell(table!, "rating", "Max").fire("click", { shiftKey: true });
    hidden = new Set(["city"]);
    view.paint();
    assert.deepEqual(selectedCells(table!), [
      "visits/Min",
      "visits/Max",
      "rating/Min",
      "rating/Max",
    ]);
    assert.deepEqual(shows(view), ["visits/Min", "Details of the column visits"]);
  });

  test("a new file with other columns keeps the active cell on its column and stat, and clears the block", () => {
    let columns = SLOTS;
    const view = counting("viewer", { columns: () => columns });
    const [table] = tables(view);
    cell(table!, "rating", "Min").fire("click");
    cell(table!, "notes", "Max").fire("click", { shiftKey: true });
    columns = SLOTS.filter((column) => column.key !== "visits");
    view.forget();
    view.paint();
    assert.deepEqual(selectedCells(table!), ["rating/Min"]);
    assert.deepEqual(shows(view), ["rating/Min", "Details of the column rating"]);
  });

  test("where the active cell's column is gone, the active cell goes to the first row's name cell", () => {
    for (const kind of ["viewer", "comparison"] as const) {
      let columns = SLOTS;
      const view = counting(kind, { columns: () => columns });
      const table = tables(view).at(-1)!;
      cell(table, "rating", "Min").fire("click");
      cell(table, "notes", "Max").fire("click", { shiftKey: true });
      columns = SLOTS.filter((column) => column.key !== "rating");
      view.forget();
      view.paint();
      const rings = kind === "viewer" ? ["city/Column"] : ["city/Column", "-"];
      assert.deepEqual(shows(view), [...rings, "Details of the column city"], kind);
      assert.deepEqual(selectedCells(tables(view)[0]!), ["city/Column"], kind);
    }
  });
});

/**
 * What the engine answers for `column` on `side`: its text min says the
 * column and the side, and the max of `notes` holds a tab and double quotes.
 */
function stats(column: string, side: string): ColumnStats {
  return {
    column,
    type: "text",
    rows: 10,
    missing: 1,
    distinct: column.length,
    common: [{ value: "x", count: 2 }],
    common_other: 0,
    unique: null,
    shortest: null,
    longest: null,
    low: `${column} ${side}`,
    high: column === "notes" ? 'say "hi"\tthere' : null,
    min: null,
    max: null,
    mean: null,
    median: null,
    std: null,
    q25: null,
    q75: null,
    zeros: null,
    negatives: null,
    sum: null,
    decimals: null,
    histogram: null,
    not_finite: null,
    far_below: null,
    far_above: null,
    far_low: null,
    far_high: null,
    reads_number: 0,
    reads_comma_number: 0,
    reads_date: 0,
    reads_datetime: 0,
    trues: null,
    falses: null,
  };
}

/**
 * A tab of `kind` whose Columns page has counted every column; `slot` changes
 * a column of the file, and `answer` what the engine answers.
 */
async function counted(
  kind: ColumnsHost["kind"],
  slot: (column: Column) => Column = (column) => column,
  answer: (column: string, side: string) => ColumnStats = stats,
  changed: Partial<ColumnsHost> = {},
): Promise<ColumnsView> {
  const view = counting(kind, {
    ...changed,
    columns: () => SLOTS.map(slot),
    ask: (column, side) => Promise.resolve(answer(column, side)),
  });
  // One column is asked at a time, each after the last has answered.
  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((settle) => setImmediate(settle));
  }
  return view;
}

describe("a held key on the Columns page", () => {
  const held = { repeat: true };
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  test("a held move moves the active cell and leaves the details on their column", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown", held);
    press(view, table!, "ArrowDown", held);
    assert.deepEqual(shows(view), ["rating/Column", "Details of the column city"]);
  });

  test("a key-up shows the active cell's column", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown", held);
    press(view, table!, "ArrowDown", held);
    table!.fire("keyup");
    assert.deepEqual(shows(view), ["rating/Column", "Details of the column rating"]);
  });

  test("with no key-up, the details show the active cell's column after the wait", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown", held);
    mock.timers.tick(100);
    press(view, table!, "ArrowDown", held);
    mock.timers.tick(100);
    assert.deepEqual(shows(view), ["rating/Column", "Details of the column city"]);
    mock.timers.tick(100);
    assert.deepEqual(shows(view), ["rating/Column", "Details of the column rating"]);
  });

  test("a single press, Home and End after a held move show the details at once, and they stay", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown", held);
    press(view, table!, "ArrowDown");
    assert.deepEqual(shows(view), ["rating/Column", "Details of the column rating"]);
    press(view, table!, "ArrowDown", held);
    press(view, table!, "End");
    assert.deepEqual(shows(view), ["notes/Column", "Details of the column notes"]);
    press(view, table!, "ArrowUp", held);
    press(view, table!, "Home");
    assert.deepEqual(shows(view), ["city/Column", "Details of the column city"]);
  });

  test("a page that hides in a held move does not change its details when the wait ends", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown", held);
    view.show(false);
    mock.timers.tick(300);
    assert.deepEqual(shows(view), ["visits/Column", "Details of the column city"]);
  });

  test("a click shows the details at once after a held move", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "ArrowDown", held);
    bodyRows(table!)[3]!.children[0]!.fire("click");
    assert.deepEqual(shows(view), ["notes/Column", "Details of the column notes"]);
  });

  test("with the details closed, a held key opens nothing", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    press(view, table!, "Enter");
    press(view, table!, "ArrowDown", held);
    table!.fire("keyup");
    mock.timers.tick(300);
    assert.deepEqual(shows(view), ["visits/Column", "closed"]);
  });

  test("a comparison behaves the same", () => {
    const view = counting("comparison");
    const [left, right] = tables(view);
    press(view, left!, "ArrowDown", held);
    assert.deepEqual(shows(view), ["visits/Column", "-", "Details of the column city"]);
    right!.fire("keyup");
    assert.deepEqual(shows(view), ["visits/Column", "-", "Details of the column visits"]);
  });

  test("a held → moves along the row and redraws nothing; after a held ↓ it does not end the wait", () => {
    const view = counting("viewer");
    const [table] = tables(view);
    const picture = detailsGroups(view)[0];
    press(view, table!, "ArrowRight", held);
    press(view, table!, "ArrowRight", held);
    assert.deepEqual(shows(view), ["city/Sum", "Details of the column city"]);
    assert.equal(detailsGroups(view)[0], picture);
    press(view, table!, "ArrowDown", held);
    press(view, table!, "ArrowRight", held);
    assert.deepEqual(shows(view), ["visits/Distinct", "Details of the column city"]);
    mock.timers.tick(150);
    assert.deepEqual(shows(view), ["visits/Distinct", "Details of the column visits"]);
  });
});

describe("the column details", () => {
  test("show the head, the groups of a text column and its values, as the table writes them", async () => {
    const view = await counted("viewer");
    const [table] = tables(view);
    cell(table!, "notes", "Column").fire("click");
    const panel = details(view);
    assert.deepEqual(
      panel.all("h3").map((one) => one.textContent),
      ["Top 1 of 5 values · part of all rows", "Counts", "Text order"],
    );
    assert.match(panel.textContent, /^notes· text· 10 rows/);
    // A column with no notes: the head says no count.
    assert.doesNotMatch(panel.all("div")[0]!.textContent, /\d notes?\b/);
    assert.deepEqual(
      panel.all("tr").map((one) => one.textContent),
      ["x20%", "Distinct5", "Missing1 · 10%", "Length–", "Minnotes left", 'Maxsay "hi"\tthere'],
    );
  });

  test("in a comparison, show each file's value column, in the values too", async () => {
    const view = await counted("comparison");
    const [left] = tables(view);
    cell(left!, "notes", "Column").fire("click");
    const panel = details(view);
    const values = panel.all("tr").map((one) => one.textContent);
    // The two files' names head each group's table; the values come first; `x` has the same share in both.
    assert.deepEqual(values.slice(0, 2), ["left.csvright.csv", "x20%20%"]);
    // The min says the side, so it differs, and is marked.
    assert.ok(values.includes("Min≠notes leftnotes right"));
  });

  test("end with the notes, and the head says what a text column reads as", async () => {
    // The 9 values present all read as dates.
    const view = await counted("viewer", undefined, (column, side) => ({
      ...stats(column, side),
      reads_date: 9,
    }));
    const [table] = tables(view);
    cell(table!, "notes", "Column").fire("click");
    const panel = details(view);
    assert.match(panel.textContent, /^notes· text · reads as date· 10 rows/);
    assert.equal(panel.all("h3").at(-1)?.textContent, "Notes");
    assert.deepEqual(
      panel.all("p").map((one) => one.textContent),
      ["All values read as dates (YYYY-MM-DD)."],
    );
  });

  test("in a comparison, name each note by its file, or say it once where both files have it", async () => {
    const view = await counted("comparison", undefined, (column, side) => ({
      ...stats(column, side),
      reads_date: 9,
      ...(side === "left" && { rows: 9, missing: 9 }),
    }));
    const [left] = tables(view);
    cell(left!, "notes", "Column").fire("click");
    assert.deepEqual(
      details(view)
        .all("p")
        .map((one) => one.textContent),
      ["right.csv: All values read as dates (YYYY-MM-DD)."],
    );
    // The file with no values says so in the first group, under the other file's values.
    assert.match(
      details(view).all("h3")[0]?.parentElement?.textContent ?? "",
      /left\.csv: This column has no values\.$/,
    );
    const same = await counted("comparison", undefined, (column, side) => ({
      ...stats(column, side),
      reads_date: 9,
    }));
    const [table] = tables(same);
    cell(table!, "notes", "Column").fire("click");
    assert.deepEqual(
      details(same)
        .all("p")
        .map((one) => one.textContent),
      ["All values read as dates (YYYY-MM-DD)."],
    );
  });
});

/**
 * The groups of the column details, in order: each its title (or nothing)
 * over its lines, as the panel draws them (ADR-0111).
 */
function groupsDrawn(panel: FakeElement): string[][] {
  const groups = panel.all("div").find((one) => one.classList.contains("detailsgroups"));
  assert.ok(groups, "no groups");
  return groups.children.map((group) => [
    group.all("h3")[0]?.textContent ?? "",
    ...group.all("tr").map((line) => line.textContent),
  ]);
}

describe("the frame of the column details", () => {
  test("while a column is counted, each group is there: the picture empty, each value `…`", () => {
    const view = counting("viewer");
    assert.deepEqual(groupsDrawn(details(view)), [
      [""],
      ["Counts", "Distinct…", "Missing…", "Length…"],
      ["Text order", "Min…", "Max…"],
    ]);
  });

  test("in a comparison, while counted, each group is there under the two files' names", () => {
    const view = counting("comparison");
    assert.deepEqual(groupsDrawn(details(view)), [
      [""],
      ["Counts", "left.csvright.csv", "Distinct……", "Missing……", "Length……"],
      ["Text order", "left.csvright.csv", "Min……", "Max……"],
    ]);
  });

  test("for a column whose stats failed, the head says the failure, and the groups are there, empty", async () => {
    for (const kind of ["viewer", "comparison"] as const) {
      const view = counting(kind, {
        ask: () => Promise.reject(new Error("The file is gone.")),
      });
      for (let turn = 0; turn < 20; turn += 1) {
        await new Promise((settle) => setImmediate(settle));
      }
      const panel = details(view);
      assert.match(panel.textContent, /The file is gone\./);
      const names = kind === "viewer" ? [] : ["left.csvright.csv"];
      assert.deepEqual(groupsDrawn(panel), [
        [""],
        ["Counts", ...names, "Distinct", "Missing", "Length"],
        ["Text order", ...names, "Min", "Max"],
      ]);
    }
  });

  test("a value has all of its text in its hover text, which a cut value shows", async () => {
    const view = await counted("viewer");
    cell(tables(view)[0]!, "notes", "Column").fire("click");
    const max = details(view)
      .all("td")
      .find((one) => one.textContent === 'say "hi"\tthere');
    assert.equal(max?.title, 'say "hi"\tthere');
  });

  test("in a comparison, a column in one file only keeps its groups, the other file's values empty", async () => {
    const view = await counted("comparison", (slot) =>
      slot.key === "notes" ? ({ ...slot, right_type: null } as unknown as Column) : slot,
    );
    cell(tables(view)[0]!, "notes", "Column").fire("click");
    const [, counts, order] = groupsDrawn(details(view));
    assert.deepEqual(counts, [
      "Counts",
      "left.csvright.csv",
      "Distinct5",
      "Missing1 · 10%",
      "Length–",
    ]);
    assert.deepEqual(order, [
      "Text order",
      "left.csvright.csv",
      "Minnotes left",
      'Maxsay "hi"\tthere',
    ]);
  });
});

describe("the links of the column details to the rows", () => {
  /** `visits` is an integer column with 4 bars, a common value, and one far value above. */
  const visits = (column: string, side: string): ColumnStats => ({
    ...stats(column, side),
    ...(column === "visits" && {
      histogram: {
        counts: [5, 2, 1, 1],
        edges: side === "left" ? [0, 10, 20, 30, 40] : [0, 20, 40, 60, 80],
      },
      common: [{ value: "7", count: 5 }],
      q25: 4,
      q75: 6,
      far_below: 0,
      far_above: 1,
      far_low: -2,
      far_high: 12,
    }),
  });
  /** A tab whose `visits` column is integer, its column details open, and the links it was asked for. */
  async function linked(
    kind: ColumnsHost["kind"],
    answered: (column: string, side: string) => ColumnStats = visits,
  ) {
    const shown: unknown[] = [];
    const view = await counted(
      kind,
      (column) =>
        column.key === "visits"
          ? ({
              ...column,
              left_type: "integer",
              right_type: "integer",
            } as unknown as Column)
          : column,
      answered,
      { showRows: (link) => shown.push(link) },
    );
    cell(tables(view)[0]!, "visits", "Column").fire("click");
    return { view, shown, panel: details(view) };
  }
  const when = (op: string, value: number | string) => ({
    kind: "condition",
    column: "visits",
    op,
    value,
  });
  /** The histograms of the panel, left first: each a group. */
  const charts = (panel: FakeElement) =>
    panel.all("div").filter((one) => one.getAttribute("role") === "group");

  test("a bar shows the rows of its range, a value its rows, and the far values theirs", async () => {
    const { shown, panel } = await linked("viewer");
    charts(panel)[0]!.all("rect")[1]!.fire("click");
    const value = panel.all("button").find((one) => one.textContent === "7");
    value!.fire("click");
    const far = panel.all("button").find((one) => one.textContent.includes("far above"));
    assert.equal(far!.textContent, "1 far above ›");
    assert.equal(far!.title, "1 far above: show rows");
    far!.fire("click");
    assert.deepEqual(shown, [[when(">", 10), when("<=", 20)], [when("=", 7)], [when(">", 12)]]);
  });

  test("the count of a far note shows the rows of the far link at the axis", async () => {
    const { shown, panel } = await linked("viewer");
    const [note] = panel.all("p");
    assert.match(note!.textContent, /^1 value is far above the rest\./);
    const count = note!.all("button")[0]!;
    assert.equal(count.textContent, "1 value");
    assert.equal(count.title, "1 far above: show rows");
    count.fire("click");
    panel
      .all("button")
      .find((one) => one.textContent === "1 far above ›")!
      .fire("click");
    assert.deepEqual(shown, [[when(">", 12)], [when(">", 12)]]);
  });

  test("the head says how many notes; a click on it scrolls the groups to the notes, the focus kept", async () => {
    for (const kind of ["viewer", "comparison"] as const) {
      const { view, panel } = await linked(kind);
      const [table] = tables(view);
      table!.focus();
      const head = panel.all("div").find((one) => one.classList.contains("detailshead"))!;
      const count = head.all("button").find((one) => one.textContent === "1 note");
      assert.ok(count, `no notes count in the head of the ${kind}`);
      assert.equal(count.tabIndex, -1);
      assert.equal(count.all("svg").length, 1, "the warning sign");
      const groups = panel.all("div").find((one) => one.classList.contains("detailsgroups"))!;
      Object.assign(groups, { scrollWidth: 1100, clientWidth: 400 });
      assert.equal(count.fire("mousedown"), true);
      count.fire("click");
      assert.equal(groups.scrollLeft, 700);
      assert.equal(focused, table);
    }
  });

  test("the far count is at its end of the axis, and the last bar keeps the far values out", async () => {
    const { shown, panel } = await linked("viewer");
    const [low, high] = panel.all("span").filter((one) => one.className === "detailsend");
    assert.equal(low!.textContent, "0");
    assert.equal(high!.textContent, "401 far above ›");
    charts(panel)[0]!.all("rect").at(-1)!.fire("click");
    assert.deepEqual(shown, [[when(">", 30), when("<=", 40)]]);
  });

  test("no control of the panel takes the Tab, and a press on one keeps the focus where it is", async () => {
    const { view, panel } = await linked("viewer");
    const [table] = tables(view);
    table!.focus();
    // The close, a value, the far link, the head's notes count, the note's count, and the histogram.
    const controls = [...panel.all("button"), ...charts(panel)];
    assert.equal(controls.length, 6);
    for (const control of controls) {
      assert.equal(control.tabIndex, -1);
    }
    for (const button of panel.all("button")) {
      assert.equal(button.fire("mousedown"), true);
    }
    assert.equal(focused, table);
    assert.equal(charts(panel)[0]!.getAttribute("aria-label"), "Histogram of visits");
    // A key on a histogram is not the page's.
    assert.equal(press(view, charts(panel)[0]!, "ArrowRight"), false);
    assert.equal(press(view, charts(panel)[0]!, "Enter"), false);
  });

  test("in a comparison, each file's histogram filters the comparison by its own range", async () => {
    const { shown, panel } = await linked("comparison");
    const [left, right] = charts(panel);
    assert.equal(right!.getAttribute("aria-label"), "Histogram of visits in right.csv");
    right!.all("rect")[2]!.fire("click");
    left!.all("rect")[0]!.fire("click");
    // The first bar holds the min: it needs only its high edge.
    assert.deepEqual(shown, [[when(">", 40), when("<=", 60)], [when("<=", 10)]]);
  });

  test("in a comparison at shared edges, the two files' bars are mirrored over one axis", async () => {
    // The two files share their edges; only the right file has a value far below.
    const { shown, panel } = await linked("comparison", (column, side) => ({
      ...visits(column, side),
      ...(column === "visits" && {
        histogram: {
          counts: side === "left" ? [5, 2, 1, 1] : [1, 1, 1, 1],
          edges: [0, 10, 20, 30, 40],
        },
        far_below: side === "left" ? 0 : 1,
      }),
    }));
    const [up, down] = charts(panel);
    assert.equal(up!.getAttribute("aria-label"), "Histogram of visits in left.csv");
    assert.equal(down!.getAttribute("aria-label"), "Histogram of visits in right.csv");
    assert.equal(panel.all("h3")[0]!.textContent, "Distribution · left.csv up · right.csv down");
    // One axis under the two; the far count above is the same in each file, so one link.
    const ends = panel.all("span").filter((one) => one.className === "detailsend");
    assert.deepEqual(
      ends.map((one) => one.textContent),
      ["‹ 1 far below0", "401 far above ›"],
    );
    const below = panel.all("button").find((one) => one.textContent === "‹ 1 far below");
    assert.equal(below!.title, "1 far below in right.csv: show rows");
    // A bar's hover text says each file's count, and its link keeps out the right file's far value.
    assert.equal(up!.all("title")[0]!.textContent, "0 – 10: left.csv 5 rows · right.csv 1 row");
    up!.all("rect")[0]!.fire("click");
    down!.all("rect")[0]!.fire("click");
    assert.deepEqual(shown, [
      [when(">=", 0), when("<=", 10)],
      [when(">=", 0), when("<=", 10)],
    ]);
  });
});

describe("copying the active cell of the Columns page", () => {
  test("gives the cell's value as the table writes it, with no heading", async () => {
    const view = await counted("viewer");
    const [table] = tables(view);
    cell(table!, "notes", "Max").fire("click");
    assert.equal(view.copyText(), '"say ""hi""\tthere"\r\n');
    cell(table!, "notes", "Column").fire("click");
    assert.equal(view.copyText(), "notes\r\n");
    cell(table!, "notes", "Missing").fire("click");
    assert.equal(view.copyText(), "1 (10%)\r\n");
  });

  test("an absent stat is an empty cell", async () => {
    const view = await counted("viewer");
    const [table] = tables(view);
    cell(table!, "notes", "Mean").fire("click");
    assert.equal(view.copyText(), "\r\n");
  });

  test("in a comparison it gives the value of the table that holds the cell, empty where that file does not have the column", async () => {
    // The right file does not have the column `rating`.
    const view = await counted("comparison", (column) =>
      column.key === "rating" ? ({ ...column, right_type: null } as unknown as Column) : column,
    );
    const [left, right] = tables(view);
    cell(right!, "visits", "Min").fire("click");
    left!.focus();
    assert.equal(view.copyText(), "visits right\r\n");
    cell(left!, "visits", "Min").fire("click");
    assert.equal(view.copyText(), "visits left\r\n");
    bodyRows(right!)[2]!.children[0]!.fire("click");
    assert.equal(view.copyText(), "\r\n");
  });

  test("a block copies as values with no headings", async () => {
    const view = await counted("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    cell(table!, "rating", "Max").fire("click", { shiftKey: true });
    assert.equal(view.copyText(), "visits left\t\r\nrating left\t\r\n");
  });

  test("a stat column copies with its heading, from every row", async () => {
    const view = await counted("viewer");
    const [table] = tables(view);
    header(table!, "Max").fire("click");
    assert.equal(view.copyText(), 'Max\r\n\r\n\r\n\r\n"say ""hi""\tthere"\r\n');
  });

  test("the rows of the selection copy with the heading line, every stat column", async () => {
    const view = await counted("viewer");
    const [table] = tables(view);
    cell(table!, "visits", "Min").fire("click");
    press(view, table!, " ", { shiftKey: true });
    assert.equal(
      view.copyText(),
      "Column\tType\tSum\tDistinct\tLength\tMin\tMax\tMean\tMissing\tMedian\tStd dev\r\n" +
        "visits\ttext\t\t6\t\tvisits left\t\t\t1 (10%)\t\t\r\n",
    );
  });

  test("in a comparison a block copies the values of the table that holds it", async () => {
    const view = await counted("comparison");
    const [left, right] = tables(view);
    cell(right!, "visits", "Min").fire("click");
    cell(right!, "rating", "Max").fire("click", { shiftKey: true });
    left!.focus();
    assert.equal(view.copyText(), "visits right\t\r\nrating right\t\r\n");
    cell(left!, "visits", "Min").fire("click");
    cell(left!, "rating", "Max").fire("click", { shiftKey: true });
    assert.equal(view.copyText(), "visits left\t\r\nrating left\t\r\n");
  });

  test("with no row there is nothing to copy", () => {
    const view = new ColumnsView(host("viewer"), CLOCK);
    view.show(true);
    assert.equal(view.copyText(), undefined);
  });
});
