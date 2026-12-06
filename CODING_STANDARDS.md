# Coding standards

The Standards review (`/code-review`) reads this file. Each rule is a
judgement call. A rule that a check can enforce goes into `make check`.

## Reuse first

For each new piece of code, use the first option that fully works:

1. The task needs it. A feature, option or setting that nobody asked for
   stays out, and the reply names it in one line.
2. This codebase already has it (a helper, a component, a pattern). Use it
   as the code around it does.
3. The standard library, polars or VS Code already does it.
4. An installed dependency does it. A new dependency must do more than a
   few lines can.
5. One line that a reader understands at a glance does it.
6. Only then: the minimum new code that works.

## Complete change

- The change reaches every caller, test and fixture that it breaks.
- A bug fix goes into the shared code, once. Before the edit, find every
  caller of the function.
- Code that you move or merge keeps its validation and error handling.
- Between two options of the same size, use the one that is correct on edge
  cases.
- A shortcut with a known limit gets a comment in this form:
  `shortcut: <the limit>, <when to upgrade>`.

## Row order

- Each polars `join` and `group_by` states `maintain_order=`. A call that
  does not need order says `"none"` or `False`, so a reader knows it was checked.

## Always keep

Validation of input from outside the app, error handling that prevents data
loss, security, and accessibility.
