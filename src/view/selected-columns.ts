/**
 * The only group of items a column's ⋮ menu has when two or more columns
 * are selected from their headers and the ⋮ is on one of them: each item acts
 * on all the selected columns at once. The viewer and the comparison both draw
 * the group from this function (parity).
 */
import type { GridSelection } from "./selecting.ts";

/** What the menu knows when it opens. */
export type GroupAsked = {
  /** The [[grid selection]]. Only its columns count, not its rows or cells. */
  selection: GridSelection;
  /** The key of the column whose ⋮ is open. */
  column: string;
  /** The keys of the columns on screen, in the order the grid draws them. */
  layout: readonly string[];
  /** The keys of the pinned columns. */
  pinned: readonly string[];
  /** The roles of the edited profile, or nothing where roles are not offered (a viewer). */
  roles?: GroupRoles | undefined;
};

/** The [[column role]]s a comparison offers the group, from the draft. */
export type GroupRoles = {
  /** The keys of the key columns. */
  key: readonly string[];
  /** The keys of the ignored columns. */
  ignored: readonly string[];
  /** The columns in one file only, by key: their name and the file that has them. */
  oneSided: ReadonlyMap<string, { name: string; side: "left" | "right" }>;
};

/** What an item of the group does. */
export type GroupAction = "key" | "ignore" | "pin" | "hide";

/** One item of the group. */
export type GroupItem = {
  action: GroupAction;
  /** The columns the item changes, in their order on screen. Its count is their number. */
  keys: string[];
  /** Whether it is the undo word (Unpin, Remove from Key, Stop Ignoring): every selected column already has the state. */
  undo: boolean;
  /** Why the item cannot be pressed, or nothing when it can. */
  disabled: string | undefined;
};

/**
 * The group, or nothing when it does not show: fewer than two columns
 * selected, or the ⋮ on a column that is not selected.
 */
export function selectedColumnsGroup(asked: GroupAsked): GroupItem[] | undefined {
  const { selection, column, layout, pinned } = asked;
  // In the order the grid draws them, and only those on screen.
  const selected = layout.filter((key) => selection.columns.has(key));
  if (selected.length < 2 || !selected.includes(column)) {
    return undefined;
  }
  const shown = [stateItem("pin", selected, new Set(pinned)), item("hide", selected)];
  return asked.roles ? [...roleItems(selected, asked.roles), ...shown] : shown;
}

/**
 * The key and the ignore items. Ignore takes a key column out of the key, so
 * a key column counts for it. Only a column both files have can be a key, so
 * a one-sided column makes the key item one the user cannot press, with the
 * count of all the selected columns.
 */
function roleItems(selected: string[], roles: GroupRoles): GroupItem[] {
  // The first one-sided column on screen.
  const only = selected.map((one) => roles.oneSided.get(one)).find((one) => one !== undefined);
  const key = only
    ? {
        ...item("key", selected),
        disabled: `${only.name} is only in the ${only.side} file, so it cannot be a key column.`,
      }
    : stateItem("key", selected, new Set(roles.key));
  return [key, stateItem("ignore", selected, new Set(roles.ignored))];
}

/** An item that changes `keys`, with no undo and nothing in its way. */
function item(action: GroupAction, keys: string[]): GroupItem {
  return { action, keys, undo: false, disabled: undefined };
}

/**
 * An item that gives the selected columns a state some may already have: it
 * changes only those that do not have it, or, when every one has it, it is
 * the undo and changes them all.
 */
function stateItem(
  action: GroupAction,
  selected: string[],
  having: ReadonlySet<string>,
): GroupItem {
  const lacking = selected.filter((key) => !having.has(key));
  return lacking.length > 0 ? item(action, lacking) : { ...item(action, selected), undo: true };
}
