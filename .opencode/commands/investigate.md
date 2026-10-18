---
description: Incident investigation flow — Jira ticket + similar issues + AgentMemory + Grafana/Loki correlation in the target environment
agent: jira-investigation-coordinator
---
Investigate Jira issue $ARGUMENTS

Argument format: `<JIRA-TICKET> [ENV]`

- ENV is one of: `int` (aliases: `int-adaptive`, `adaptive`), `preprod`, `prod`.
- If ENV is missing: ask the user which environment to investigate and WAIT.
  Never guess the environment.
- If the argument is not a Jira issue key, ask the user for it and stop.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.

## Investigate

You ARE the `jira-investigation-coordinator`. Run your workflow: fetch the
ticket, run the fast-path known-error check, fan out the parallel subagents
(similar Jira issues, AgentMemory, Grafana/Loki logs), and — when the logs point
to a microservice other than this repository — trace the code via
`code-investigator` (using `.opencode/repositories.yml`). Then synthesize the
12-section report. If the parallel path is unusable, fall back to the sequential
`jira-grafana-investigator` monolith.

If the investigation reports "Log access blocked":

- Genuine API failure (401/403, network, datasource error): present the LogQL
  queries + time window, ask the user to run them in Grafana Explore and paste
  the results, then re-run the log investigation with the pasted data (max 2
  rounds).
- If the user disputes the claim (they can see the services in Grafana Explore):
  the query most likely used a wrong label selector. Re-run (max 2 rounds) with
  the correction — the logs ARE in that datasource; discover the label names
  first; zero hits is never "blocked" access.

## Present the report

Present the investigation report to the user as-is.

Rules: read-only — do not modify any files. This flow ends at the root-cause
hypothesis + recommended next action. If a fix is wanted, use `/bugfix`.
