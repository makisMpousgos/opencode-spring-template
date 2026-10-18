---
description: Code review flow — parallel architecture, security, and test review of a diff with consolidated report
agent: build
---
Execute the CODE REVIEW flow.

Review scope: $ARGUMENTS

- If empty: review the working tree (staged + unstaged changes vs HEAD).
- If a ref/range is given (e.g. `origin/main...HEAD`, a commit SHA, or a file
  path): review `git diff <scope>` accordingly.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.
- Load only the guidelines and skills relevant to this task.

## Phases

1. **Collect the diff** — run `git diff` (or the scoped diff) and list the
   changed files. If there is nothing to review, say so and stop.
2. **Parallel reviews** — invoke IN PARALLEL (one message, multiple Task calls):
   - `code-reviewer` — architecture + project guidelines compliance
   - `security-reviewer` — security-focused review
   - `tester` in **verification mode** — verify existing tests cover the changed
     behavior and run `mvn test -pl <module>`; do NOT write new tests in this
     flow
3. **Consolidated report**:
   - **Summary** — files changed, modules affected
   - **Findings** — grouped by severity (CRITICAL / MAJOR / MINOR / NIT), each
     with file:line, issue, suggested fix — merged from code-reviewer and
     security-reviewer, deduplicated
   - **Test results** — module, passed/failed counts
   - **Verdict** — APPROVE / APPROVE WITH COMMENTS / REQUEST CHANGES, with counts

Rules: read-only flow — do not modify any files, do not commit or push.
