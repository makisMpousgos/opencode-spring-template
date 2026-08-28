---
description: Feature development flow — plan, architecture, implement, test, review with fix loop
agent: build
---
Execute the FEATURE DEVELOPMENT flow for this requirement:

$ARGUMENTS

If the requirement above is empty, ask the user for it and stop.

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

## Phase 1 — Planning

Invoke the `planner` subagent (Task tool) with the full requirement text.
Present its plan to the user and WAIT for explicit approval.

- If the user requests changes: re-invoke `planner` with the plan + feedback.
- If the plan has open questions: ask the user before proceeding.

## Phase 2 — Architecture

Invoke the `architect` subagent with the approved plan.
Summarize the architecture to the user in a few lines.

## Phase 3 — Implementation

Invoke the `developer` subagent with the approved plan + architecture.
If it reports incomplete work, send it back with the gaps (max 2 retries).

## Phase 4 — Testing

Invoke the `tester` subagent to add/extend tests and run the module test
suite (`mvn test -pl <module>`). If tests fail, send the failures to
`developer`, then re-run `tester` (max 3 loops).

## Phase 5 — Review with fix loop

Identify changed files with `git status` / `git diff`.
Invoke the `code-reviewer` subagent on the changed files.

- VERDICT REQUEST CHANGES with CRITICAL or MAJOR findings: invoke
  `developer` with the findings, then re-invoke `code-reviewer`.
  Max 3 loops. If still failing after 3, stop and report.
- VERDICT APPROVE or only MINOR/NIT findings: proceed.

## Phase 6 — Final report

Report to the user:

- Files changed (with one-line purpose each)
- Test results
- Review verdict + open items
- Suggested next steps (commit, deploy)

Rules: do not commit or push. Do not skip the Phase 1 approval gate.
