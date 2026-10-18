---
description: Bug fix flow — reproduce, root cause, fix, regression tests, review with fix loop
agent: build
---
Execute the BUG FIX flow for this issue:

$ARGUMENTS

If the issue description above is empty, ask the user for it and stop.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.
- Load only the guidelines and skills relevant to this task.

## Phases

1. **Root cause** — invoke `debugger` with the issue description. Present the
   root-cause analysis and WAIT for explicit approval before fixing. Never fix a
   bug you have not root-caused.
2. **Fix** — invoke `developer` with the root cause + suggested fix direction.
   The fix must be minimal and target the root cause, not the symptom.
3. **Regression tests** — invoke `tester`: add a regression test that fails
   without the fix, then run `mvn test -pl <module>`. On failure: `developer` →
   `tester` (max 3 loops).
4. **Review** — identify changed files, invoke `code-reviewer`. CRITICAL/MAJOR
   findings: `developer` → re-review (max 3 loops).
5. **Report** — root cause (file:line), fix summary (files changed), regression
   test results, review verdict + open items.

Rules: do not commit or push. Do not skip the Phase 1 approval gate.
