/**
 * Where the focus goes on the [[setup tab]]'s card, away from the DOM. A
 * small fake stands in for the card's buttons and the document's focus.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { SetupFocus } from "./setup-focus.ts";

/** The card's buttons, by label, and the label that has the focus. */
class FakeCard {
  buttons: string[] = [];
  focused: string | undefined;

  /** Draw `labels` as new buttons: a focused button that goes takes the focus with it. */
  draw(labels: string[]): void {
    this.buttons = labels;
    if (this.focused !== undefined && !labels.includes(this.focused)) {
      this.focused = undefined;
    }
  }

  readonly view = {
    first: () => {
      const label = this.buttons[0];
      return label === undefined ? undefined : { focus: () => (this.focused = label) };
    },
    holdsFocus: () => this.focused !== undefined,
  };
}

const RUNNING = ["Cancel", "Show Log"];
const READY = ["Open a File…", "Compare Two Files…", "Close"];

describe("the focus on the setup tab's card", () => {
  test("goes to the first button when the host asks, also before the card comes", () => {
    const card = new FakeCard();
    const focus = new SetupFocus(card.view);
    focus.want();
    assert.equal(card.focused, undefined);
    focus.redraw(() => card.draw(RUNNING));
    assert.equal(card.focused, "Cancel");
  });

  test("goes from Cancel to Open a File… when the card turns Ready", () => {
    const card = new FakeCard();
    const focus = new SetupFocus(card.view);
    focus.redraw(() => card.draw(RUNNING));
    focus.want();
    assert.equal(card.focused, "Cancel");
    focus.redraw(() => card.draw(READY));
    assert.equal(card.focused, "Open a File…");
  });

  test("is not taken at Ready in a tab that opened by itself", () => {
    const card = new FakeCard();
    const focus = new SetupFocus(card.view);
    focus.redraw(() => card.draw(RUNNING));
    focus.redraw(() => card.draw(READY));
    assert.equal(card.focused, undefined);
  });

  test("goes to a button only once for each ask", () => {
    const card = new FakeCard();
    const focus = new SetupFocus(card.view);
    focus.want();
    focus.redraw(() => card.draw(RUNNING));
    // The user moves the focus off the card, then the card turns Ready.
    card.focused = undefined;
    focus.redraw(() => card.draw(READY));
    assert.equal(card.focused, undefined);
  });
});
