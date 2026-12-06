/**
 * When a wait is late: how long it runs before the view shows that it waits.
 *
 * The ghost of a file still read (`loading.ts`) and the muted figures
 * (`figure-count.ts`) share this delay, so a fast wait shows neither of them.
 * No DOM, so a module with no DOM can read it.
 */

/** How long a wait runs before the view shows it: a fast one never flashes. */
export const QUIET = 300;
