---
name: project-design-document
description: >
  Use this skill when creating or refreshing the project technical design
  document — reverse-engineering architecture, module map, data model,
  business flows, workflow/rules, integrations, and configuration from
  source code. Triggers on: design document, technical design doc,
  document the architecture, project documentation, refresh design doc,
  living document, project overview doc, /design-document.
---

# Project Design Document

This skill defines the methodology for producing and keeping up to date a
technical design document for the project. The document is a **living
artifact**: generated from the code, not written from memory, and
refreshed when the code changes.

## When to Use This Skill

- Creating the design document from scratch (`/design-document`)
- Refreshing an existing document after code changes
  (`/design-document refresh`)
- Documenting a specific module or area (scope-limited run)

## When NOT to Use This Skill

- Explaining a single feature's call chain — use the EXPLAIN flow
  (`explainer` agent) instead
- Writing user-facing, product, or API documentation
- Documenting a change that is not committed yet (work on the working
  tree; document after the change lands)

## Core principles

1. **Code is the source of truth.** AGENTS.md, READMEs, and plans tell you
   where to look; only code, build files, and configuration establish facts.
2. **Evidence over assertion.** Every factual claim in the document carries
   a file (or file:line) reference.
3. **Unknowns are explicit.** What cannot be determined is marked
   `Unknown — needs verification`, never guessed.
4. **Refresh, don't rewrite.** On refresh, verify each section against the
   code and change only what is stale.

## Existing project documentation (hints, not facts)

The repo may contain agent-generated or team documentation worth mining
for decisions and cross-cutting context:

- `.opencode/docs/` — topic overviews
- `.opencode/plans/` — saved implementation plans (decisions, rationale)
- Root-level topic .md files — architecture notes, impact analyses,
  communication guides

Use them to find where to look and to capture *why* decisions were made
(rationale rarely lives in code). Every fact they contain still needs
code verification; stale content is reported as a discrepancy, not
copied.

## Document structure

Default output: `docs/design-document.md` (the orchestrator may split
sections into `docs/design/<section>.md` once the file grows past ~1500
lines, keeping `design-document.md` as the index).

| # | Section | What it covers | Primary evidence |
|---|---|---|---|
| 1 | Overview | Purpose of the system, key numbers (modules, deployables, contexts) | AGENTS.md + root build file |
| 2 | Technical stack | Languages, frameworks, versions, build tooling | build files |
| 3 | Architecture | Deployable units, entry points, security boundaries, request flow | deployable modules, web/security config |
| 4 | Module map | Every module/component: purpose, type, key packages | build files + package structure |
| 5 | Data model | Entities, schema, mapping/inheritance strategy, access layer | persistence layer |
| 6 | Business flows | Main use cases, service layer patterns | service layer |
| 7 | Workflow & rules | Process definitions, rule files, delegates (if any) | workflow/rule definitions |
| 8 | Integrations | External systems, adapters, API calls | integration/external packages |
| 9 | Configuration | Runtime properties, profiles, environment resolution | config directories |
| 10 | Testing | Test layout, conventions, how to run | test directories |

## Workflow

### Phase 1 — Preconditions

- `AGENTS.md` exists and has been read (project overview, module list,
  DOs/DON'Ts).
- For refresh: the existing document is located and its `Last verified`
  header (date + commit SHA) is read.
- Scope decided: whole project, or a specific area (module, layer,
  feature).

### Phase 2 — Analysis (design-documenter subagent)

Dispatch the `design-documenter` subagent (read-only) — one call per
major area for whole-project runs, not one giant call. Pass:

- Scope + mode (`create` | `refresh`)
- The sections to produce (from the table above)
- For refresh: the current section text and the change list
  (`git log --oneline <last-verified-sha>..HEAD`)

### Phase 3 — Assembly (main session)

- Create mode: write the sections into the output file with a header:
  title, `Last verified: <date> — commit <sha>`, table of contents.
- Refresh mode: apply the subagent's deltas and bump the `Last verified`
  header.
- Present to the user: sections written/changed, discrepancies found,
  open unknowns.

### Phase 4 — Follow-up

- Discrepancies (doc vs code) are presented to the user; the user decides
  whether to fix the doc or the code. This flow never fixes code.
- Unknowns can be resolved by re-dispatching `design-documenter` scoped
  to the unknown.

## Refresh mode

1. Read the existing document and its `Last verified` commit.
2. `git log --oneline <last-verified-sha>..HEAD` → the change list.
3. Map changed files to document sections.
4. Re-dispatch `design-documenter` only for affected sections (mode
   `refresh`), passing the old section text.
5. Apply deltas; bump the `Last verified` header.

## Rules

- The document describes the system **as the code is now**, not as it was
  designed to be.
- No secrets, credentials, or environment-specific values (hostnames,
  local paths) in the document.
- Keep it navigable: table of contents at the top, one H2 per section.
- ASCII diagrams only — no mermaid or image dependencies.
- Do not modify AGENTS.md from this flow — flag stale AGENTS.md content
  as a discrepancy instead.

## Verification checklist

- [ ] Every section has at least one file reference
- [ ] Every `Unknown — needs verification` item has a resolution hint
- [ ] `Last verified` header updated with date + commit
- [ ] Table of contents matches the sections
- [ ] All doc/code conflicts found are listed (discrepancies section)
- [ ] Refresh run: only affected sections changed

## Anti-patterns

- ❌ Writing the document from memory or from AGENTS.md alone — verify
  against code
- ❌ Copying doc text into the design document without checking the code
- ❌ Guessing at behavior that is not evident from the code
- ❌ One giant subagent call for the whole project — split by area
- ❌ Rewriting unchanged sections on refresh
- ❌ Storing environment-specific values (hostnames, credentials, paths)
