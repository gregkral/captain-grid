# The corpus is fixtures whose answers are recorded from the engine

The corpus is the set of alignment cases that holds the comparison to its answers. It lives in `engine/tests/corpus/`:

- `fixtures.mjs` defines each fixture as a base table and the edits that make the right-hand file. Each fixture names the question it exists to answer, and a `note` says why the answer is right where the question does not.
- `tables/` holds each fixture's two tables as JSON, with its title, question and format, written by `npm run corpus:export`.
- `snapshots/` holds one snapshot for each fixture and session: the fixture, its title and question, its format, the session (`defaults`, `key=order_id`, `lenient` and so on), the session's key columns and unimportant columns, and the `rows` of the answer. Each row has its status, its changed columns, and the cells of each side, or null for a side with no row.

**The engine records the answers, and a person reviews them.** `make corpus-record` exports the tables and writes every snapshot again from the engine's comparison of the fixture's tables under the snapshot's session. Every rule is off and the tolerance is zero, so a snapshot records the engine comparing literally; a session's unimportant columns take the `ignored` role (ADR-0004). A fixture with no snapshot gets a `defaults` one. The diff in git is the review: a recorded answer is accepted only when a person has read it against the fixture's question.

**Every snapshot means "the engine gives exactly this".** `engine/tests/test_keyed_alignment.py` and `engine/tests/test_unkeyed_alignment.py` compare the engine with the `rows` of every snapshot, and there is no list of exceptions. A snapshot that stops matching is a change in behaviour. If the change is right, record the corpus again and review the diff; if it is not, fix the engine. `engine/tests/test_corpus.py` requires a snapshot for every fixture and tables for every snapshot, and does not pin a count, because adding a fixture is a supported thing to do.

**The decisions are in their own ADRs, not in the corpus.** The rules that the answers follow are written down where they are decided: row alignment in ADR-0001, row order in ADR-0007, value comparison in ADR-0006, unimportant columns in ADR-0004, the reader in ADR-0014, and column pairing in ADR-0030 and ADR-0031. A fixture is the evidence that the engine follows a rule. It is not the reason for the rule.

**Considered Options**: hand-written expected rows for each fixture (rejected — writing them by hand is slow for a contributor and easy to get wrong, and a recorded answer that a person reviews gives the same check with less work); a corpus with a list of known exceptions (rejected — an exception list lets a wrong answer stay in the suite, and a test with exceptions does not say what the engine must give).

**Consequences**: the corpus is a regression suite. It finds a change in behaviour, but it does not prove that an answer is right; the person who reviews a recorded diff does that. A change to a fixture's data changes its tables and its snapshots, so the fixture, its tables and its snapshots are committed together. `engine/tests/corpus/tables.test.mjs` fails if the tables drift from the fixtures.
