---
description: Incident investigation flow — Jira ticket + similar issues + AgentMemory + Grafana/Loki correlation in the target environment
agent: jira-investigation-coordinator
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

You ARE the `jira-investigation-coordinator`. Run your investigation
workflow: fetch the ticket, run the fast-path known-error check, then
fan out the parallel subagents (similar Jira issues, AgentMemory,
Grafana/Loki logs), and — when the logs point to a microservice other
than this repository — trace the code in the registered repository via
`code-investigator` (using `.opencode/repositories.yml`). Then
synthesize the report. If the parallel path is unusable, fall back to
the sequential `jira-grafana-investigator` monolith.

If the investigation reports "Log access blocked":

- Genuine API failure (401/403, network, datasource error): present the
  LogQL queries + time window to the user, ask them to run them in
  Grafana Explore and paste the results, then re-run the log
  investigation with the pasted log data (max 2 rounds).
- If the user disputes the claim (e.g. they can see the services in
  Grafana Explore): the log query most likely used a wrong label
  selector. Re-run it in the same session (max 2 rounds) with the
  correction: the logs ARE in that Loki datasource; discover the label
  names first; zero hits is never "blocked" access.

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
