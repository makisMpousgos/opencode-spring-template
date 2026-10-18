---
description: Check whether a problem has been seen before — search Jira and AgentMemory for similar issues
agent: build
---
Check for similar known issues for: $ARGUMENTS

$ARGUMENTS can be a Jira issue key, an error message, an exception name, or a
free-text description of the problem. If the argument is empty, ask the user
what to check and stop.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.

## Phases

1. **Search AgentMemory** — use the AgentMemory tools (smart search + recall)
   with the strongest terms: issue key, exception name, error-message fragments,
   component names.
2. **Search Jira** — use the Jira MCP search (JQL) with the strongest terms.
   Include resolved/closed issues (past incidents) as well as open ones. ORDER BY
   updated DESC, limit ~10.
3. **Report**:
   - **Jira matches** — key, summary, status, updated, one-line relevance (or
     "none")
   - **Memory matches** — what was learned previously, when (or "none")
   - **Verdict** — "Known problem — see <refs>" or "No match found"
   - **If a match exists** — summary of the previous root cause / resolution

Rules: read-only — do not modify files, do not store anything.
