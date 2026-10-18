---
description: Cross-repository code investigation — trace behaviour across the repositories registered in .opencode/repositories.yml. Read-only
agent: build
---
Investigate this code question across repositories: $ARGUMENTS

$ARGUMENTS is a free-text code question, optionally followed by one or more
repository aliases from `.opencode/repositories.yml`. Examples:

- `how is RepresentationCreatedEvent consumed designs shared`
- `what validates the representation count in the alteration flow designs`

If the argument is empty, ask the user what to investigate and stop.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.
- Check `.opencode/repositories.yml`: if it is missing or has no entries, tell
  the user that no other repositories are registered and stop (offer to register
  some if they provide the paths).

## Phases

1. **Scope** — read `.opencode/repositories.yml` (alias → absolute path, the
   source of truth). If the user named aliases: verify each exists; if one is
   missing, report the available aliases and WAIT for a corrected request. If
   the user did not name repos: identify the likely-relevant registered repos
   from the question; if ambiguous, present them (alias + description) and WAIT
   for the user to pick.
2. **Trace** — invoke the `code-investigator` subagent (Task tool) with the
   question (verbatim), the selected alias(es), any identifiers (classes,
   endpoints, events, topics, tables), and expected vs observed behaviour. Keep
   the investigation inside the subagent (context isolation). If it reports the
   answer spans a repo you did not select, re-dispatch (at most once) with that
   repo added.
3. **Present the report** — present the code-investigator's report as-is. If the
   user wants a deeper dive on a step, invoke `code-investigator` again scoped to
   that step.

Rules: read-only — do not modify files or git state. Only investigate repos
registered in `.opencode/repositories.yml`. The current repository is
investigated with `/explain` or the local agents, not this flow.
