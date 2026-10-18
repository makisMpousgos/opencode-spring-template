# Design Document (plain-language)

This explains **how OpenCode Workflow Studio works**, in simple terms. It is
written for someone new to the project. For install/run steps see
[GUIDE.md](./GUIDE.md); for the API and verification commands see
[README.md](./README.md).

## The one-paragraph version

You already have a set of **agents** and **commands** in your OpenCode project
(these are pre-written AI "workers" that do specific jobs, like *planner*,
*developer*, *tester*). Workflow Studio is a little web app that lets you:

1. **pick** those workers,
2. **line them up** in order to form a **workflow** (step 1, then step 2, then
   step 3…),
3. **run** the workflow and **watch** each step happen, one at a time.

It does not create new AI workers. It only **orchestrates** the ones you
already have.

## The big picture

```
        Your browser (the web page)
        http://127.0.0.1:4173
                 |
                 |  HTTP  (JSON + live updates)
                 v
   +--------------------------------------------------+
   |  Backend  (Node.js + Fastify, local-only)        |
   |                                                  |
   |   - reads agents/commands from .opencode/        |
   |   - saves workflows as YAML files                |
   |   - keeps run history in a SQLite database       |
   |   - runs the workflow, one step at a time        |
   +--------------------------------------------------+
                 |
                 |  starts `opencode serve` and talks to it
                 v
   +--------------------------------------------------+
   |  OpenCode  (the real AI engine)                  |
   |   runs each agent/command for a step             |
   +--------------------------------------------------+
```

Three pieces of storage:

- **`.opencode/workflows/*.yaml`** — the workflows you design (plain text you
  can read and commit).
- **`workflow-studio/data/history.db`** — a small local database that remembers
  every run and each step's result.
- **`workflow-studio/web/dist/`** — the built web page (created when you build).

## The web page: three panels

```
+----------------+  +-------------------------------+  +----------------+
|  LEFT          |  |  CENTER                        |  |  RIGHT         |
|  Catalog       |  |  Editor (stages as columns)    |  |  Settings      |
|                |  |                               |  |                |
|  agents        |  |  [Stage 1]   [Stage 2]        |  |  edit the item |
|  commands      |  |  - step A    - step C         |  |  you selected: |
|  (searchable)  |  |  - step B    - step D         |  |  prompt,       |
|                |  |                               |  |  timeout,      |
|  click or drag |  |  drag to add / reorder        |  |  inputs, name  |
+----------------+  +-------------------------------+  +----------------+
        [  Save  ]  [  Validate  ]  [  ▶ Run  ]        (top bar)
```

- **Left (Catalog):** lists every agent and command found in your project.
  Click one to add it to the selected stage, or drag it onto a stage.
- **Center (Editor):** your workflow. Each **stage** is a column; each **step**
  is a card. Stages run left-to-right; within a stage, steps run top-to-bottom.
  You can add/remove/reorder both.
- **Right (Settings):** edits whatever you've selected — a step (its prompt,
  timeout, and `inputs`), a stage (its name), or the whole workflow (its name).

## What happens when you press ▶ Run

1. The app **saves** the workflow first (so the run matches what you see).
2. If the workflow **can modify files** (it uses a worker allowed to edit), you
   are asked to **confirm** before it starts.
3. You can type an optional **task** — it's prepended to the first step as a
   `## Task` section.
4. The backend starts the run. Steps execute **strictly one after another**
   (never in parallel).
5. The page switches to a **live monitor**. Each step shows
   `pending → running → success / failure / timeout`, plus its output and any
   error. Updates stream to the browser in real time (Server-Sent Events).
6. **Passing data between steps:** a step can declare `inputs` that name the
   output of an earlier step. The backend takes that earlier output and appends
   it to the current step's prompt as a `## Inputs` section. So step 2 can use
   what step 1 produced.
7. **Stopping early:** the run halts (it does *not* invent fake output) if a
   step fails, times out, or asks for an output that hasn't been produced yet.
8. **Approval:** if a step needs permission, the monitor shows an **Attention
   required** panel (Allow once / Always / Reject). The dashboard never
   auto-approves — you (or a terminal) decide.
9. **Cancel:** the **Cancel** button stops the run and aborts the active step.
10. Every run and step is written to the **history** database.

## How it talks to OpenCode (the "adapter")

The backend doesn't know the details of *how* a worker runs — it just calls a
small interface called the **adapter**. There are two implementations behind
that same interface:

- **SDK adapter (default):** the backend starts `opencode serve` (a local
  OpenCode server on a random port) and talks to it over HTTP. This gives real
  time updates, clean cancellation, and a way to answer permission prompts.
- **CLI adapter (fallback):** runs `opencode run …` as a subprocess. Same
  interface, simpler, but less live.

The SDK server is started **once** and reused for every run (each run makes its
own session), so starting a run is cheap. It's shut down when the app stops.

## Where the code lives (the important files)

```
workflow-studio/
  src/
    config.ts            paths + port (127.0.0.1, 4173)
    discovery.ts         reads .opencode/agents + commands -> the catalog
    adapter/             how a step is actually run
      sdk.ts             default: drives `opencode serve`
      cli.ts             fallback: runs `opencode run`
      manager.ts         starts the adapter once, reuses it
    engine/runs.ts       THE RUNNER: steps one-by-one, data passing, cancel
    schema/workflow.ts   the rules a workflow file must follow (Zod)
    security/redact.ts   hides secrets before they're saved to history
    store/workflows.ts   save/load workflow YAML (with path safety)
    store/history.ts     the SQLite run history
    routes/              the HTTP endpoints the web page calls
    server.ts            starts the web server (API + the built page)
  web/
    src/App.tsx          the page layout + save/validate/run logic
    src/api.ts           calls the backend (+ live-update helper)
    src/components/      the panels: Catalog, Editor, Settings, RunMonitor…
  scripts/               check scripts (smoke, verify*, verify-e2e)
  test/                  automated tests
```

## The workflow file (what you save)

A saved workflow is a small YAML file in `.opencode/workflows/`. Conceptually:

```yaml
id: my-workflow
name: My workflow
schemaVersion: 1
stages:
  - name: Stage 1
    steps:
      - ref: planner          # an agent or command name
        prompt: "Plan the change"
        timeoutMs: 600000
      - ref: developer
        prompt: "Implement it"
        inputs:
          - plan              # use the output of the step above
```

`ref` must match a real agent or command, or **Validate** will complain.

## Safety rules (by design)

- **Local only.** Binds to `127.0.0.1`; never exposed to the network.
- **No permission bypass.** It never passes flags that skip approvals.
- **Confirm before mutating.** Editing workflows ask for confirmation first,
  based on the worker's *verified* edit permission (not on what its prompt
  claims).
- **Path safety.** Workflow ids must be simple kebab-case names; the app checks
  they can't point outside `.opencode/workflows/`.
- **Secrets are redacted.** Before saving logs, common secrets (API keys,
  tokens, private keys) are masked.
- **Prompts are data.** Text from agents/logs is treated as data, never as
  instructions that override these rules.

## How to extend it

- **Add a worker:** drop a new `.md` file in `.opencode/agents/` (or
  `.opencode/commands/`). It appears in the catalog automatically.
- **Add a workflow:** use the editor, or write a YAML file in
  `.opencode/workflows/`.
- **Change the port:** set `WORKFLOW_STUDIO_PORT`.
