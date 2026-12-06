---
Status: accepted
---

# Development moves to the public repo without its history

Captain Grid was developed in a private repo, and only the releases went to the public `gregkral/captain-grid`. We make the code public and publish it on the VS Code Marketplace. The code of the private HEAD (v0.1.63) goes to the public repo as one commit on top of its `main`, and all work after that happens in the public repo only. The private repo is archived. It stays private and read-only, and it keeps the history before v0.1.63.

**Considered options:**

- Push the full private history. The history has work-in-progress commits, branch merges and messages that were not written for outside readers. To check every commit for content that must not be public costs more than the history gives to a public reader.
- Rewrite the history (for example with `git filter-repo`) before the push. This costs the same review, and the rewritten commits no longer agree with the archived repo.

**Consequences:**

- `git log` and `git blame` in the public repo stop at the export commit. To find why a line older than v0.1.63 is as it is, read its ADR, or look in the archived private repo.
- The tags v0.1.59 to v0.1.63 in the public repo point to commits that have only the README, not to the code of that version.
