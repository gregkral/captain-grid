/**
 * Where the keyboard focus goes when the tab takes it, away from the DOM.
 *
 * The questions only this file can get wrong: *is a focus the tab's first*,
 * which makes the grid select its first cell seen as on open, and *does a
 * grid that waits for its rows still get them*, after a click, a key or a
 * focus elsewhere. A small fake of the window and the document stands in for
 * the browser: only the focus events and the calls that `TabFocus` makes.
 */
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { TabFocus } from "./tab-focus.ts";

/** The listeners of a fake window or document, by event type. */
class FakeTarget {
  readonly #listeners = new Map<string, ((event: { target: unknown }) => void)[]>();

  addEventListener(type: string, listener: (event: { target: unknown }) => void): void {
    this.#listeners.set(type, [...(this.#listeners.get(type) ?? []), listener]);
  }

  fire(type: string, target: unknown = this): void {
    for (const listener of this.#listeners.get(type) ?? []) {
      listener({ target });
    }
  }
}

/** The document: which element has the focus, and whether the window has it. */
class FakeDocument extends FakeTarget {
  readonly body = new FakeTarget();
  activeElement: unknown = this.body;
  focused = true;

  hasFocus(): boolean {
    return this.focused;
  }
}

let document: FakeDocument;
let window: FakeTarget;

/** An element that takes the focus while it shows, as the browser's does. */
class FakeElement extends FakeTarget {
  isConnected = true;
  shown = true;

  checkVisibility(): boolean {
    return this.shown;
  }

  focus(): void {
    if (!this.shown || document.activeElement === this) {
      return;
    }
    document.activeElement = this;
    document.focused = true;
    this.fire("focus");
    document.fire("focusin", this);
  }
}

/** The two grids of a comparison, and a control of the bar. */
let left: FakeElement;
let right: FakeElement;
let control: FakeElement;
let tabFocus: TabFocus;
/** Whether each focus that `left` took was the tab's first, in order. */
let fresh: boolean[];
/** Whether each focus that `left` took was keyboard focus, in order. */
let keyed: boolean[];
/** Whether Tab or Shift+Tab moves the focus now, as the keyboard focus helper says. */
let tabbed: boolean;

beforeEach(() => {
  document = new FakeDocument();
  window = new FakeTarget();
  Object.assign(globalThis, { document, window, HTMLElement: FakeElement });
  left = new FakeElement();
  right = new FakeElement();
  control = new FakeElement();
  tabbed = false;
  tabFocus = new TabFocus(
    () => [left, right] as unknown as HTMLElement[],
    () => tabbed,
  );
  fresh = [];
  keyed = [];
  left.addEventListener("focus", () => {
    fresh.push(tabFocus.fresh(left as unknown as HTMLElement));
    keyed.push(tabFocus.keyboardFocus(left as unknown as HTMLElement));
  });
});

afterEach(() => {
  for (const name of ["document", "window", "HTMLElement"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

/** The user leaves the tab: VS Code takes the focus off the element that had it. */
function leave(): void {
  document.activeElement = document.body;
  document.focused = false;
}

/** The user comes back to the tab (Ctrl+1). */
function comeBack(): void {
  document.focused = true;
  window.fire("focus");
}

/** One task, the time that `TabFocus` gives a focus to arrive. */
const task = (): Promise<void> => new Promise((done) => setTimeout(done));

describe("the focus that the tab gives", () => {
  test("is the first, as on open, when nothing in the tab had the focus", () => {
    tabFocus.taken();
    assert.equal(document.activeElement, left);
    assert.deepEqual(fresh, [true]);
    assert.equal(tabFocus.fresh(left as unknown as HTMLElement), false);
  });

  test("is the first when the grid shows only after the open", () => {
    left.shown = false;
    tabFocus.taken();
    left.shown = true;
    tabFocus.drawn();
    assert.equal(document.activeElement, left);
    assert.deepEqual(fresh, [true]);
  });

  test("is not the first when it goes back to what had it", () => {
    tabFocus.taken();
    control.focus();
    leave();
    comeBack();
    assert.equal(document.activeElement, control);
    left.focus();
    leave();
    comeBack();
    assert.equal(document.activeElement, left);
    // The open, the user's own focus, and the focus back.
    assert.deepEqual(fresh, [true, false, false]);
  });

  test("is not the first when the grid had it before a click on no control", async () => {
    tabFocus.taken();
    document.activeElement = document.body;
    document.fire("focusout");
    await task();
    leave();
    comeBack();
    assert.equal(document.activeElement, left);
    assert.deepEqual(fresh, [true, false]);
  });
});

describe("a grid that waits for its rows on open", () => {
  test("gets them while it keeps the focus, once", () => {
    tabFocus.taken();
    tabFocus.awaitRows(left as unknown as HTMLElement);
    assert.equal(tabFocus.rowsLanded(), left);
    assert.equal(tabFocus.rowsLanded(), undefined);
  });

  test("does not get them after a key or a click in the tab", () => {
    for (const type of ["keydown", "pointerdown"]) {
      tabFocus.taken();
      tabFocus.awaitRows(left as unknown as HTMLElement);
      document.fire(type);
      assert.equal(tabFocus.rowsLanded(), undefined, type);
    }
  });

  test("does not get them after the focus went elsewhere", () => {
    tabFocus.taken();
    tabFocus.awaitRows(left as unknown as HTMLElement);
    right.focus();
    assert.equal(tabFocus.rowsLanded(), undefined);
  });
});

describe("keyboard focus on a grid", () => {
  test("is focus that Tab or Shift+Tab moves", () => {
    tabbed = true;
    left.focus();
    assert.deepEqual(keyed, [true]);
  });

  test("is not the focus that the tab gives, on open or back, even while Tab is down", () => {
    tabbed = true;
    tabFocus.taken();
    leave();
    comeBack();
    assert.deepEqual(keyed, [false, false]);
  });

  test("is not focus from a click, with no key", () => {
    left.focus();
    assert.deepEqual(keyed, [false]);
  });
});
