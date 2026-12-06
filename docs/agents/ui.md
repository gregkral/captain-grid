# Seeing a change in the tab

To see a change in the tab, use `make ui-look`. It opens one VS Code window in
a Docker container and writes a screenshot. It does not touch the developer's
screen, pointer, keyboard or clipboard. Then Read the screenshot (`tmp/ui.png`,
or the `SHOT=` file).

- `make ui-look FILE=tmp/biga.parquet` shows a viewer tab.
- `make ui-look LEFT=tmp/mida.xlsx RIGHT=tmp/midb.xlsx` shows a comparison tab.
- `STEPS='click 600,300; scroll 0,400; type [cost] > 3; key enter'` does these
  actions, in this order, before the screenshot. Coordinates are the
  screenshot's pixels: read them from the PNG, and do not divide them by 2.
  `hover x,y` moves the pointer there (for a hover card). `key Shift+ArrowRight`
  extends a selection. `keydown ArrowDown` holds a key down (a second
  `keydown` of the same key is a repeat) and `keyup ArrowDown` releases it.
  A `keydown` does not wait for the window to settle, so the screenshot
  shows the state while the key is down. `wait 600` waits that many ms, and
  the next step or the screenshot comes at once after it, for a state that
  comes after a delay (figures that a slow count mutes). `hold` makes each
  count of the selection figures slow from then on, until `release` lets the
  held counts through, so a small file shows the foot of a slow count.
- `SHOT=tmp/other.png` writes the screenshot to a different file.
- `THEME='Default Light Modern'` opens the window in that colour theme, and
  `WIDTH=900` makes the window that many pixels wide, for a narrow tab. A
  `THEME` that is not a theme's setting name stops the look with a message.

Each look packages the current build and starts from the same state. Nothing
stays from an earlier look, so give all the steps in one call. A look takes
about 18 s, or about 48 s when it must first build the profile.

`make ui-look` needs Docker. On macOS, it and `make test-e2e` (the UI suite)
start Docker in the background and build the image themselves when necessary.
Do not start or restart Docker by hand. If Docker cannot start, the target says
so: tell the developer.

Run `make test-e2e-mac`, `make test-e2e-slow` and `make scroll-cost` only when
the developer asks (see `CLAUDE.md`, "UI suite").

## The developer's own window

Use these targets only when the developer asks. They move the real pointer,
type into the window that has the focus, and can reload the developer's VS Code
window. They drive the VS Code window you are running in (macOS; the terminal
needs Screen Recording and Accessibility permission). The comparison lands in
this window, so a second one (`code -n`) does not help.

1. `make ui-refresh` when the change is only in the webview's code (`src/view/`,
   less `panel.ts` and `viewer-panel.ts`, which run in the extension host). For
   a change to the extension's own code, `make ui-reload` instead; it reloads
   the whole window and this session keeps running, but its IDE tools
   (`mcp__ide__*`) disconnect until the session is restarted.
2. `make ui-compare LEFT=tmp/mida.xlsx RIGHT=tmp/midb.xlsx` (or
   `make ui-view FILE=…`). It opens a `vscode://` link, so the tab lands in
   about a second. VS Code asks "Allow 'Captain Grid' extension to open this URI?"
   only until "Do not ask me again" is ticked once on a machine; if it shows,
   ask the user to tick it rather than ticking it yourself.
3. `make ui-shot`, then Read `tmp/ui.png`.
4. `make ui-click` / `make ui-scroll` to act on it. They take screen points: a
   full screenshot's pixel ÷ 2 on Retina, or the Read tool's displayed
   coordinate × its stated scale ÷ 2. System Events' `click at` hangs over the
   webview. The panes share one sideways offset, so a scroll moves both; they
   only part where one side runs out of columns.

Screenshot again right before clicking: the user may be resizing panels, and a
resize closes open menus. Undo anything you toggled (pins, roles) when done.
