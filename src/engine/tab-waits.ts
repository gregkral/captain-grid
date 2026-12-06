/**
 * Tabs that wait for something outside them: for setup's Retry, or for the user
 * to trust the folder (ADR-0104). Each tab holds how it opens again.
 */
import { UNTRUSTED_FOLDER, type EngineError } from "./errors.ts";

/** A tab, as much of it as a wait reads. */
type WaitingTab = { readonly closed: boolean };

/** The tabs that wait for one event. A tab closed before the event does not open again. */
export class TabWaits {
  #waiting = new Map<WaitingTab, () => Promise<unknown>>();

  /** `tab` opens with `again` when the event comes. */
  wait(tab: WaitingTab, again: () => Promise<unknown>): void {
    this.#waiting.set(tab, again);
  }

  /** `tab` no longer waits. */
  forget(tab: WaitingTab): void {
    this.#waiting.delete(tab);
  }

  /** The event came: each tab that is still open opens again, once. */
  openAgain(): void {
    const waiting = [...this.#waiting];
    this.#waiting.clear();
    for (const [tab, again] of waiting) {
      if (!tab.closed) {
        void again();
      }
    }
  }
}

/**
 * Add or remove `tab`'s wait for trust (ADR-0104), now that it shows `failure`:
 * only a tab that shows `untrusted_folder` waits.
 */
export function updateTrustWait(
  waits: TabWaits,
  failure: EngineError,
  tab: WaitingTab,
  again: () => Promise<unknown>,
): void {
  if (failure.code === UNTRUSTED_FOLDER) {
    waits.wait(tab, again);
  } else {
    waits.forget(tab);
  }
}
