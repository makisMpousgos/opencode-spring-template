# Skills and Local Tools — Why and When

A short guide to two ways this opencode instance is extended: **local tools**
(the capabilities the model can call) and **skills** (the expertise that tells
the model when and how to use them well).

## The core idea: capability vs expertise

| | What it is | Where it lives | Loaded |
|---|---|---|---|
| **Local tool** | A first-class, parameterized *action* the model can invoke — the "how" | `.opencode/plugin/*.ts` | At startup, auto-discovered |
| **Skill** | *Domain knowledge* for doing a task well — when to trigger and how to proceed | `.opencode/skills/<name>/SKILL.md` | On demand, when the task matches |

A tool is a button; a skill is the manual for when and how to press it. Many
features here pair them: the tool provides the mechanism, the skill provides the
judgment.

## Local tools

A **tool** is a capability with a typed argument schema that the model fills in
and opencode executes. It turns a repeated, mechanical operation into a
first-class, parameterized, reusable action.

- **Where:** `.opencode/plugin/`. Any `*.ts`/`*.js` file here is auto-discovered
  and loaded at startup — no `opencode.json` change needed. Each file exports a
  plugin returning `{ tool: { <name>: tool({ description, args, execute }) } }`.
- **Why a tool (vs prose in an agent):** typed args instead of fragile shell
  strings; the logic lives in code (deterministic); callable on demand by any
  agent/command; discoverable as a named tool.
- **Examples in this repo:**
  - `grafana_loki_query` (`.opencode/plugin/grafana-logs.ts`) — fetch
    Grafana/Loki logs for a given env / time window / LogQL.
  - `delegate_to_repo` (`.opencode/plugin/delegate-to-repo.ts`) — run a read-only
    question in another repo's own opencode instance.

> Built-in tools (bash, read, edit, grep, glob, webfetch, task, …) work the same
> way; local tools are just project-specific additions.

## Skills — why and when

A **skill** is a markdown file with YAML frontmatter (`name`, `description`)
that packages the domain knowledge needed to do a task correctly.

- **Why:** the knowledge is real but should not live in `AGENTS.md` (too big) or
  be re-derived on every run. A skill is loaded **on demand**, so it adds no cost
  until needed, then gives the model the exact conventions, steps, and pitfalls.
- **When the model loads one:** it lists `.opencode/skills/`, reads each
  frontmatter, and loads the one whose `description` best matches the current
  request. So the **`description` is the trigger** — write it to name the
  situations and phrases that should activate the skill.
- **When to add a skill:** when there is a repeatable task with non-obvious
  domain knowledge — which labels / endpoints / tables to use, which conventions
  to follow, which steps to take, which pitfalls to avoid.
- **Examples in this repo:** `grafana-logs` (how to build a correct LogQL query
  and interpret hits), `delegate-to-repo` (how to phrase a self-contained
  cross-repo task), plus feature skills like `add-drools-rule` and
  `clone-recordal-type`.

## How they work together

The common pattern in this repo:

    tool (capability)  +  skill (expertise)  [+ command (shortcut) + agent (wiring)]

- `grafana_loki_query` + `grafana-logs` skill → "pull the logs for dossier X on
  prod around 14:00" becomes a correct, targeted query.
- `delegate_to_repo` + `delegate-to-repo` skill (+ `/delegate` command) → a
  cross-repo question is phrased well and run in the right repo.

A tool without its skill is a working button with no guidance; a skill without a
tool is guidance with no mechanism. Pair them when a task needs both a concrete
action and non-obvious judgment.

## Quick reference

| I want to… | Add… |
|---|---|
| A new action the model can perform (HTTP call, subprocess, …) | A local tool in `.opencode/plugin/` |
| Domain knowledge for doing a task well (when + how) | A skill in `.opencode/skills/<name>/SKILL.md` |
| A user-facing slash shortcut | A command in `.opencode/commands/` |
| A specialized subagent | An agent in `.opencode/agents/` |

> Tools load at opencode **startup**; skills load **on demand**. Restart opencode
> to pick up a new plugin.
