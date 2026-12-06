# Feature runs

Terms for building many features in sequence, without a person at the keyboard.

## Terms

**Feature**:
One folder `.scratch/<slug>/` with a spec and its tickets, ready for `/implement-spec`.
_Avoid_: spec (the spec is one file in the feature), task

**Run**:
One build of a list of features, in the order given, one feature at a time. A run can stop and continue later.
_Avoid_: loop, batch, queue

**Run branch**:
The branch that a run creates from main. Each feature of the run merges into it. You test the run branch when the run is done.
_Avoid_: integration branch (`implement-spec` uses that term for its own branch for one feature)

**Run worktree**:
The git worktree where a run works, on its run branch. Two runs can go at the same time, and your own checkout stays free.
_Avoid_: implementer worktree (`implement-spec` makes one for each ticket, inside the run worktree)

**Run record**:
The file that tells which features of a run are done, which feature is in progress, and why the run stopped last.
_Avoid_: log, state

**Supervisor**:
The script that starts the session for each feature, checks it every 5 minutes, and merges each finished feature into the run branch. It uses no tokens. Claude Code itself continues a session after a usage limit.
_Avoid_: orchestrator (`implement-spec` has its own orchestrator)
