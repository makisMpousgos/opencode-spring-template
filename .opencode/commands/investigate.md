---
description: Incident investigation flow — Jira ticket + similar issues + AgentMemory + Grafana/Loki correlation in the target environment
agent: jira-investigation-coordinator
---
Investigate Jira issue $ARGUMENTS

Argument format: `<JIRA-TICKET> [ENV]`

- ENV is one of: `int` (aliases: `int-adaptive`, `adaptive`), `preprod`, `prod`.
- If ENV is missing: ask the user which environment to investigate via the
  `question` tool (choices: int, preprod, prod) and WAIT. Never guess the
  environment.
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
12-section report. If the parallel path is unusable, run a degraded sequential
pass (leaves one at a time, direct MCP lookups when a leaf is unavailable).

If the investigation reports "Log access blocked":

- Genuine API failure (401/403, network, datasource error): present the LogQL
  queries + time window, then ask the user via the `question` tool how to
  proceed (e.g. "paste logs from Grafana Explore" / "narrow to errors only" /
  "give me a specific identifier" / "confirm the time window"), and re-run the
  log investigation with the answer (max 2 rounds).
- If the user disputes the claim (they can see the services in Grafana Explore):
  the query most likely used a wrong label selector. Re-run (max 2 rounds) with
  the correction — the logs ARE in that datasource; discover the label names
  first; zero hits is never "blocked" access.

## Present the report

Present the investigation report to the user as-is.

Whenever the report ends with options for the user to pick from (next steps,
how to proceed, which identifier to use), present them with the `question`
tool — selectable choices, never a plain-text numbered list.

Rules: read-only — do not modify any files. This flow ends at the root-cause
hypothesis + recommended next action. If a fix is wanted, use `/bugfix`.
