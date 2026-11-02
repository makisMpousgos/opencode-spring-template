---
name: delegate-to-repo
description: >
  Use when a question needs code from ANOTHER repository than the current one
  (any repository registered in .opencode/repositories.yml) and you want to
  answer it using that repo's own opencode instance instead of grepping its
  files here. Triggers on: delegate to <repo>, ask the <repo> repo, how does X
  work in the <repo> repo, cross-repo question, investigate in another repo,
  trace across repos, use the other repo's opencode.
---

# Delegate to Another Repository's opencode

Answer cross-repository questions by delegating to the **target repo's own
opencode instance** via the `delegate_to_repo` tool. The target repo runs in a
separate opencode session/instance that loads its own `AGENTS.md`, agents, and
skills, does the investigation in its own context window, and returns only the
final answer. This keeps **this** session's context small.

## When to use

- The question is about code in a **different repository** (see
  `.opencode/repositories.yml` for registered repos).
- The question is **broad or deep** inside that repo (end-to-end trace, bug
  root-cause, "how is X built") — the kind that would pull many files into this
  session's context.
- You want the answer to reflect the **target repo's own conventions/agents**.
- You want to keep this session's context lean.

Do NOT use this for the **current** repository — use `/explain` or the local
agents.

**Narrow symbol/contract lookups** ("does B call X?", "fields of DTO Y", "where
is event Z") are cheaper with a direct `rg` / `git -C <registered path>` from
this session — do that first instead of delegating.

## How to call the tool

- `repo`: a **registered alias** from `.opencode/repositories.yml`. Absolute
  paths are rejected unless you pass `allowUnregisteredPath=true` (which
  requires explicit user approval).
- `task`: a **specific, self-contained, read-only** question. Include the
  concrete identifiers (class names, endpoints, events, topics, tables) and the
  expected vs observed behaviour. The target repo has no memory of this
  conversation, so the task must stand on its own.
- `agent` (optional): one of the read-only agents
  `explainer`, `code-investigator`, `debugger`, `agentmemory-investigator`,
  `grafana-logs-investigator`. Omit to use the target repo's default agent.
- `timeoutSeconds` (optional): clamped to 60–900 (default 300). Raise for deep
  investigations.
- `model` (optional): model override in `provider/model` form. Use a faster
  model when latency matters.
- `requireRunning` (optional, default `false`): if `true`, the tool refuses to
  delegate when no opencode **server** is running for the target repo (returns a
  "start one and retry" message instead of starting a new server for it).
  Detection is best-effort (Workflow Studio registry, then pinned
  `server.port`, then a server with a session in the repo); when it cannot
  decide it is treated as not-running.

Example task:
> "Read-only investigation in the <repo> repo: trace how <Event> is published
> and consumed. Name the publisher class/method, the consumer class/method, the
> topic, and the payload fields. Return file paths and symbols as evidence."

## Approval

Before delegating, the tool **always asks the user for approval** (a permission
prompt named `delegate_to_repo`, scoped to the target repo path). In **Workflow
Studio** this surfaces as the run monitor's **"Attention required"** panel with
**Allow once / Always / Reject**:

- **Allow once** — delegate this one call.
- **Always** — persist the approval for this repo path, so later delegations to
  the same repo do not re-ask.
- **Reject** — the tool returns `delegate_to_repo: delegation to "<repo>" was
  rejected by the user.` and does nothing.

In a plain TUI the same prompt appears inline. There is no tool argument to skip
the ask.

## How it runs (always an opencode server; `opencode run` is a last resort)

The tool has three execution paths, tried in order:

1. **Running server's HTTP API (preferred).** If an opencode server is already
   running for the target repo, the tool drives it over HTTP: it creates a
   session in the target directory (`POST /session`), posts the task as a
   message (`POST /session/:id/message`), reads the assistant's `text` parts,
    then **keeps** the session, titled `↪ delegate from <this repo>: <task>`, so
    **Workflow Studio** can attribute it to **this** repo's **Runs** list (a
    `↪ delegate` chip + notification toast) and open its live transcript in the
    delegation monitor. The server was launched in the target repo, so the
    delegated run loads that repo's own `AGENTS.md`, agents, and skills. This
    path is governed by the **target repo's own permission config** (the
    `autoApprovePermissions` flag does not apply to it).
    - **Server discovery:** first the **Workflow Studio registry** (one JSON
      file per repo under `~/.opencode/workflow-studio/servers/`, written when
      Workflow Studio starts an `opencode serve` for a repo — exact port, no
      scanning, works even before the server has a session); then the
      `server.port` pinned in the target repo's `.opencode/opencode.json` (a
      repo that pins a port is conventionally served by a TUI on exactly that
      port); otherwise any local opencode server whose `/session` list already
      references the target directory.
2. **Start a new server (kept running).** When no server is running, the tool
   starts one itself: `opencode serve` in the target directory on a random
   port (mirrors what Workflow Studio does for its own repos), waits until it
   is live, writes the shared registry entry, and then uses path 1. The server
   is **kept running** afterwards — Workflow Studio and future delegations
   reuse it (one cold start, then fast).
3. **Fresh headless `opencode run` (last resort).** Only when a server cannot
   be started (or the HTTP API fails on a freshly started one), the tool spawns
   `opencode run --dir <repo> --port <random>`. It honours
   `autoApprovePermissions`, but it leaves **no** titled session, so the
   delegation may not show in Workflow Studio's Runs list.

**Why the server path exists:** in some environments (observed with the
"Feniks" build 1.17.8-2.2) a fresh headless `opencode run` hangs during
instance init — CPU-idle, no network, not a DB lock — while TUIs and the HTTP
server work fine. Driving a server avoids that hang and, because the session
is always titled, the delegation **always** shows in the calling repo's
Workflow Studio Runs list (toast + live transcript). A TUI, a manual
`opencode serve`, or a server started by **Workflow Studio** (registered
automatically, found without any port scanning) all count as a running server.

## Checking which repos are reachable

`delegate_status` (or `/delegate-status`) reports, for every registered
repository plus the current repo, whether an opencode server is running for it
and on which port — plus any other running opencode servers not tied to a
registered repo:

- 🟢 `running on :<port>` (workflow-studio registry / pinned server.port /
  session match) — delegation will use the fast HTTP path on that server.
- 🟡 `pinned :<port>, not responding` — the repo pins a port but no server
  answers there; start the repo's TUI (it will bind the pinned port) and
  re-check.
- 🔴 `not running` — delegation will start a new server for the repo (one cold
  start, ~10–30s; the server is kept running for reuse afterwards).
- ⚪ `path missing` — the registered path does not exist; fix
  `.opencode/repositories.yml`.

It is read-only and takes a few seconds (one probe per local listening port).
Pass `repo: <alias>` to check a single repository.

## Safety model (what actually enforces read-only)

- The tool resolves `repo` **only** through the registry by default and
  validates `agent` against the read-only allowlist — it will not delegate to a
  write-capable agent.
- The read-only guarantee comes from the **agent allowlist** + deny rules + task
  framing, not from any permission flag. **Name a read-only agent**
  (`explainer`/`code-investigator`/`debugger`) so the delegated run is read-only
  even if the target repo's default agent would be write-capable.
- On the **HTTP path**, permissions are governed entirely by the target repo's
  own config (its deny rules and the named agent's permissions).
- On the **`opencode run` last resort**, the run gets the auto-approve flag
  **by default** (`autoApprovePermissions=true`) so it does not hang on
  permission prompts in headless mode. It auto-approves **non-denied**
  permissions only — deny rules (e.g. `bash: {"*": "deny"}`, an agent's
  `edit: deny`) still apply. Set `autoApprovePermissions=false` to bound the
  last resort strictly to the target repo's permission config — but note it can
  then hang on 'ask'-gated tools in headless mode.

## Interpreting the result

- On success: the target repo's final answer, prefixed with
  `[delegate_to_repo: <repo> @ <path> | via …]` where the suffix says which
  path ran (`running server :<port> (…)`, `started a new server :<port>
  (kept running)`, or — last resort — `HTTP API failed (…) — fell back to
  opencode run` / `could not start a server (…) — fell back to opencode run`).
  Treat it as the target's report — it should cite files/symbols. Verify
  anything surprising before acting.
- On failure the tool says which kind: unresolvable repo, missing path, unknown
  agent, timeout, launch failure, or non-zero exit. For a repo/alias error,
  check `.opencode/repositories.yml` and retry with a corrected `repo`.

## Notes

- **Latency.** When a server is already running there is no cold start — just a
  session create + model call. When none is running the tool starts one (one
  cold start, ~10–30s) and keeps it, so subsequent delegations to the same repo
  are fast again. In a constrained environment (e.g. a sandboxed on-prem model
  endpoint shared with the current session) even a trivial delegated task can
  take several minutes. For real investigations set `timeoutSeconds` to
  600–900 and consider a `model` override to a faster model.
- One delegation = one focused question. If the answer spans multiple repos,
  delegate to each separately.
- This complements (does not replace) the `code-investigator` agent, which can
  also grep registered repos directly from this instance.
