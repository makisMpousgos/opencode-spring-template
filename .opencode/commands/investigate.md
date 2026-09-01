---
description: Incident investigation flow — Jira ticket + similar issues + AgentMemory + Grafana/Loki correlation in the target environment
agent: build
---
Investigate Jira issue $ARGUMENTS

Argument format: `<JIRA-TICKET> [ENV]`

- ENV is one of: `int` (aliases: `int-adaptive`, `adaptive`), `preprod`,
  `prod`.
- If ENV is missing: ask the user which environment to investigate and
  WAIT for the answer. Never guess the environment.
- If the argument is not a Jira issue key, ask the user for it and stop.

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

## Phase 1 — Investigate

Invoke the `jira-grafana-investigator` subagent (Task tool) with the
Jira issue key and the confirmed environment.

If the subagent reports "Log access blocked" (Grafana authentication
failed):

1. Present its LogQL queries + time window to the user and ask them to
   run them in Grafana Explore and paste the results.
2. Re-invoke the subagent with the pasted log data (max 2 rounds).

## Phase 2 — Present the report

Present the investigation report to the user as-is.

Rules:

- Read-only: do not modify any files.
- This flow ends at the root-cause hypothesis + recommended next
  action. If a fix is wanted, use `/bugfix`.
- AgentMemory is used only when available (local runs): previous
  investigations are checked first, and new findings are stored only
  when no equivalent reference exists. If AgentMemory is unavailable,
  the flow continues without it.
