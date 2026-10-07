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

Pull logs from your environments using the `grafana_loki_query` tool. All
environments' logs are centralized in ONE Grafana instance; the environment is
selected by the Loki **datasource**, not the base URL. The tool wraps the
Grafana datasource query API (`POST <grafana-base>/api/ds/query?ds_type=loki`)
— the same call the Grafana web UI makes. No auth is required.

> TODO: fill in the centralized Grafana base URL and the per-environment Loki
> datasource uids in `.opencode/plugin/grafana-logs.ts` (`GRAFANA_BASE_URL` and
> the `DATASOURCE_UIDS` map) before using this skill.

## When to use

- The user wants logs for a specific identifier (correlationId, requestId,
  workflow/task ID, exception, exact error message) in a given environment and
  time window.
- The user wants to run a LogQL expression directly.
- A Jira investigation needs a targeted log pull (the `grafana-logs-investigator`
  agent also uses this tool).

Do NOT use this for full incident root-cause analysis on its own — that is the
`/investigate` flow. This skill is for the *log-fetching* step.

## Environment → Loki datasource

All envs share one centralized Grafana base URL
(`<TODO: centralized Grafana base URL>`). The environment is selected by the
Loki datasource uid (see `GET <base>/api/datasources`).

| Environment | Datasource name | Datasource uid |
|---|---|---|
| int | <TODO: int datasource name> | `<TODO: int datasource uid>` |
| preprod | <TODO: preprod datasource name> | `<TODO: preprod datasource uid>` |
| prod | <TODO: prod datasource name> | `<TODO: prod datasource uid>` |

The tool maps `environment` to the datasource uid for you (see
`DATASOURCE_UIDS` in `.opencode/plugin/grafana-logs.ts`).

## Label schemas (how to build the LogQL `{...}` selector)

The labels differ per deployment. Discover them on first use (probe with
`maxLines` 1 and a 1-minute window using candidate selectors such as
`{application=~".+"}`, `{service_name=~".+"}`, `{container=~".+"}`), then record
the discovered label names and service values here so later runs can skip
discovery:

- <TODO: record the label names + service values you discover, e.g.
  "Kubernetes labels (service_name, container, pod); services: svc-a, svc-b">

## Building the query

- `{...}` picks logs by labels; `|="text"` keeps only lines containing that
  text; `|~ "(?i)ERROR"` is a case-insensitive regex line filter.
- If a `detected_level`-style label exists it is often UNRELIABLE for filtering
  (it sometimes returns 0 results even when error lines exist). Prefer regex
  line filters: `|~ "(?i)ERROR"` or `|= "Exception"`.
- Query the strongest identifier FIRST (correlationId / error code / id /
  exact message). Do not start with broad searches.

## Calling the tool

Pass:
- `environment`: int | preprod | prod
- `from` / `to`: a narrow window around the incident (±30 min). The tool accepts
  epoch ms or human ISO (`2026-09-09T14:00:00Z`) and converts to epoch ms.
- `expr`: the LogQL expression.
- `maxLines`: keep small (<=100).

## Interpreting the result

- The response body is JSON. Lines are under `results.A.frames[].data.values`
  (column-oriented: labels, time, line) for the Grafana API.
- **ZERO HITS IS NOT "blocked".** A 200 response with no lines means the label
  selector or time window is wrong. Iterate (max 3 rounds): try other label
  names, query the identifier across all services
  (`{service_name=~".+"} |= "<id>"` or `{application=~".+"} |= "<id>"`), widen
  the window, drop to error-level filters. Never conclude "logs are not in this
  Loki" from zero hits.
- A **non-2xx HTTP status** (401/403, network error, datasource error) is the
  only "log access blocked" case. In that case, do not retry blindly — report
  the exact LogQL query and time window so the user can run them in Grafana
  Explore.

## Notes

- No auth header is needed for the Loki datasource.
- If your log text timestamps use a local offset but the Loki epoch is UTC,
  convert the window to UTC.
