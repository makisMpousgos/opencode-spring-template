---
description: Explain how a feature works end-to-end — trace the code path from entry point to persistence. Read-only
agent: build
---
Execute the EXPLAIN flow for this topic:

$ARGUMENTS

If the topic above is empty, ask the user what to explain and stop.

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

## Phase 1 — Identify the entry point (main session)

Do a quick search (glob/grep) for candidate entry points: REST endpoints
(controllers), scheduled jobs, message listeners, or UI actions.

- If exactly one plausible entry point: state it and continue.
- If there are multiple candidates or none: present them to the user and
  WAIT for them to pick before continuing.

## Phase 2 — Trace (explainer subagent)

Invoke the `explainer` subagent (Task tool) with the topic and the
confirmed entry point. It traces the full call chain to the final data
destination and returns a structured report.

If the report indicates the entry point was wrong (the feature lives
elsewhere), go back to Phase 1 with the corrected candidate.

## Phase 3 — Present the report

Present the explainer's report to the user as-is (overview, entry point,
call chain, data flow, key branches, sequence diagram). If the user asks
for a deeper dive on a specific step, invoke `explainer` again scoped to
that step.

Rules:

- Read-only flow: do not modify any files.
- Keep the tracing inside the subagent — do not re-read the traced files
  in the main session (context isolation).
