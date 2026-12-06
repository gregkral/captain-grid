/**
 * When a comparison is no longer of what is on disk.
 *
 * A pair whose files have moved since they were read is a [[stale comparison]]:
 * the control lights and names the side that moved, and nothing is re-read
 * until the user presses it (ADR-0024). Every pair is read as it opens,
 * whatever its size, so this is the only state the control has to say.
 *
 * **Stale is a state and not a queue of events.** A save that writes a file in
 * several passes produces several watcher events, and announcing each of them
 * would light an already-lit control three times and say the same sentence
 * three times over. So what is held is the set of sides that have moved, and
 * only the first write to a side is news.
 *
 * Nothing here imports `vscode`: the watcher is VS Code's and the sequencing is
 * `extension.ts`'s, and what is left — whether an event wrote the file at all,
 * which side moved, whether that is news, and whether a read has covered it —
 * is the part worth testing on its own.
 */
import type { Described } from "./engine/comparison.ts";

/** Which of the two files something is about. The panes' own two words. */
export type Side = "left" | "right";

/** Both sides, in the order the panes read. */
export const SIDES: readonly Side[] = ["left", "right"];

/** What state a side's file is in relative to what the comparison was read from. */
export class Staleness {
  #moved = new Set<Side>();

  /**
   * A write landed on one side. Answers whether that is news worth announcing.
   *
   * The second pass of a multi-pass save answers `false`: the control is
   * already lit and already naming this side, and there is nothing to say.
   */
  moved(side: Side): boolean {
    if (this.#moved.has(side)) {
      return false;
    }
    this.#moved.add(side);
    return true;
  }

  /** The sides that have moved, in the order the panes read them. */
  get sides(): Side[] {
    return SIDES.filter((side) => this.#moved.has(side));
  }

  /** Whether the comparison is of something that is no longer on disk. */
  get stale(): boolean {
    return this.#moved.size > 0;
  }

  /** The sides were exchanged (ADR-0067): each moved file is on the other side now. */
  exchange(): void {
    this.#moved = new Set([...this.#moved].map((side) => (side === "left" ? "right" : "left")));
  }

  /**
   * A read has answered, and it answered for these sides.
   *
   * The sides it covered rather than all of them, because a file written while
   * the read was running is not in the comparison that read produced — the read
   * began before the write did. Clearing everything there would leave the user
   * looking at an alignment that is already out of date with an unlit control.
   */
  settle(sides: readonly Side[]): void {
    for (const side of sides) {
      this.#moved.delete(side);
    }
  }
}

/** A file's modification time and size, as `stat` gives them; `undefined` when there is no file. */
export type Stamp = { modified: number; size: number } | undefined;

/**
 * Which of a watcher's events over one file are writes.
 *
 * A watcher's event is not a write on every platform. On Windows, VS Code
 * watches a file outside the workspace with node's `fs.watch`, which asks to be
 * told of a change to its last-access time, and NTFS moves that time when the
 * file is read — at most once an hour, so only a file not read in the last hour
 * says so. Opening a [[viewer]] on such a file is the [[engine]] reading it, and its
 * refresh lit before anything had been written. What has been written is what
 * moves the file's modification time or size; an event that moves neither is
 * dropped here, before `Staleness` or `FileStaleness` hears of it.
 */
export class Writes {
  #last: Stamp;

  /** Watching begins with the file standing at `first`, before it is read. */
  constructor(first: Stamp) {
    this.#last = first;
  }

  /** The watcher fired, and the file now stands at `now`. Answers whether it was written. */
  landed(now: Stamp): boolean {
    const written = now?.modified !== this.#last?.modified || now?.size !== this.#last?.size;
    this.#last = now;
    return written;
  }
}

/**
 * Whether a [[viewer]] is of what is on disk: the one-file form of `Staleness`.
 *
 * The same two rules — stale is a state, so only the first write is news; and
 * a read settles only what had been written when it began — over one file, so
 * there is no side to name. Counted rather than held as a flag, because a file
 * written again while its read is running is written after the read began even
 * though it was already stale, and a flag cannot tell that write from the first.
 */
export class FileStaleness {
  #written = 0;
  #read = 0;

  /** A write landed. Answers whether that is news worth announcing. */
  moved(): boolean {
    const news = !this.stale;
    this.#written += 1;
    return news;
  }

  /** Whether the viewer is of something that is no longer on disk. */
  get stale(): boolean {
    return this.#written > this.#read;
  }

  /**
   * A read is beginning. Answers what to call when it has answered, which
   * settles the writes it saw and none that came after.
   */
  reading(): () => void {
    const seen = this.#written;
    return () => {
      this.#read = Math.max(this.#read, seen);
    };
  }

  /**
   * The viewer is of another file now (ADR-0061): every write so far was to
   * the one it left, so none is news about this one.
   */
  forget(): void {
    this.#read = this.#written;
  }
}

/**
 * Whether a table that a tab reads again is the same as at its last read of the
 * same sheets. The place that a user left on a sheet comes back only then
 * (ADR-0032, amendment of 2026-11-11). The scroll, the [[grid selection]] and
 * the [[difference cursor]] name rows. Those rows are the same rows only where
 * nothing changed. Elsewhere the place follows the refresh rule (ADR-0024,
 * ADR-0039).
 *
 * A table is the sheets of the files that the tab read: the one file of a
 * viewer, or the pair of a comparison. It is the same as at the last read
 * where each file has the same `Stamp` (the stamp `Writes` compares). The tab
 * must also read it the same way: the same sheet, [[header row]], delimiter
 * and encoding. The tab says if a write landed while the read ran. Then the
 * read is not known to be what the file holds, so it is not the same table.
 */
export class TableReads {
  /** The file at a path now: `undefined` for no file, and `null` for one that cannot be stat'd. */
  #stamp: (path: string) => Stamp | null;
  /** How each table was at the last read by the tab, by its files and sheets. */
  #last = new Map<string, string>();

  constructor(stamp: (path: string) => Stamp | null) {
    this.#stamp = stamp;
  }

  /**
   * The tab read `files`, the sheets of the files at `paths` (`null` for a
   * side with no file). `stale` says that a write landed during the read.
   * Keep this read as the last read of its table.
   */
  note(paths: readonly (string | null)[], files: readonly Described[], stale: boolean): void {
    this.#note(paths, files, stale);
  }

  /**
   * As `note`, and give back whether the table is the same as at the last read
   * before this one.
   */
  sameAsLast(
    paths: readonly (string | null)[],
    files: readonly Described[],
    stale: boolean,
  ): boolean {
    const { before, now } = this.#note(paths, files, stale);
    return now !== undefined && before === now;
  }

  /** Keep this read as the last read. Give back how the table was then and now: `now` is nothing where the read is not known. */
  #note(
    paths: readonly (string | null)[],
    files: readonly Described[],
    stale: boolean,
  ): { before: string | undefined; now: string | undefined } {
    const table = JSON.stringify([paths, files.map((file) => file.sheet)]);
    const stamps = paths.map((path) => (path === null ? undefined : this.#stamp(path)));
    const before = this.#last.get(table);
    if (stale || stamps.includes(null)) {
      this.#last.delete(table);
      return { before, now: undefined };
    }
    const now = JSON.stringify([stamps, files]);
    this.#last.set(table, now);
    return { before, now };
  }
}
