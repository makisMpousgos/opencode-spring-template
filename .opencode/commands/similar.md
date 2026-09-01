---
description: Check whether a problem has been seen before — search Jira and AgentMemory for similar issues
agent: build
---
Check for similar known issues for: $ARGUMENTS

$ARGUMENTS can be a Jira issue key, an error message, an exception
name, or a free-text description of the problem.

If the argument is empty, ask the user what to check and stop.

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

## Phase 1 — Search AgentMemory

Use the AgentMemory tools (smart search + recall) with the strongest
terms: issue key, exception name, error-message fragments, component
names.

## Phase 2 — Search Jira

Use the Jira MCP search (JQL) with the strongest terms. Include
resolved/closed issues (past incidents) as well as open ones. ORDER BY
updated DESC, limit ~10.

## Phase 3 — Report

### 1. Jira matches
<key, summary, status, updated, one-line relevance — or "none">

### 2. Memory matches
<what was learned previously, when — or "none">

### 3. Verdict
"Known problem — see <refs>" or "No match found"

### 4. If a match exists
<summary of the previous root cause / resolution>

Rules: read-only — do not modify files, do not store anything.
