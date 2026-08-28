---
description: Bug fix flow — reproduce, root cause, fix, regression tests, review with fix loop
agent: build
---
Execute the BUG FIX flow for this issue:

$ARGUMENTS

If the issue description above is empty, ask the user for it and stop.

## Phase 0 — Precondition check

Check whether `AGENTS.md` exists at the repository root.

- If it exists: continue.
- If it is missing: do NOT run the flow yet — AGENTS.md is the keystone
  every agent reads first. Instead:
  1. Tell the user that AGENTS.md is missing.
  2. Bootstrap it:
     - If `AGENTS.md.template` exists in the repo: copy it to `AGENTS.md`
       and fill in what you can from codebase analysis (build files,
       module structure, build/test commands). Leave the rest as explicit
       TODOs.
     - If no template exists: generate a basic AGENTS.md the same way the
       built-in `/init` command does (scan the codebase: overview,
       structure, build commands), then add the session-start workflow —
       Step 1 (load AGENTS.md), Step 2 (load guidelines by task type from
       `.opencode/guidelines/`), Step 3 (discover and apply skills from
       `.opencode/skills/`) — plus the "Plan Before Acting" section.
  3. Present the generated file to the user and WAIT for them to review /
     fill in the TODOs and confirm before continuing.

## Phase 1 — Root cause analysis

Invoke the `debugger` subagent with the issue description.
Present the root cause analysis to the user and WAIT for explicit approval
before fixing. Never fix a bug you have not root-caused.

## Phase 2 — Fix

Invoke the `developer` subagent with the root cause analysis + suggested fix
direction. The fix must be minimal and target the root cause, not the
symptom.

## Phase 3 — Regression tests

Invoke the `tester` subagent: add a regression test that fails without the
fix, then run the module test suite (`mvn test -pl <module>`).
If tests fail: `developer` → `tester` (max 3 loops).

## Phase 4 — Review with fix loop

Identify changed files with `git status` / `git diff`.
Invoke the `code-reviewer` subagent on the changed files.
CRITICAL/MAJOR findings → `developer` → re-review (max 3 loops).

## Phase 5 — Final report

Report to the user:

- Root cause (file:line)
- Fix summary (files changed)
- Regression test results
- Review verdict + open items

Rules: do not commit or push. Do not skip the Phase 1 approval gate.
