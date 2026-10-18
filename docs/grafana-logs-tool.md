# Grafana/Loki Log Tool — Why a Tool, and How It Works

This document explains the `grafana_loki_query` tool, why it replaces the
previous implementation, how opencode uses it, and how the companion skill
helps.

## 1. The previous implementation

Before this change, the only way to fetch Grafana/Loki logs was the
`grafana-logs-investigator` **agent** (`.opencode/agents/grafana-logs-investigator.md`).
That agent:

- Was reachable **only** through the `/investigate` Jira flow (via the
  `jira-investigation-coordinator`). You could not run a log query on demand.
- Built the HTTP call by **hand** — a long `node -e "..."` one-liner embedded in
  the agent's markdown, with the LogQL expression string-concatenated using
  `String.fromCharCode(34)` to survive the shell stripping double quotes.
- Had to be re-instructed, on every run, about the endpoint, the env→datasource
   map, the label schemas, the time-window rules, and the zero-hit-vs-blocked
   distinction.

This worked, but the *mechanism* (the actual HTTP POST) was buried in prose and
could only be exercised as a side effect of a full Jira investigation.

## 2. What changed

A **custom tool** — `grafana_loki_query` — is now registered by the plugin
`.opencode/plugin/grafana-logs.ts`. The tool:

- Is **callable on demand** by the model (or, indirectly, by you) with
  user-supplied properties: `environment`, `from`, `to`, `expr`, `maxLines`.
- Has a **typed argument schema** (zod), so the model fills in structured
  fields instead of assembling a fragile shell string.
- Encapsulates the HTTP logic (endpoint, body shape, env→datasource map, time
   conversion, 30s timeout, response trimming) in one place.
- Is **reusable**: the `grafana-logs-investigator` agent now calls the tool
  instead of hand-building the node command (the node command is kept only as a
  fallback if the plugin fails to load).

## 3. Why a tool is better than the previous implementation

| Concern | Previous (agent + node one-liner) | New (custom tool) |
|---|---|---|
| On-demand use | No — only inside `/investigate` | Yes — call it for any env/window/expr |
| Argument handling | Free-text prose; shell string concat with `fromCharCode(34)` | Typed schema; structured fields |
| Reuse | Duplicated in agent markdown | Single source of truth in the plugin |
| Correctness | Model must re-derive the body each time | Body built in code, deterministic |
| Failure surface | Shell quoting bugs, manual epoch math | Handled in code (ISO→ms, timeout) |
| Discoverability | Hidden in an agent file | A named tool the model can see and pick |

The core reason: **a tool turns a repeated, mechanical HTTP call into a
first-class, parameterized capability.** The model no longer has to *remember
how* to call Grafana — it just *decides what* to call it with. The "how" lives
in the plugin; the "what" (which env, which window, which LogQL) is the
user's/model's input.

## 4. How opencode uses the tool

1. **Registration.** opencode auto-discovers any `*.ts`/`*.js` file in
   `.opencode/plugin/` (no `opencode.json` change needed). On startup it loads
   `grafana-logs.ts`, which exports a plugin that returns
   `{ tool: { grafana_loki_query: tool(...) } }`. The tool is then part of the
   model's toolset for that project.
2. **Invocation.** When the model (or you) needs logs, it calls
   `grafana_loki_query` with the schema's fields. opencode validates the args
   against the zod schema, then runs the plugin's `execute(args)`.
 3. **Execution.** `execute` validates the window (`from` before `to`), clamps
    `maxLines` (1–1000), maps `environment` → the Loki datasource uid (all envs
    share one centralized Grafana base URL), converts `from`/`to` to epoch ms
    (accepting ISO or epoch), builds the
    `POST <base>/api/ds/query?ds_type=loki` body with that datasource, and sends
    it with a 30s timeout.
 4. **Result.** The plugin checks the HTTP status, parses the JSON, and returns
    **structured** output that distinguishes four outcomes: (a) HTTP/network
    failure, (b) malformed response, (c) zero results (valid query, no lines),
    (d) log lines — each line rendered as `<time> <labels> <line>`. The model no
    longer parses raw frames.

Because the tool is a normal member of the toolset, **any** agent or command can
use it — not just the investigation flow.

## 5. How the skill helps

The tool defines the *mechanism* (the "how"). The **skill**
(`.opencode/skills/grafana-logs/SKILL.md`) supplies the *domain knowledge*
needed to use it well:

- **When to trigger** — the frontmatter description tells the model to load the
  skill when you ask to "fetch/pull/query Grafana/Loki logs".
- **Env → datasource map** (all envs share one centralized Grafana; the
   environment selects the Loki datasource uid) and **per-environment label
   schemas** (they differ per deployment — discover and record them in the
   skill).
- **Query-building rules** — strongest identifier first; use regex line filters
  (`|~ "(?i)ERROR"`) because level-style labels are often unreliable.
- **Interpretation rules** — zero hits is NOT "blocked" (iterate the selector /
  widen the window); only a non-2xx HTTP is a genuine "log access blocked".

In short: **the tool is the capability, the skill is the expertise.** Without
the skill, the model has a working button but no guidance on which labels,
windows, or filters to use for a given environment. With the skill, a plain
request like *"pull the logs for service X on prod around 14:00"* is turned into
a correct, targeted tool call.

## 6. Fallback

If the running opencode's plugin loader cannot resolve `@opencode-ai/plugin`,
the plugin will not load and the tool will be absent. In that case the
investigation agents report that logs are unavailable (and surface the exact
LogQL + window the user can run in Grafana Explore) rather than falling back to
hand-built shell calls. There is no separate standalone CLI.

## 7. Files

| File | Purpose |
|---|---|
| `.opencode/plugin/grafana-logs.ts` | Registers the `grafana_loki_query` tool (single source of Grafana config) |
| `.opencode/skills/grafana-logs/SKILL.md` | When/how to use the tool (domain knowledge) |
| `.opencode/agents/grafana-logs-investigator.md` | Log-investigation leaf; calls the tool |

> Note: plugin and skill changes load at opencode **startup**. Restart opencode
> to see the `grafana_loki_query` tool in the toolset.
