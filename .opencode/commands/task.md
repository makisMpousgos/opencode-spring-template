---
description: Lightweight task flow — implement a small, well-scoped change with verification and a single review pass
agent: build
---
Execute the TASK flow for this small change:

$ARGUMENTS

If the description above is empty, ask the user for it and stop.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.
- Load only the guidelines and skills relevant to this task.

## Scope guard (run first)

For small, well-scoped changes: config files, yml/properties, docs,
OpenAPI/endpoint metadata, single-class tweaks. If the change likely touches
more than 3 files, spans multiple modules, changes a public API schema, or
requires new business logic: STOP and tell the user to use `/feature`. Do not
proceed.

## Phases

1. **Implement** — invoke `developer` with the task description. It must read
   the files it touches and match their existing style.
2. **Verify** — Java: `mvn compile -pl <module>` (or `test-compile`); yml/xml/
   json: re-read and check syntax/indentation. On failure: send the error back
   to `developer` (max 2 retries).
3. **Review** — invoke `code-reviewer` on the changed files. CRITICAL/MAJOR
   findings: `developer` → re-review (max 2 loops). VERDICT APPROVE or only
   MINOR/NIT: proceed.
4. **Report** — files changed, verification result, review verdict.

Rules: do not commit or push. If the task grows beyond the scope guard, stop and
recommend `/feature`.
