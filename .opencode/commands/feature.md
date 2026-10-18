---
description: Feature development flow — plan, architecture, implement, test, review with fix loop
agent: build
---
Execute the FEATURE DEVELOPMENT flow for this requirement:

$ARGUMENTS

If the requirement above is empty, ask the user for it and stop.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.
- Load only the guidelines and skills relevant to this task.

## Phases

1. **Plan** — invoke `planner` with the full requirement. Present the plan and
   WAIT for explicit approval. On requested changes: re-invoke `planner` with the
   plan + feedback. On open questions: ask the user first.
2. **Architecture** — invoke `architect` with the approved plan. Summarize it in
   a few lines.
3. **Implement** — invoke `developer` with the approved plan + architecture. If
   it reports incomplete work, send it back with the gaps (max 2 retries).
4. **Test** — invoke `tester` to add/extend tests and run `mvn test -pl
   <module>`. On failure: `developer` → `tester` (max 3 loops).
5. **Review** — identify changed files (`git status` / `git diff`), invoke
   `code-reviewer`. VERDICT REQUEST CHANGES with CRITICAL/MAJOR: `developer` →
   re-review (max 3 loops; if still failing, stop and report). APPROVE or only
   MINOR/NIT: proceed.
6. **Report** — files changed (one-line purpose each), test results, review
   verdict + open items, suggested next steps (commit, deploy).

Rules: do not commit or push. Do not skip the Phase 1 approval gate.
