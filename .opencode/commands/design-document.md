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

If no arguments are given: whole project, create mode, `docs/design-document.md`.

## Precondition

- `AGENTS.md` must exist at the repo root. If missing, STOP and follow the
  Bootstrap convention in `AGENTS.md` — do not run the flow, and never
  auto-create it in a read-only flow.
- Load the `project-design-document` skill for the methodology. If the output
  file already exists and mode is not `refresh`: ask the user whether to
  overwrite or switch to refresh mode, and WAIT.

## Phases

1. **Scope** — whole project → split into areas (architecture, data model,
   business flows, workflow & rules, integrations, configuration); specific area
   → single scope. If ambiguous, present the candidates and WAIT for the user to
   pick.
2. **Analysis** — dispatch the `design-documenter` subagent (Task tool), one call
   per area for whole-project runs. Pass: scope + mode (`create` | `refresh`),
   the sections to produce (from the skill), and for refresh the current section
   text + change list (`git log --oneline <last-verified-sha>..HEAD`). Keep the
   analysis inside the subagent (context isolation).
3. **Assembly** — create mode: write the sections into the output file with a
   header (title, `Last verified: <date> — commit <sha>`, table of contents).
   Refresh mode: apply the deltas and bump the `Last verified` header. Present:
   sections written/changed, discrepancies found, open unknowns.
4. **Follow-up** — discrepancies (doc vs code): present them; the user decides
   whether to fix the doc or the code (do not fix code from this flow). Unknowns:
   offer to re-dispatch `design-documenter` scoped to any of them.

Rules: the only file this flow writes is the design document (and, on request,
split section files under `docs/design/`). Do not modify AGENTS.md or any source
file — flag staleness instead. Do not commit the document unless the user
explicitly asks.
