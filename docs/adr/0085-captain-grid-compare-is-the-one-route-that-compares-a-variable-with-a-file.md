---
Status: accepted
---

# `captain_grid.compare` is the one route that compares a variable with a file

A notebook user often wants to know if a cleaned frame is the same as the file it came from. **`captain_grid.compare(left, right)` in a notebook cell takes a frame or a path on each side: two frames, a frame and a file in either order, or two files.** A frame side is a [[snapshot]] of the frame that the call got (ADR-0051, ADR-0052). Captain Grid takes it when the cell ends, so later cells do not change it. The tab opens at once, with its ghost, and reads when the snapshots are written. A file side is the file, as in any comparison: it has its path field, and it is announced when it changes on disk (ADR-0024). A relative path is read from the kernel's working folder, as the user's other code reads it. A path to no file raises `FileNotFoundError` in the cell, where the user made the mistake. A path to a folder raises `IsADirectoryError`.

**The menus still never compare a variable with a file.** In the menus, the order of two clicks says which side is which (ADR-0027). A stash that holds a file or a snapshot would make the user remember which kind was selected, in two views that do not show each other's selection. A call has no such problem: the user types both sides, in order, in one line. So the call adds the mixed pair and the menus keep their rule.

**Each side of a comparison says if it is a snapshot.** A pair is not "of snapshots" or "of files" as a whole. A snapshot side shows its title read-only and is never pointed at a file. A file side keeps its path field and its announcement. In a mixed pair, Refresh reads the file side again. Its note says that the frame side needs the cell run again, because only the cell takes a frame again. Refresh of two frames is turned off and says to run the cell again.

**The hook installs whatever `captainGrid.notebook.output` says.** This supersedes a part of ADR-0052, which said that the setting keeps the hook out of the kernel. `import captain_grid` is not a way to draw an output, so the setting adds or removes only the frame formatter. When the setting goes off, the kernel releases the frames that it displayed, as before.

**The kernel holds compared frames apart from displayed frames.** ADR-0052 keeps the last 16 displayed frames. `compare` keeps the last 16 frames that it got, in a store of its own. So the frames that later cells display do not push out a compared frame before Captain Grid takes its snapshot. Turning the setting off does not release them.

**Considered Options**: *a `Compare with File…` menu item on a variable* (rejected: see above); *a snapshot of a file side, so that a mixed pair is two snapshots* (rejected: the file side would lose its path field and its announcement, and the user asked for the file, not for a copy of it); *a relative path read from the workspace folder* (rejected: the kernel's working folder is what the path means to the user's other code).
