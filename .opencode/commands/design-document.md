---
description: Create or refresh the project technical design document from source code. Read-only analysis; writes only the design document
agent: build
---
Execute the DESIGN DOCUMENT flow:

$ARGUMENTS

Arguments (all optional, space-separated):

- `refresh` — update the existing document instead of creating it
- a scope — module, layer, or area — limits the run to that area
- an output path — overrides the default `docs/design-document.md`

If no arguments are given: whole project, create mode,
`docs/design-document.md`.

## Phase 0 — Precondition check

Check whether `AGENTS.md` exists at the repository root.

- If it exists: continue.
- If it is missing: do NOT run the flow yet — AGENTS.md is the keystone
  every agent reads first. Instead:
  1. Tell the user that AGENTS.md is missing.
  2. Bootstrap it:
     - If `AGENTS.md.template` exists in the repo: copy it to `AGENTS.md`
       and fill in what you can from codebase analysis (build files,
       module structure, build/test commands). Leave the rest as explicit
       TODOs.
     - If no template exists: generate a basic AGENTS.md the same way the
       built-in `/init` command does (scan the codebase: overview,
       structure, build commands), then add the session-start workflow —
       Step 1 (load AGENTS.md), Step 2 (load guidelines by task type from
       `.opencode/guidelines/`), Step 3 (discover and apply skills from
       `.opencode/skills/`) — plus the "Plan Before Acting" section.
  3. Present the generated file to the user and WAIT for them to review /
     fill in the TODOs and confirm before continuing.

Then:

1. Load the `project-design-document` skill for the methodology.
2. If the output file already exists and mode is not `refresh`: ask the
   user whether to overwrite or switch to refresh mode. WAIT for the
   answer.

## Phase 1 — Scope (main session)

Determine the scope from the arguments:

- Whole project → split into areas: architecture, data model, business
  flows, workflow & rules, integrations, configuration.
- Specific area → single scope.

If the scope is ambiguous (a name matching several modules), present the
candidates and WAIT for the user to pick.

## Phase 2 — Analysis (design-documenter subagent)

Dispatch the `design-documenter` subagent (Task tool) — one call per area
for whole-project runs. Pass:

- Scope + mode (`create` | `refresh`)
- The sections to produce (from the skill's document structure)
- For refresh: the current section text and the change list
  (`git log --oneline <last-verified-sha>..HEAD`)

Keep the analysis inside the subagent — do not re-read the analyzed files
in the main session (context isolation).

## Phase 3 — Assembly (main session)

- Create mode: write the sections into the output file with a header
  (title, `Last verified: <date> — commit <sha>`, table of contents).
- Refresh mode: apply the subagent's deltas to the existing file and bump
  the `Last verified` header.
- Present to the user: sections written/changed, discrepancies found,
  open unknowns.

## Phase 4 — Follow-up

- Discrepancies (doc vs code): present them; the user decides whether to
  fix the doc or the code. Do not fix code from this flow.
- Unknowns: offer to re-dispatch `design-documenter` scoped to any of
  them.

Rules:

- The only file this flow writes is the design document (and, on request,
  split section files under `docs/design/`).
- Do not modify AGENTS.md or any source file — flag staleness instead.
- Do not commit the document unless the user explicitly asks.
