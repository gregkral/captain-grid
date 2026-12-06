---
Status: accepted
---

# The grid asks the engine through one typed interface per kind of tab

**Each kind of tab answers its [[grid question]]s through one typed interface (`src/engine/questions.ts`). Both kinds answer the core, `GridQuestions`: window, locate, filter, copy and cancel. A comparison adds `ComparisonQuestions`: the map, seek and tally. A viewer adds `ViewerQuestions`: the stats and Copy as Python. The engine handles implement these interfaces directly, and no engine method name is a string outside them. One host router (`src/view/router.ts`) answers the questions for the comparison tab, the viewer tab and an output viewer.**

**Why.** Before this, three hand-written routers answered the same questions: the webview's id table, the comparison tab's message method, and the viewer relay. The comparison tab called the engine with method names as strings. A change to one question had to be made in three places, and parity between the viewer and the comparison was kept by hand. A question that one kind of tab cannot answer was asked and then dropped, and the compiler did not refuse it.

**The router.** It answers only the messages that carry an id, and the two cancels. Lifecycle messages (ready, a read, a path, an apply, the divider) stay with the tabs, so the order of the open, apply and replay steps does not change. It does these things in one place:

- It replies under the question's id, with the reply type the grid knows today.
- It writes the host's clipboard for a copy and for Copy as Python, then replies `copied`.
- It drops a run that failed with the cancelled engine error, and says nothing (ADR-0018).
- It replies `failed` with the id and the failure as a sentence for each other failure.

The router does not import `vscode`, so a unit test drives it with fakes. Each tab gives it `tell`, the clipboard, `current()` and `running()`. `current()` gives the handle for a question, or throws with the tab's refusal words. `running()` gives the handle that is open now, for a cancel, so that a cancel does not bring back a closed engine. A comparison that has not opened refuses with "Nothing is open yet." A viewer with no handle refuses with its last failure, or with "Nothing is open yet." when it has none. An output viewer's `current()` first brings back a closed engine (ADR-0052), and the router holds the revival lease until the answer is told or has failed.

**The webview side.** `main.ts` asks through one `questions` object (`src/view/questions.ts`). The object owns the id counter and the questions that wait on an answer. It settles each answer by its id. It drops an answer whose id it does not know, for example an answer that arrives after a reload. A `failed` with an id rejects its question, and the banner also shows it. A tab asks the questions of one kind, decided once from its grid: `ComparisonAsks` or `ViewerAsks`. These are the host's interfaces with one difference: a copy and Copy as Python settle with no value, because the host writes the clipboard. One `main.ts` serves both kinds of tab, so the webview checks the kind at run time before it asks a question of one kind only. The object does not touch the DOM, so a later test can drive the navigation code with it.

**What does not change.** A window stays the engine's JSON text up to the webview's window cache (ADR-0011). A comparison's filter answer has no row count, and has the rows left out and holding; a viewer's has a row count (ADR-0062). A comparison has no Copy as Python (ADR-0062): its interface has no `polars`, so on the host the compiler refuses one. The wire to the webview and the JSON-RPC methods to the engine stay the same.

**Considered Options**: *one adapter class per tab between the handles and the router* (rejected: the handles already hold the typed methods, and an adapter is one more place to keep in step); *the router also takes the lifecycle messages* (rejected: those set the order of the open, apply and replay steps, which this change must not touch); *a comparison handle that keeps `request` and `relay` public* (rejected: new code could go around the typed methods).
