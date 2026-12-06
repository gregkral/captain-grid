/**
 * The keyboard focus helper, away from the DOM: which key moved the focus that
 * comes now, and the mark on a control that the focus came to with no such
 * key. A small fake of the window stands in for the browser: only the keydown
 * and focusin listeners that the module adds as it loads.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";

/** A control's class list, as much of it as the module uses. */
class Classes {
  readonly names = new Set<string>();
  contains(name: string): boolean {
    return this.names.has(name);
  }
  toggle(name: string, on: boolean): void {
    if (on) {
      this.names.add(name);
    } else {
      this.names.delete(name);
    }
  }
}

/** The window's keydown listeners, which a test fires as the browser does. */
const listeners: ((event: { key: string; shiftKey: boolean }) => void)[] = [];
/** The window's focusin listeners, which a test fires as the browser does. */
const focusins: ((event: { target: unknown }) => void)[] = [];
let keyboardFocus: () => boolean;
let focusAgain: (control: Control, was: Control) => void;

/** A control: it takes the focus as the browser gives it, and tells the focusin listeners. */
class Control {
  readonly classList = new Classes();
  focus(): void {
    page.activeElement = this;
    for (const listener of focusins) {
      listener({ target: this });
    }
  }
}

/** The document, as much of it as the module uses. */
const page: { activeElement: Control | undefined } = { activeElement: undefined };

before(async () => {
  Object.assign(globalThis, {
    HTMLElement: Control,
    document: page,
    window: {
      addEventListener: (type: string, listener: never) =>
        (type === "focusin" ? focusins : listeners).push(listener),
    },
  });
  ({ keyboardFocus, focusAgain } = (await import("./hover-dom.ts")) as unknown as {
    keyboardFocus: typeof keyboardFocus;
    focusAgain: typeof focusAgain;
  });
});

after(() => {
  for (const name of ["window", "document", "HTMLElement"]) {
    Reflect.deleteProperty(globalThis, name);
  }
});

/** The user presses `key` (with Shift when `shift`), and the browser moves the focus in that task. */
function press(key: string, shift = false): void {
  for (const listener of listeners) {
    listener({ key, shiftKey: shift });
  }
}

/** One task, after which the key no longer moved the focus. */
const task = (): Promise<void> => new Promise((done) => setTimeout(done));

describe("keyboard focus", () => {
  test("is focus that Tab or Shift+Tab moves", async () => {
    press("Tab");
    assert.equal(keyboardFocus(), true);
    await task();
    press("Tab", true);
    assert.equal(keyboardFocus(), true);
    await task();
  });

  test("is not focus with no key, as the tab gives it or a click does", () => {
    assert.equal(keyboardFocus(), false);
  });

  test("is not focus after an arrow or Escape, as in a grid that has the focus", async () => {
    for (const key of ["ArrowDown", "ArrowRight", "Escape", "Enter"]) {
      press(key);
      assert.equal(keyboardFocus(), false, key);
      await task();
    }
  });

  test("ends one task after the Tab", async () => {
    press("Tab");
    await task();
    assert.equal(keyboardFocus(), false);
  });
});

describe("a control that the focus comes to", () => {
  /** A control takes the focus now, and the classes it has after. */
  const focused = (): Set<string> => {
    const control = new Control();
    control.focus();
    return control.classList.names;
  };

  test("with no key, as the tab gives it back after Escape, is marked given", async () => {
    assert.deepEqual([...focused()], ["given"]);
    press("Escape");
    assert.deepEqual([...focused()], ["given"]);
    await task();
  });

  test("with Tab, Shift+Tab or an arrow is not marked given", async () => {
    for (const [key, shift] of [
      ["Tab", false],
      ["Tab", true],
      ["ArrowRight", false],
    ] as const) {
      press(key, shift);
      assert.deepEqual([...focused()], [], key);
      await task();
    }
  });

  test("again, after a repaint, keeps the keyboard focus of the control it stands in for", async () => {
    const was = new Control();
    press("Tab");
    was.focus();
    await task();
    // Enter on it repaints it, and the new control takes the focus with no focus key.
    press("Enter");
    const control = new Control();
    focusAgain(control, was);
    assert.equal(page.activeElement, control);
    assert.deepEqual([...control.classList.names], []);
    await task();
  });

  test("again, after a repaint, stays given where the control it stands in for was", () => {
    const was = new Control();
    was.focus();
    const control = new Control();
    focusAgain(control, was);
    assert.deepEqual([...control.classList.names], ["given"]);
  });
});
