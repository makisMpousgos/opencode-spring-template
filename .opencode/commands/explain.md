---
description: Explain how a feature works end-to-end — trace the code path from entry point to persistence. Read-only
agent: build
---
Execute the EXPLAIN flow for this topic:

$ARGUMENTS

If the topic above is empty, ask the user what to explain and stop.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.

## Phases

1. **Identify the entry point** — do a quick search (glob/grep) for candidate
   entry points: REST endpoints (controllers), scheduled jobs, message listeners,
   or UI actions. If exactly one plausible entry point: state it and continue. If
   multiple candidates or none: present them and WAIT for the user to pick.
2. **Trace** — invoke the `explainer` subagent (Task tool) with the topic and the
   confirmed entry point. It traces the full call chain to the final data
   destination and returns a structured report. If the report indicates the entry
   point was wrong, go back to Phase 1 with the corrected candidate.
3. **Present the report** — present the explainer's report as-is (overview,
   entry point, call chain, data flow, key branches, sequence diagram). If the
   user wants a deeper dive on a step, invoke `explainer` again scoped to that
   step.

Rules: read-only — do not modify any files. Keep the tracing inside the subagent
(do not re-read the traced files in the main session — context isolation).
