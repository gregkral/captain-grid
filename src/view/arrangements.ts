/**
 * The arrangement of each sheet that the user left. It is kept while the user
 * is on another sheet (ADR-0032, amendment of 2026-11-11).
 *
 * A viewer keeps one for each sheet. A comparison keeps one for each pair of
 * sheets (left sheet, right sheet), as it keeps the profile and the widths. A
 * sheet that the tab did not see has none, so it starts afresh. Nothing of one
 * sheet goes to another. The page keeps them, not the host. Thus they live as
 * long as a [[lens]] does. A hidden tab keeps them (ADR-0060). A window reload
 * or a closed tab loses them (ADR-0063). The viewer and the comparison both
 * keep theirs here (parity).
 *
 * The tab says what an arrangement holds. This module keeps it as given.
 */
import type { Side } from "../stale.ts";

/** The sheet on each side of a table: a viewer's on `left`, and `""` for a side with no sheet. */
export type Sheets = Readonly<Record<Side, string>>;

/** The arrangements of the sheets the user left, by sheet or pair of sheets. */
export class Arrangements<Arrangement> {
  readonly #kept = new Map<string, Arrangement>();

  /** Keep `arrangement` as what `sheets` was left with, in place of what was kept for them before. */
  keep(sheets: Sheets, arrangement: Arrangement): void {
    this.#kept.set(key(sheets), arrangement);
  }

  /**
   * The arrangement of `sheets`, or nothing for sheets that the tab did not
   * see. From now on it is the arrangement on screen, so this forgets it. When
   * the user leaves the sheets again, the tab keeps what they have then.
   */
  take(sheets: Sheets): Arrangement | undefined {
    const at = key(sheets);
    const arrangement = this.#kept.get(at);
    this.#kept.delete(at);
    return arrangement;
  }

  /**
   * The sides were exchanged (ADR-0067). Keep every pair the other way round,
   * as (right sheet, left sheet). Apply `change` to each arrangement, as the
   * exchange changes the arrangement on screen.
   */
  exchange(change: (arrangement: Arrangement) => Arrangement): void {
    const mirrored = [...this.#kept].map(([at, arrangement]) => {
      const [left, right] = JSON.parse(at) as [string, string];
      return [key({ left: right, right: left }), change(arrangement)] as const;
    });
    this.#kept.clear();
    for (const [at, arrangement] of mirrored) {
      this.#kept.set(at, arrangement);
    }
  }

  /** Forget every arrangement: a side pointed at another file is another workbook (ADR-0055). */
  forget(): void {
    this.#kept.clear();
  }
}

/** One key for a pair of sheets, which no other pair has: a sheet name may hold any character. */
function key(sheets: Sheets): string {
  return JSON.stringify([sheets.left, sheets.right]);
}
