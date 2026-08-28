---
description: Code review flow — parallel architecture, security, and test review of a diff with consolidated report
agent: build
---
Execute the CODE REVIEW flow.

Review scope: $ARGUMENTS

- If empty: review the working tree (staged + unstaged changes vs HEAD).
- If a ref or range is given (e.g. `origin/main...HEAD`, a commit SHA,
  or a file path): review `git diff <scope>` accordingly.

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

## Phase 1 — Collect the diff

Run `git diff` (or the scoped diff) and list the changed files.
If there is nothing to review, say so and stop.

## Phase 2 — Parallel reviews

Invoke these subagents IN PARALLEL (single message, multiple Task calls):

1. `code-reviewer` — architecture + project guidelines compliance
2. `security-reviewer` — security-focused review
3. `tester` — verify existing tests cover the changed behavior and run the
   module test suite (`mvn test -pl <module>`); do NOT write new tests in
   this flow

## Phase 3 — Consolidated report

Produce a single report:

### 1. Summary
<files changed, modules affected>

### 2. Findings
<grouped by severity: CRITICAL / MAJOR / MINOR / NIT, each with
file:line, issue, suggested fix — merged from code-reviewer and
security-reviewer, deduplicated>

### 3. Test results
<module, passed/failed counts>

### 4. Verdict
<APPROVE / APPROVE WITH COMMENTS / REQUEST CHANGES, with counts>

This is a read-only flow: do not modify any files, do not commit or push.
