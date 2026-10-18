# Install & Run Guide

A step-by-step guide to installing **OpenCode Workflow Studio** into a new
repository and running it. If you want to understand *how it works*, read
[DESIGN.md](./DESIGN.md). The API and verification details live in
[README.md](./README.md).

## What you get

A local web page where you can:
- pick your project's **agents** and **commands** (the building blocks),
- arrange them into a **workflow** (a list of steps that run one after another),
- **run** the workflow and watch each step go `pending → running → success`.

It only talks to your machine — the server binds to `127.0.0.1` and is never
exposed to the network.

## 1. How it fits in your repo (important)

The dashboard finds your agents, commands, and saved workflows by looking at the
**parent folder** of `workflow-studio/`. So it must sit **next to** your
`.opencode/` folder, like this:

```
my-project/                 <- the OpenCode project (repo root)
  .opencode/
    agents/                 <- your agent .md files  (building blocks)
    commands/               <- your command .md files (building blocks)
    workflows/              <- saved workflows (created when you Save)
  workflow-studio/          <- this folder (the dashboard)
    src/                    <- backend
    web/                    <- frontend
    ...
```

If you move `workflow-studio/`, keep it one level up from `.opencode/`. The
backend computes the project root as "two folders up from `src/`"
(`src/config.ts`), so the layout above is what makes discovery work.

## 2. Prerequisites

- **Node.js 24+** (`node --version`). The backend uses `node:sqlite` and
  TypeScript type-stripping, both of which need Node 24.
- **The OpenCode CLI** available as `opencode` on your `PATH`. The dashboard
  launches `opencode serve` to actually run agents, so `opencode` must resolve
  in the shell you start it from. Check with `opencode --version`.
- **Your agents/commands** present in `.opencode/agents/` and
  `.opencode/commands/` (Markdown files with YAML frontmatter). These are the
  components shown in the left-hand catalog.

## 3. Install

Copy the `workflow-studio/` folder into your project root (next to
`.opencode/`), then install dependencies for both the backend and the frontend:

```bash
# from the my-project/ root
cd workflow-studio
npm install              # backend dependencies
cd web
npm install              # frontend dependencies
cd ..
```

That's it — there is nothing else to configure for a normal setup.

## 4. Run it

### Development (two processes, hot reload)

Open **two terminals**:

```bash
# Terminal 1 — backend API
cd workflow-studio
npm run dev              # -> http://127.0.0.1:4173
```

```bash
# Terminal 2 — frontend (Vite)
cd workflow-studio/web
npm run dev              # -> http://127.0.0.1:5173 (proxies /api to 4173)
```

Then open **http://127.0.0.1:5173**.

### Production (one process, recommended for day-to-day use)

```bash
cd workflow-studio
npm run build            # builds web/dist and typechecks
npm start                # -> http://127.0.0.1:4173 (API + UI on one port)
```

Then open **http://127.0.0.1:4173**.

### Change the port

Set `WORKFLOW_STUDIO_PORT` before starting, e.g. `WORKFLOW_STUDIO_PORT=5000
npm start`. In development, make sure the Vite proxy uses the same port (it
reads `WORKFLOW_STUDIO_PORT` too, see `web/vite.config.ts`).

## 5. Your first workflow

1. Open the app. The **left panel** lists your agents and commands.
2. Click a component (or drag it) onto a stage in the **center** to add it as a
   step. Add more stages to the right if you want steps to run after others.
3. Select a step and, in the **right panel**, give it a prompt, a timeout, and
   any `inputs` (names of outputs from earlier steps you want to feed in).
4. **Save** — this writes `.opencode/workflows/<id>.yaml`.
5. **▶ Run** — the view switches to a live monitor. Each step shows its status
   and output as it runs. If a step needs approval you'll see an **Attention
   required** panel (Allow once / Always / Reject), or you can answer from a
   terminal.

A ready-made example is in `.opencode/workflows/java-feature.yaml` if you want
to see the shape of a saved workflow.

## 6. Where things are stored

| What | Where |
|---|---|
| Saved workflows | `<repo>/.opencode/workflows/<id>.yaml` (plain YAML, commit-able) |
| Run history | `workflow-studio/data/history.db` (SQLite, local only) |
| Built frontend | `workflow-studio/web/dist/` (created by `npm run build`) |

## 7. Troubleshooting

- **Catalog is empty** — the app can't see `.opencode/agents/` or
  `.opencode/commands/`. Confirm `workflow-studio/` is a sibling of
  `.opencode/` (see §1), and that the files end in `.md`.
- **`opencode serve did not start`** — `opencode` isn't on your `PATH` in the
  shell you launched from, or it needs a moment to boot. Run `opencode --version`
  in that same shell to confirm.
- **Port already in use** — start with a different `WORKFLOW_STUDIO_PORT`.
- **Frontend says "not built"** (production mode) — run `npm run build` first.
- **A step needs approval and nothing happens** — that's by design. Answer from
  the dashboard's **Attention required** panel or from a terminal; the dashboard
  never auto-approves.

## 8. Verify the install (optional)

```bash
cd workflow-studio
npm run typecheck        # backend types
(cd web && npm run typecheck)   # frontend types
npm run smoke            # boots the server, hits every endpoint
node scripts/verify.ts          # schema + history logic
node scripts/verify-engine.ts   # execution engine (no real agents)
node scripts/verify-routes.ts   # run HTTP routes
node scripts/verify-security.ts # path traversal + secret redaction
node scripts/verify-e2e.ts      # REAL run: opencode serve + a read-only agent
```

`verify-e2e` runs a real (read-only) agent end to end, so it uses the model and
takes a minute or two — run it on demand, not on every change.
