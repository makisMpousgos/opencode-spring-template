# opencode-spring-template

A reusable opencode structure for Spring Boot / Java projects: specialized
subagents, workflow commands (flows), starter guidelines, and a how-to for
skills. Copy it into any Maven Java repo and adapt.

## What you get

```
opencode-spring-template/
├── README.md                  ← this file (adoption guide)
├── AGENTS.md.template         ← copy to your project root as AGENTS.md
└── .opencode/
    ├── agents/                ← 15 subagents + 1 investigation coordinator
    ├── commands/              ← 11 flows (slash commands)
    ├── guidelines/             ← 4 starter guidelines (adapt to your stack)
    ├── plugin/                ← delegate-to-repo.ts + grafana-logs.ts (custom tools)
    ├── repositories.yml       ← cross-repo registry for code-investigator (fill in paths)
    └── skills/                ← delegate-to-repo, grafana-logs, project-design-document,
                                 feature-repository-discovery + how-to
```

AgentMemory (local long-term memory for `/investigate` and `/similar`) is
optional — install steps in the section below.

## How it works

The design separates **generic** from **project-specific**:

| Layer | Generic or project-specific | Where project knowledge lives |
|---|---|---|
| `agents/` | Generic roles | They read `AGENTS.md` + `guidelines/` for project rules |
| `commands/` | Generic flows | They orchestrate the agents; no project knowledge |
| `guidelines/` | Starter — you adapt | Project constraints (Java version, Spring, testing, security) |
| `AGENTS.md` | **You write it** | The keystone: overview, structure, build commands, DOs/DON'Ts |
| `skills/` | You add over time | Repeatable multi-step project tasks |

**AGENTS.md is the keystone.** The agents are intentionally generic —
every flow starts by reading `AGENTS.md` and the relevant guidelines.
Without a filled-in AGENTS.md the flows still run, but the agents have no
project context and will make generic (often wrong) assumptions.

## Installation (5 steps)

1. **Copy `.opencode/`** into your project root.
2. **Create `AGENTS.md`** from `AGENTS.md.template` in the project root.
   Fill in every `TODO`. This is the most important step. (If you forget,
   every flow detects the missing file at Phase 0 and bootstraps it — see
   the flows section below.)
3. **Adapt the starter guidelines** in `.opencode/guidelines/` to your
   actual stack (Java version, Spring Boot version, test framework, DB,
   auth). Delete sections that don't apply. Also fill in the Grafana URLs
    in `.opencode/agents/grafana-logs-investigator.md` if you want the
   `/investigate` flow. The `.opencode/plugin/grafana-logs.ts` file is
   pre-configured with EUIPO's centralized Grafana URL and Loki datasource
   UIDs — adapt `GRAFANA_BASE_URL` and `DATASOURCE_UIDS` if your
   organization uses a different Grafana instance. Fill in
   `.opencode/repositories.yml` with the absolute paths of any other
   repositories you want `/investigate` and `/code-investigate` to trace
   (leave it empty if you only work in one repo).
4. **(Optional) Add skills** for repeated multi-step tasks — see
   `.opencode/skills/README.md`.
5. **Restart opencode** and verify: type `/` (you should see
   `feature`, `discover-repositories`, `bugfix`, `review`, `task`,
   `explain`, `investigate`, `code-investigate`, `similar`,
   `design-document`) and `@` (you should
   see the 15 subagents + the `jira-investigation-coordinator`, plus the
   built-ins `explore`, `general`, `scout`).

## Prerequisites

- [opencode](https://opencode.ai) installed
- A git repository
- A Java project (Maven or Gradle) — the flows use `mvn test`; adapt the
  commands if you use Gradle
- For `/investigate`: Jira MCP + AgentMemory MCP installed, and the
  Grafana URLs filled in

## Optional: AgentMemory (local long-term memory)

The `/investigate` and `/similar` flows use **AgentMemory** when it is
available: before investigating, the agent checks whether it has seen the
issue (or a similar one) before, and afterwards it stores the findings so
the next investigation starts with that knowledge. If AgentMemory is not
installed, the flows skip the memory steps and note it — nothing breaks.

### What it is

AgentMemory is a local, file-based long-term memory for AI coding agents.
It runs as an MCP server on your machine (no cloud, no account) and keeps
memories, lessons, and investigation results in `~/.agentmemory/`. It
gives the agent continuity across sessions: past decisions, root causes,
and "seen before" checks survive after you close the terminal.

### Why Node.js is required

AgentMemory is a Node.js package. The MCP entry below starts the server
with `npx -y @agentmemory/mcp` — a local Node process that opencode
spawns. So the machine needs **Node.js >= 20** (LTS recommended) + npm —
download from https://nodejs.org, verify with `node --version`.

### Install steps

1. Install the CLI globally (optional, useful for inspecting stored
   memories manually):

   ```bash
   npm install -g @agentmemory/agentmemory
   agentmemory --version   # verify
   ```

2. Register the MCP server in your opencode config
   (`~/.config/opencode/opencode.json` on Linux/macOS,
   `%USERPROFILE%\.config\opencode\opencode.json` on Windows) — add to the
   top-level `"mcp"` object (create it if missing):

   ```json
   "mcp": {
     "agentmemory": {
       "enabled": true,
       "type": "local",
       "command": ["npx", "-y", "@agentmemory/mcp"]
     }
   }
   ```

   `npx -y` downloads `@agentmemory/mcp` automatically on first start if
   it is not in the npx cache yet.

3. **Restart opencode.** The tools appear as `agentmemory_*`
   (e.g. `agentmemory_memory_save`, `agentmemory_memory_recall`,
   `agentmemory_memory_smart_search`) — in some opencode versions they
   are exposed as `mcp__plugin_agentmemory__memory_*` instead; both
   namings refer to the same tools.

### Verify

Ask the agent in a new session: "save a test memory and recall it". Or
check that the data directory was created: `~/.agentmemory/`.

### Notes

- All data stays local in `~/.agentmemory/` — keep it out of any repo;
  back it up or delete it like any other local data.
- The flows already instruct the agent to never store secrets in memories.

## How to use

### Flows (slash commands)

| Command | Flow |
|---|---|
| `/feature <requirement>` | plan → *your approval* → architecture → implement → test → review → fix loop (max 3) |
| `/discover-repositories <requirement>` | read-only — map the requirement to the smallest evidence-based set of current + registered repos (delegates to each repo's own OpenCode) → repository impact map + handoff for `/feature` |
| `/bugfix <description>` | reproduce + root cause → *your approval* → minimal fix → regression test → review → fix loop |
| `/review [scope]` | git diff → code-reviewer + security-reviewer + tester **in parallel** → consolidated report |
| `/task <description>` | small well-scoped change → implement → verify → single review pass (no planning gate) |
| `/explain <topic>` | entry point (confirmed with you) → `explainer` subagent traces the call chain → structured report, with file:line references |
| `/code-investigate <question> [aliases]` | cross-repository code trace across the repos in `.opencode/repositories.yml` → `code-investigator` subagent → structured report with per-repo evidence |
| `/investigate <JIRA> [ENV]` | coordinator fetches the Jira ticket, runs a fast-path known-error check, then fans out 3 subagents **in parallel** (similar Jira issues, AgentMemory, Grafana/Loki logs) → synthesized root-cause hypothesis (+ a cross-repo code trace via `code-investigator` when the logs point to another microservice) |
| `/jira <KEY>` | fetch one Jira ticket and extract its structured details (identity, description, comments, identifiers, verbatim errors) — read-only, via `jira-fetcher` |
| `/similar <term>` | "have we seen this before?" — Jira + AgentMemory search, read-only |
| `/design-document [refresh] [scope] [path]` | reverse-engineer the project into a design document from source code (code is the source of truth); `refresh` updates only stale sections |

- `/feature` and `/bugfix` **pause for your approval** after the
  planning / root-cause phase (plan-before-acting rule).
- Review loops are bounded: max 3 developer→reviewer iterations.
- `/review` is read-only.
- `/task` is for small changes (≤3 files, single module, e.g. config/yml/
  docs/OpenAPI metadata). Its scope guard stops the flow and recommends
  `/feature` if the task grows.
- **Missing AGENTS.md** — every flow starts with a Phase 0 precondition
  check. If `AGENTS.md` is missing, the flow stops and bootstraps it:
  from `AGENTS.md.template` if present, otherwise via an `/init`-style
  codebase scan plus the session-start workflow (steps 1–3, plan-before-
  acting). It then waits for your review before continuing.
- **`/investigate`** requires an environment (`int`, `preprod`, `prod`) —
  it asks if you omit it, never guesses. If Grafana auth fails, it hands
  you the exact LogQL + time window to run in Grafana Explore.

Examples:

```
/feature Add a REST endpoint to export a report as PDF
/discover-repositories Add a REST endpoint to export a report as PDF
/bugfix The /api/orders endpoint returns 500 when the date filter is empty
/review origin/main...HEAD
/task Update the OpenAPI spec for the new export endpoint
/explain how an order is persisted from the API call
/investigate PROJ-12345 int
/jira PROJ-12345
/similar NullPointerException in task lookup after completion
/design-document refresh src/main
```

#### How `/investigate` works

The command uses a **coordinator + parallel leaves** design — the
coordinator fetches the ticket, then fans out the leaves in parallel:

```
/investigate TICKET ENV
  └─ jira-investigation-coordinator (primary agent)
       A. fetch Jira ticket + extract identifiers   (sequential — leaves need these)
       B. fast-path AgentMemory check
            └─ known error with documented fix? → quick report, done (no fan-out)
       C. deep path — 3 subagents IN PARALLEL (one message, 3 Task calls)
            ├─ jira-similar-investigator   (JQL similar issues only)
            ├─ agentmemory-investigator    (AgentMemory search only)
            └─ grafana-logs-investigator   (Loki logs only)
       D. synthesize (timeline, error chain, root cause + confidence)
       E. report (12-section structure)
       F. store to AgentMemory (dedupe first)
       Fallback: parallel path unusable → degraded sequential pass (leaves one at a time)
```

- Wall-clock time ≈ **slowest leaf** (usually logs) instead of the sum.
- Known-error tickets short-circuit at step B (fast path).
- Each leaf has a single job and minimal permissions (only the log leaf
  gets `node -e`; only the coordinator gets `task`).
- One blocked source doesn't stall the others — partial results are
  reported, and the coordinator can run a degraded sequential pass.

### Subagents (standalone use)

Every agent can also be invoked directly with an @mention, outside the
flows:

| Agent | Permissions | Use when |
|---|---|---|
| `@planner` | read-only (git read) | "Plan this requirement before we touch code" |
| `@architect` | read-only (git read, skills) | "Which files/modules would this change touch?" |
| `@developer` | full (inherits global) | "Implement this approved plan" |
| `@tester` | edit + mvn test | "Add unit tests for this service" |
| `@code-reviewer` | read-only (git read) | "Review this diff against our guidelines" |
| `@security-reviewer` | read-only (git read) | "Security-check this branch" |
| `@debugger` | read-only + mvn test | "Find the root cause of this failure" |
| `@explainer` | read-only (git read) | "Trace how this feature works end-to-end" |
| `@code-investigator` | read-only (rg/grep/find + git read across repos) | "Trace this behaviour across the repositories in repositories.yml" — standalone, or auto-dispatched by `/investigate` |
| `@repository-discovery` | read-only (rg/grep/find + delegate_to_repo) | "Which repositories are involved in this feature?" — maps a requirement to the smallest evidence-based repo set; entry point of `/discover-repositories` |
| `@jira-fetcher` | read-only (Jira MCP only) | "Give me the full details of this Jira ticket" — fetches one ticket and extracts its structured details; standalone or reused by other agents |
| `@jira-investigation-coordinator` | read-only + task (orchestrates the 3 leaves) | Entry point of `/investigate` — the NEW parallel flow |
| `@jira-similar-investigator` | read-only | "Find similar Jira issues for this ticket" (leaf of `/investigate`) |
| `@agentmemory-investigator` | read-only | "Have we seen this in AgentMemory before?" (leaf of `/investigate`) |
| `@grafana-logs-investigator` | read-only + node (Grafana/Loki API) | "Pull the Loki logs for this incident window" (leaf of `/investigate`) |
| `@design-documenter` | read-only (git read, skills) | "Reverse-engineer this module into design-doc content" |

In addition, opencode's **built-in subagents** are available:

| Agent | Permissions | Use when |
|---|---|---|
| `@explore` | read-only | Quick codebase search — "find where X is handled" |
| `@general` | full | Multi-step work that doesn't fit a project agent |
| `@scout` | read-only | External docs / dependency source research |

For a quick "how does X work?" search, `@explore` is the lightest option
(no flow, no report format). Use `/explain` when you want the full
structured end-to-end trace.

### Skills

Skills are step-by-step workflows for **repeated project tasks**
(e.g. "add a new Flyway migration", "add a new REST resource").
Create one when you find yourself (or the agent) doing the same multi-step
task repeatedly. See `.opencode/skills/README.md`.

## Design notes

- **Approval gates** — `/feature` and `/bugfix` pause after the planning /
  root-cause phase and wait for explicit approval (plan-before-acting
  rule).
- **Review loops are bounded** — max 3 developer→reviewer iterations per
  flow; after that the flow stops and reports instead of looping forever.
- **Read-only by default** — planner, architect, code-reviewer,
  security-reviewer, debugger, explainer, code-investigator,
  repository-discovery, design-documenter, jira investigation agents
  (jira-fetcher, jira-investigation-coordinator,
  jira-similar-investigator, agentmemory-investigator,
  grafana-logs-investigator) have `edit: deny` and a restricted bash
  allowlist (git read commands, `mvn test` for the debugger, `node -e`
  for the log agents, `rg`/`grep`/`find` + cross-repo git read for
  code-investigator, `delegate_to_repo` for repository-discovery).
  Only `developer` and `tester` can write files.
- **Investigation is read-only** — `/investigate` and `/similar` never
  modify files; findings are stored only in AgentMemory, never in the
  repo. Findings are deduplicated before storing; secrets are never
  stored.
- **Orchestration** — leaf subagents have `task: deny`; only the main
  session and the `jira-investigation-coordinator` (primary) can spawn
  subagents. The coordinator is the only nested orchestrator: it fans
  out the 3 investigation leaves in parallel and nothing else.
- **Model** — subagents inherit the model of the agent that invoked them;
  no per-agent model is pinned.

## Customizing

- **Agent behavior** → edit the body of `.opencode/agents/<name>.md`.
- **Agent permissions** → edit the `permission:` frontmatter.
- **New flow** → add `.opencode/commands/<name>.md` (copy an existing one).
- **New agent** → add `.opencode/agents/<name>.md` (copy an existing one).
- **Project rules** → put them in `AGENTS.md` (always loaded) or
  `guidelines/` (loaded by task type) — NOT in the agents.

## Maintenance

- Keep `AGENTS.md` current — it is the single source of truth.
- Review `guidelines/` when the stack changes.
- Turn repeated tasks into skills.
- Remove agents/commands you don't use (delete the file).
