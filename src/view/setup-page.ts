/**
 * The [[setup tab]]'s page (ADR-0080): the ghost grid and the setup card, and
 * nothing of the grid app, so it is its own small bundle beside the tab's.
 *
 * The host sends the one current setup's progress as the page is built and
 * at each event. The card's buttons go back to the host as a file tab's do.
 * Here, and in no file tab, the focus can start on the card's first button:
 * only when the host says the user opened or showed the tab, so a tab that
 * opened by itself does not take the focus from where the user works
 * (`SetupFocus`).
 */
import { setupGhost } from "./loading.ts";
import type { FromSetupTab, ToSetupTab } from "./messages.ts";
import { SetupFocus } from "./setup-focus.ts";

declare function acquireVsCodeApi(): { postMessage(message: FromSetupTab): void };

const host = acquireVsCodeApi();
const page = setupGhost((action) => host.postMessage({ type: "setup", action }));
document.body.append(page.element);
const focus = new SetupFocus({
  first: () => page.element.querySelector<HTMLButtonElement>(".setupbuttons button") ?? undefined,
  holdsFocus: () =>
    page.element.querySelector(".setupbuttons")?.contains(document.activeElement) ?? false,
});

window.addEventListener("message", (event: MessageEvent<ToSetupTab>) => {
  const { data } = event;
  if (data.type === "focus") {
    focus.want();
  } else if (data.type === "setup") {
    focus.redraw(() => page.setup(data.progress));
  }
});

host.postMessage({ type: "ready" });
