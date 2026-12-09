/**
 * The [[setup tab]] (ADR-0080): a tab of its own that shows the one current
 * [[setup]] on the setup card, over the ghost grid.
 *
 * It opens by itself after a fresh install. It also opens on a click of the
 * status-bar item for any setup. After Ready it stays until the user closes
 * it. A viewer or comparison tab that opens after Ready also closes it
 * (`extension.ts`). Its Ready card has Open a File…, Compare Two Files… and
 * Close. Only this tab handles them. Cancel, Retry and Show Log go to the
 * shared handler.
 *
 * It has no serializer, so VS Code does not restore it after a reload.
 * Activation opens it again while setup is still necessary. A restored copy
 * would be a second one.
 */
import * as vscode from "vscode";
import type { Setup, SharedSetupButton } from "../engine/setup.ts";
import type { FromSetupTab, ToSetupTab } from "./messages.ts";
import { tabIcon, tabOptions, tabPage } from "./panel.ts";

/** The view type of the setup tab's panel. */
export const SETUP_TAB_TYPE = "captainGrid.setup";
/** What the setup tab is called in the tab strip. */
export const SETUP_TAB_TITLE = "Captain Grid Setup";

export class SetupTab {
  #panel: vscode.WebviewPanel;
  #unsubscribe: () => void = () => {};
  /** Whether the user opened or showed the tab, so its card's first button takes the focus. */
  #focus: boolean;

  /**
   * Open the setup tab on `setup`, with `pressed` for its card's shared
   * buttons. With `preserveFocus`, the focus stays where the user has it.
   */
  constructor(
    assets: vscode.Uri,
    setup: Setup,
    pressed: (action: SharedSetupButton) => void,
    preserveFocus: boolean,
  ) {
    const panel = vscode.window.createWebviewPanel(
      SETUP_TAB_TYPE,
      SETUP_TAB_TITLE,
      { viewColumn: vscode.ViewColumn.Active, preserveFocus },
      tabOptions(assets),
    );
    this.#panel = panel;
    this.#focus = !preserveFocus;
    panel.iconPath = tabIcon(assets);
    panel.webview.onDidReceiveMessage((message: FromSetupTab) => {
      if (message.type === "ready") {
        // A page built again hears the current progress at once, then each event.
        this.#unsubscribe();
        this.#unsubscribe = setup.subscribe((progress) => this.#tell({ type: "setup", progress }));
        if (this.#focus) {
          this.#tell({ type: "focus" });
        }
        return;
      }
      const { action } = message;
      // A click in the tab makes its group the active one, and both
      // commands open their tab in the active group: in this tab's group.
      if (action === "open") {
        void vscode.commands.executeCommand("captainGrid.pickViewer");
      } else if (action === "compare") {
        void vscode.commands.executeCommand("captainGrid.compareTwoFiles");
      } else if (action === "close") {
        panel.dispose();
      } else {
        pressed(action);
      }
    });
    panel.onDidDispose(() => this.#unsubscribe());
    panel.webview.html = tabPage(panel.webview, assets, SETUP_TAB_TITLE, { script: "setup.js" });
  }

  /** Be told when the user closes it. */
  onClose(listener: () => void): void {
    this.#panel.onDidDispose(listener);
  }

  /**
   * Bring it to the front: the tab is never opened twice. With
   * `preserveFocus`, the focus stays where the user has it.
   */
  reveal(preserveFocus: boolean): void {
    this.#panel.reveal(undefined, preserveFocus);
    if (!preserveFocus) {
      this.#focus = true;
      this.#tell({ type: "focus" });
    }
  }

  #tell(told: ToSetupTab): void {
    void this.#panel.webview.postMessage(told);
  }

  dispose(): void {
    this.#panel.dispose();
  }
}
