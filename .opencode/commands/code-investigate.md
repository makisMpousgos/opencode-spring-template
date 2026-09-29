---
description: Cross-repository code investigation — trace behaviour across the repositories registered in .opencode/repositories.yml. Read-only
agent: build
---
Investigate this code question across repositories: $ARGUMENTS

$ARGUMENTS is a free-text code question, optionally followed by one or more
repository aliases from `.opencode/repositories.yml`. Examples:

- `how is RepresentationCreatedEvent consumed designs shared`
- `what validates the representation count in the alteration flow designs`
- `trace the business-rules policy call made by the examination service`

If the argument is empty, ask the user what to investigate and stop.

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

Then check `.opencode/repositories.yml`:

- If it is missing or has no entries: tell the user that no other
  repositories are registered, and stop. Offer to register some if they
  provide the paths.
- If it exists with entries: continue.

## Phase 1 — Scope (main session)

Read `.opencode/repositories.yml`. It maps repository aliases to absolute
paths and is the source of truth for where other repositories live.

- If the user named specific repository aliases: verify each exists in the
  file. If an alias is not registered, report the available aliases and
  WAIT for the user to correct the request.
- If the user did not name repositories: identify which registered
  repositories are likely relevant from the question (service names,
  component names, class/event names). If it is ambiguous, present the
  registered repositories (alias + description) and WAIT for the user to
  pick.

## Phase 2 — Trace (code-investigator subagent)

Invoke the `code-investigator` subagent (Task tool) with:

- The question (verbatim).
- The selected repository alias(es).
- Any identifiers (class names, endpoints, events, Kafka topics, tables).
- Expected vs observed behaviour, if known.

Keep the investigation inside the subagent — do not re-read the traced
files in the main session (context isolation).

If the subagent reports that the answer spans a repository you did not
select, re-dispatch it (at most once) with that repository added.

## Phase 3 — Present the report

Present the code-investigator's report to the user as-is (question,
repositories inspected, code flow, cross-repository relationships,
evidence, findings, relevant files, recommended next investigation). If the
user asks for a deeper dive on a specific step, invoke `code-investigator`
again scoped to that step.

Rules:

- Read-only flow: do not modify any files or git state.
- Only investigate repositories registered in `.opencode/repositories.yml`.
- The current repository is investigated with `/explain` or the local
  agents, not with this flow.
