---
Status: accepted
---

# An orphaned tab finds out by a check while it waits, and reopens by a link

VS Code can restart its extension host without reloading the window, for example when an extension installs or updates. The restart stops the host and every [[engine]] it started, but VS Code keeps each Captain Grid tab on screen with its last rows. Such an [[orphaned tab]] looks alive, and a request from it waits forever: a user pressed Apply and waited 24 minutes. **Now a tab that waits on something asks the host "are you there?" every 2 s, and after 3 s with no reply it says that it no longer answers and offers Reopen. Reopen is a `vscode://` link through the link handler (ADR-0046), and the link carries the whole [[comparison profile]], so what the user staged is not lost. The new host closes the orphaned tab and puts the new one in its place.** The comparison and the [[viewer]] do the same, drawn by one shared function.

**Why a link and not a message.** An orphaned tab has nobody to post a message to: the host that owned it is gone, and the new host does not own it and gets no message from it. A link that the tab opens goes to VS Code, and VS Code gives it to the host that runs now.

**Why check only while waiting.** A tab that waits on nothing loses nothing, and a check while idle costs a message every few seconds in every open tab for the whole session.

**Considered options:**

- *A goodbye from `deactivate`.* The host posts a "stopping" message to each tab while it terminates. In a test, `deactivate` ran and posted, but the message did not settle before the host stopped, and the tab got nothing. Rejected, also as a fast path next to the check.
- *Let VS Code revive the tab through the serializer.* In a test, VS Code did not revive an orphaned tab within 55 s of the restart, also when the tab was hidden and shown again, and the tab gave no sign that anything was wrong. Rejected as the fix; if VS Code revives the tab later, the revived tab is a normal tab.
- *A time limit on each request.* A real recomputation of a large pair can take minutes (ADR-0010), so no limit fits all of them. Rejected.

**Consequences:**

- The link format grows a profile parameter. A link from outside the window can now set column roles, rules and the [[source]] of each side. These are the choices a person makes in the tab, so the handler checks them as the engine checks a profile, and refuses a link it cannot read. A rule that Captain Grid does not have is refused by name; the names are the ones that the settings turn on or off.
- The log says that a tab was orphaned only when Reopen replaces it. The check runs in the tab, and no running host hears it, so a tab that is closed or left open without Reopen writes no line.
- What the user staged survives a restart only through Reopen. A tab that is closed without Reopen loses it, as it does today.
- Reopen is a link in the page, drawn as a button, and not a button that a script follows. VS Code opens a link from a webview only on a click that the user made (a mouse press or Enter), and it asks "Allow 'Captain Grid' extension to open this URI?" as for a link from outside the window. The user can tick "Do not ask me again".
- The new host finds the orphaned tab as the tab in front when the link comes, a Captain Grid tab that it does not hold, and closes it once a tab of the same name opens. So a second orphaned tab, or a live tab of the same pair, stays. The link does not name the tab to close, because VS Code gives a webview tab no identity that the page can know. If the user brings another tab to the front before the link comes, nothing is closed.
- A pair with a side at a git version reopens on the same version: its link names each side's file and the ref of the side at a version, as `captain-grid changes` does (ADR-0066). Such a pair still does not come back after a window reload (ADR-0063).
- A [[snapshot]]'s tab has no Reopen, only the notice: the session that its copy came from has ended. A pair that a link cannot name (a deleted file against nothing, or a version whose ref git could misread) has none either.
