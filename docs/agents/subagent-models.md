# Subagent models

Set the model of each subagent from the hardest consequential part of its task, not from the size of the prompt:

| Model | Task |
| --- | --- |
| Claude Opus 5.5 | Analysis, code review, planning, and complex development: architecture, cross-cutting or multi-file changes, difficult debugging, high ambiguity or risk. |
| Claude Sonnet 5.5 | Regular development with clear requirements: focused features, routine bug fixes, tests, straightforward refactoring. |
| Any capable model | Simple, low-risk tasks: lookups, small edits, formatting, running commands. |

If the model is not available, use the closest capable available model.
