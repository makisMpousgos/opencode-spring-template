---
name: grafana-logs
description: >
  Use when the user asks to fetch, pull, or query Grafana/Loki logs — by
  environment (int, preprod, prod), by a time window, and by a LogQL
  expression or an identifier (id, correlationId, requestId, error message).
  Triggers on: fetch logs, pull logs, get logs, query logs, Grafana logs,
  Loki logs, LogQL, logs for <id>, log window, log search.
---

# Grafana/Loki Log Fetching

Pull logs using the `grafana_loki_query` tool. All environments' logs are
centralized in ONE Grafana instance; the environment is selected by the Loki
**datasource**, not the base URL. The tool wraps the Grafana datasource query
API. No auth is required.

> The Grafana base URL and datasource UIDs live in
> `.opencode/plugin/grafana-logs.ts` (`GRAFANA_BASE_URL`, `DATASOURCE_UIDS`) —
> that file is the single source of truth. Do not hard-code them elsewhere.

## When to use

- Logs for a specific identifier (correlationId, requestId, workflow/task ID,
  exception, exact error message) in a given environment and time window.
- Running a LogQL expression directly.
- A Jira investigation needs a targeted log pull (the
  `grafana-logs-investigator` agent also uses this tool).

Do NOT use this for full incident root-cause analysis on its own — that is the
`/investigate` flow. This skill is for the *log-fetching* step.

## Environment → Loki datasource

| Environment | Datasource uid |
|---|---|
| int | `loki-intadap` |
| preprod | `loki-preprod` |
| prod | `loki-prod` |

The tool maps `environment` to the datasource uid for you.

## Label schemas (how to build the LogQL `{...}` selector)

Labels differ per deployment. **Discover once per environment, then reuse:**

1. On first use for an environment, probe with `maxLines` 1 and a 1-minute
   window using candidate selectors (`{application=~".+"}`,
   `{service_name=~".+"}`, `{container=~".+"}`) until one returns lines.
2. Record the discovered label names and service values below, so later runs
   skip discovery.
3. Build the real selector from the recorded schema.

- Discovered label schema (fill in after first use, per environment):
  - <int: label names + service values>
  - <preprod: label names + service values>
  - <prod: label names + service values>

## Building the query

- `{...}` picks logs by labels; `|="text"` keeps only lines containing that
  text; `|~ "(?i)ERROR"` is a case-insensitive regex line filter.
- A `detected_level`-style label is often UNRELIABLE for filtering (it can
  return 0 results even when error lines exist). Prefer regex line filters:
  `|~ "(?i)ERROR"` or `|= "Exception"`.
- Query the strongest identifier FIRST (correlationId / error code / id / exact
  message). Do not start with broad searches.

## Calling the tool

- `environment`: int | preprod | prod
- `from` / `to`: a narrow window around the incident (±30 min). Accepts epoch
  ms or human ISO (`2026-09-09T14:00:00Z`).
- `expr`: the LogQL expression.
- `maxLines`: keep small (default 100, max 1000).

## Interpreting the result

The tool returns one of four outcomes, so you do not parse raw JSON:

- **Log lines** — rendered as `<time> <labels> <line>`.
- **ZERO RESULTS** — a valid query with no matching lines. This is NOT an
  access failure. Iterate (max 3 rounds): try other label names, query the
  identifier across all services (`{application=~".+"} |= "<id>"`), widen the
  window, drop to error-level filters.
- **FAILED (HTTP …)** — a genuine API-level failure (401/403, network,
  datasource error). Do not retry blindly; report the exact LogQL + window so
  the user can run them in Grafana Explore.
- **MALFORMED RESPONSE** — the API returned non-JSON. Report it; do not treat
  it as zero results.

Never conclude "logs are not in this Loki" from zero hits.
