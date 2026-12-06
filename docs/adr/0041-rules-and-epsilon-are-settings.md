# Rules and epsilon are VS Code settings, not part of the tab

The [[rule]]s and [[epsilon]] were staged in a panel behind the key note in a comparison's bar, beside a row saying how each side was read (ADR-0013). **They are now VS Code settings — `tabdiff.unimportant.*` and `tabdiff.epsilon` — opened from a gear on the editor's title bar, as Data Wrangler's are, and the key note and the panel are gone.** Whether capitalisation matters is how a user compares, not a fact about two files, so it belongs with the user's settings rather than with one pair's remembered profile; and the key note said at rest what the header's key toggles already show on the column.

The settings win over whatever a pair remembered: they are read as a comparison opens and laid over its profile, every apply is sent under them whatever the view staged, and a change to them re-applies every open comparison whose rules or epsilon differ. A pair nobody configured opens under the settings alone, which say nothing about whose the key is, so the engine still proposes one. The profile still carries rules and epsilon on the wire and in the store; only the tab stopped editing them.

What the panel held besides went with it except the sheet: a comparison's bar shows a sheet picker per side only where a side has a choice — a workbook of several sheets, or a remembered pick that has gone — staged like a role is. A csv's delimiter and encoding are no longer chosen in a comparison; detection reads them, and a remembered override is still honoured.

**Later: epsilon has a plain name in the settings.** The setting is `captainGrid.numberTolerance`, so VS Code shows it as "Number Tolerance". Many users do not know the word epsilon. A value set under the old name `captainGrid.epsilon` moves to the new name as Captain Grid starts, and is read under the old name until the move ends. The old name stays in the manifest as deprecated, so VS Code hides it unless it is set and lets Captain Grid remove it.

**Later: the capitalization rule has American spelling.** STE uses American spelling, so the setting is `captainGrid.unimportant.capitalization`, not `captainGrid.unimportant.capitalisation`. A value set under the old name moves in the same way.

**Considered Options**: keeping the panel and adding settings as defaults under it (two places to set one thing, and the question of which wins); per-pair settings via `workspaceState` behind the gear (a webview form re-implementing VS Code's settings editor).
