---
description: Lightweight task flow — implement a small, well-scoped change with verification and a single review pass
agent: build
---
Execute the TASK flow for this small change:

$ARGUMENTS

If the description above is empty, ask the user for it and stop.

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

## Scope guard (run first)

This flow is for small, well-scoped changes: config files, yml/properties,
docs, OpenAPI/endpoint metadata, single-class tweaks.

Before starting, estimate the size. If the change likely touches more than
3 files, spans multiple modules, changes a public API schema, or requires
new business logic: STOP and tell the user to use `/feature` instead. Do
not proceed.

## Phase 1 — Implement

Invoke the `developer` subagent with the task description.
It must read the file(s) it touches and match their existing style.

## Phase 2 — Verify

Verify the result is valid:

- Java: `mvn compile -pl <module>` (or `mvn test-compile -pl <module>`)
- yml/xml/json: structural check — re-read the file and verify syntax,
  indentation, and that the change is where it should be
- Other: the project's equivalent check

If verification fails: send the error back to `developer` (max 2 retries).

## Phase 3 — Review (single pass)

Invoke the `code-reviewer` subagent on the changed files.

- CRITICAL/MAJOR findings: `developer` → re-review (max 2 loops).
- VERDICT APPROVE or only MINOR/NIT findings: proceed.

## Phase 4 — Report

Report: files changed, verification result, review verdict.

Rules: do not commit or push. If at any point the task grows beyond the
scope guard, stop and recommend `/feature`.
