---
name: feature-repository-discovery
description: >
  Use when analyzing a feature, Jira requirement, or change request to identify
  which current and registered microservice repositories are involved before
  planning or implementation. Triggers on: discover repositories for a feature,
  identify affected repositories, repository impact analysis, which microservices
  are involved, map requirements to repositories, cross-repository feature scope.
---

# Feature Repository Discovery

Map a feature requirement to the smallest evidence-based set of repositories
involved, using `.opencode/repositories.yml` as the catalogue and the
`delegate_to_repo` tool to investigate candidates in their own OpenCode
instances.

## When to Use This Skill

- A feature requirement may span multiple microservices or repositories.
- Repository ownership is unclear from the requirement.
- A feature needs a repository impact map before `/feature` or `/task`.
- A Jira story or acceptance criteria need to be mapped to code ownership.

## When NOT to Use This Skill

- The user already names the exact repository and asks a narrow code question.
- The task is implementation planning inside a known single repository.
- The user asks to implement a feature rather than discover its repository scope.
- The question is an existing-behaviour investigation better handled by
  `/code-investigate` or `/explain`.

## Inputs

1. Full feature requirements, preferably including acceptance criteria.
   (If the requirement lives in Jira, paste the ticket text — the discovery
   agent cannot fetch Jira itself.)
2. Current working repository.
3. `.opencode/repositories.yml`, containing registered external repositories.

If requirements are absent, ask for them. Do not fabricate missing business
rules or acceptance criteria.

## How to Run It

Dispatch the `repository-discovery` agent (via the Task tool) with the full
feature requirement as the prompt. The agent owns the complete workflow,
evidence rules, classification, report format, and quality gate — do not
re-implement them here.

- The agent is strictly read-only.
- It will ask for your approval before each delegation to another repository;
  a rejected delegation is recorded as an investigation gap, not as proof the
  repository is uninvolved.
- It returns a **Feature Repository Discovery Report** ending in a compact
  handoff summary you can feed to `planner` / `/feature`.

## Guardrails

- Read-only throughout discovery.
- Only the current repository and aliases registered in
  `.opencode/repositories.yml` are in scope.
- Do not assume registry descriptions are authoritative.
- Do not start implementation or silently transition into `/feature`.
