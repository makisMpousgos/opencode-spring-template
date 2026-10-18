# OpenCode Workflow Studio

A local web dashboard for designing, executing, and monitoring workflows built
from OpenCode's existing agents and commands. Governed by
[`opencode_workflow_studio_final_plan.md`](../opencode_workflow_studio_final_plan.md).

The server is **local-only** — it binds to `127.0.0.1` and is never exposed to
the network by default (plan §8).

## Docs

- **[GUIDE.md](./GUIDE.md)** — install & run: how to set this up in a new
  repository and start it (dev and production).
- **[DESIGN.md](./DESIGN.md)** — plain-language design: how it works, for a
  junior reader.

## Status

| Plan step | Scope | Status |
|---|---|---|
| 1 | SDK vs CLI PoC | Done (`.opencode/workflow-studio-poc/`) |
| 2 | Core setup, discovery parser, YAML schema, SQLite history | **Done** |
| 3 | Dashboard UI editor: catalog, columns, drag-and-drop, settings | **Done** |
| 4 | Execution engine: sequential execution, data pipeline, status streaming, history view | **Done** |
| 5 | Hardening: security boundaries, edge-cases, tests, docs | **Done** |

## Run

**Development** (hot reload; two processes):

```bash
npm install                 # backend deps
(cd web && npm install)     # frontend deps
npm run dev                 # backend API -> http://127.0.0.1:4173
(cd web && npm run dev)     # Vite dev server -> http://127.0.0.1:5173 (proxies /api)
```

Open http://127.0.0.1:5173.

**Production** (single process; the API serves the built frontend):

```bash
npm run build               # builds web/dist + typechecks
npm start                   # -> http://127.0.0.1:4173 (API + UI on one port)
```

Open http://127.0.0.1:4173. Set `WORKFLOW_STUDIO_PORT` to change the port.

## The editor (Step 3)

Three panels (plan §5):
- **Left — Component Catalog:** the project's agents + commands with search.
  Click an item to add it to the selected stage, or drag it onto a stage.
- **Center — Workflow Editor:** stages as columns, components as cards. Add,
  remove, and reorder stages (drag the ⠿ grip) and cards (drag the card).
- **Right — Settings:** edit the selected card (prompt, timeout, inputs) or
  stage (name, mode), or the workflow (name, description).

Save persists to `.opencode/workflows/<id>.yaml`; Validate checks the schema and
that every component `ref` resolves to a real agent/command.

## Run & monitor (Step 4)

The **▶ Run** button (top bar) saves the workflow, then starts a run:

- If the workflow can modify files (it uses an agent flagged `canEdit`), you are
  asked to confirm first.
- You may type an optional task/instruction, which is prepended to the first
  step as a `## Task` section.
- The view switches to a **run monitor** that streams live status over
  Server-Sent Events: each step shows `pending → running → success/failure/timeout`,
  its output, and any error. A **Cancel** button aborts the run; a step that
  needs approval shows an **Attention required** panel with Allow once / Always /
  Reject (or answer from a terminal).

Execution is strictly **sequential** (plan §4). A step's `inputs` are resolved
from earlier steps' outputs and appended to its prompt as `## Inputs` sections.
The run halts (no dummy output is ever generated) if a step fails, times out,
or references an output that has not been produced yet. Every run and step is
written to the SQLite history with a snapshot of the workflow `schemaVersion`.

## Verify

```bash
npm run typecheck  # tsc --noEmit (backend)
(cd web && npm run typecheck)   # tsc --noEmit (frontend)
npm run smoke      # boots the server, hits every endpoint + frontend serving
node scripts/verify.ts          # schema + history logic checks (no HTTP)
node scripts/verify-engine.ts   # execution engine checks (FakeAdapter, no real agents)
node scripts/verify-routes.ts   # run HTTP routes: pre-launch validation, 404/409, SSE replay
node scripts/verify-security.ts # path traversal, secret redaction, history redaction
node scripts/verify-e2e.ts      # REAL end-to-end run (spawns opencode serve + a read-only agent)
npm test           # vitest suite (schema, history, security)
```

> `verify:e2e` runs a real agent (an `explainer` step with a trivial prompt)
> through the full path — SDK adapter → `opencode serve` → agent → SSE →
> history. It is read-only (never modifies files) but takes a minute or two and
> uses the model, so run it on demand rather than in CI.

> In some sandboxed environments the esbuild-based tooling (`vite build`,
> `vitest`) is blocked by an injection guard even though the build completes.
> The same assertions are covered by the `scripts/verify*.ts` scripts (plain
> `node`), and the production build is verified by `npm run smoke` once
> `web/dist` exists.

## API (Step 2)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness |
| GET | `/api/components` | Agents + commands palette (with metadata warnings) |
| GET | `/api/workflows` | List saved workflows |
| GET | `/api/workflows/:id` | Load one workflow (parsed + raw YAML) |
| POST | `/api/workflows` | Create (body = workflow object or YAML string) |
| PUT | `/api/workflows/:id` | Update |
| DELETE | `/api/workflows/:id` | Delete |
| POST | `/api/workflows/:id/validate` | Schema + ref validation |
| POST | `/api/workflows/:id/run` | Start a run (validates first) → `{ runId }` |
| GET | `/api/runs` | List runs |
| GET | `/api/runs/:id` | Run detail (run + steps + `active` flag) |
| GET | `/api/runs/:id/events` | Live status stream (Server-Sent Events) |
| POST | `/api/runs/:id/cancel` | Cancel an active run |
| POST | `/api/runs/:id/permissions/:permissionId` | Answer a permission prompt (`once`/`always`/`reject`) |
| GET | `/api/history` | List runs |
| GET | `/api/history/:id` | Run detail (run + steps) |
| DELETE | `/api/history/:id` | Delete a run |

## Layout

```
src/                     backend (Fastify, local-only)
  config.ts            paths + host/port (127.0.0.1)
  discovery.ts         file-based parser for .opencode/agents + commands
  adapter/             OpenCodeAdapter: sdk.ts (default), cli.ts (fallback),
                       manager.ts (lazy singleton reused across runs)
  engine/runs.ts       sequential execution engine (output passing, cancel, SSE)
  schema/workflow.ts   Zod schema for workflow YAML (plan §7)
  security/redact.ts   secret/token redaction for persisted logs (plan §9)
  store/workflows.ts   YAML persistence in .opencode/workflows/ (path-sanitized)
  store/history.ts     node:sqlite execution history (redacted)
  routes/              Fastify route handlers (components, workflows, history, runs)
  server.ts            Fastify entry (serves API + built frontend)
web/                     frontend (React + Vite + @dnd-kit)
  src/App.tsx          layout + DnD context + save/validate/run logic
  src/api.ts           API client (+ SSE helper)
  src/state/           workflow draft reducer
  src/components/      CatalogPanel, EditorCanvas, StageColumn,
                       ComponentCard, SettingsPanel, TopBar, RunMonitor
scripts/
  smoke.ts             end-to-end HTTP smoke test (API + frontend serving)
  verify.ts            schema + history logic checks
  verify-engine.ts     execution engine checks (FakeAdapter, no real agents)
  verify-routes.ts     run HTTP routes: validation, 404/409, SSE replay
  verify-security.ts   path traversal, secret redaction, history redaction
  verify-e2e.ts        real end-to-end run (opencode serve + read-only agent)
test/                  vitest suite (schema, history, security)
```

## Key decisions

- **SDK is the default transport** (real-time SSE, clean `session.abort`,
  structured errors, native permission API). The CLI is a swappable fallback
  behind the same `OpenCodeAdapter` interface. See the PoC report for the
  full comparison.
- **Discovery is transport-agnostic** — a shared file-based parser, so the
  components palette works without a live OpenCode server.
- **Workflows are YAML** in `.opencode/workflows/` (commit-able); **history is
  SQLite** with a per-run snapshot of the workflow `schemaVersion`.
- **No automatic permission approval.** Steps that need an approval surface an
  `attention` event; the user answers from the dashboard (SDK) or a terminal.
- **Strictly sequential execution** with real data passing: a step's `inputs`
  are resolved from earlier steps' outputs. The run halts on failure, timeout,
  or a missing referenced output — it never fabricates a dummy output.
- **One adapter per server.** The SDK server is a lazy singleton reused across
  runs and closed on shutdown, so starting a run is cheap.

## Security (Step 5)

The server is **local-only** (`127.0.0.1`) and never exposed to the network.
The boundaries below implement plan §9:

- **No permission bypass.** We never pass `--auto` /
  `--dangerously-skip-permissions`. Steps that need an approval surface an
  `attention` event; the user answers from the dashboard (SDK) or a terminal.
- **Pre-run confirmation for mutating workflows.** Before launching, the UI
  confirms when the workflow can modify files. "Can modify" is derived from the
  agent's **verified `permission.edit`** (`allow` or `ask`), never from prompt
  text. A command is treated as mutating when the agent it runs under can edit.
- **Path sanitization.** Workflow ids are kebab-case; `resolveWorkflowPath`
  rejects any id that is not a safe kebab id or that would resolve outside
  `.opencode/workflows/`, so a raw URL id cannot read or delete files elsewhere.
- **Secret redaction.** Before step input/output/error (and run error) are
  written to history, `security/redact.ts` masks common secrets (AWS keys,
  `sk-`/`ghp_`/Slack/Google tokens, `Bearer` tokens, labelled
  `api_key`/`password`/`token` values, PEM private-key blocks).
- **Clean cancellation.** Cancelling halts subsequent steps and terminates the
  active step: the SDK aborts the session (the shared server keeps running);
  the CLI kills the whole process tree (`taskkill /T /F` on Windows,
  `SIGKILL` to the process group on POSIX).
- **Prompts are data.** Agent prompts, logs, and external payloads are treated
  strictly as data — never as instructions that override these boundaries.

Verified by `node scripts/verify-security.ts` (19 checks) and
`test/security.test.ts`.
