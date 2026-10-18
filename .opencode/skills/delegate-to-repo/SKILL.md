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
separate opencode process that loads its own `AGENTS.md`, agents, and skills,
does the investigation in its own context window, and returns only the final
answer. This keeps **this** session's context small.

## When to use

- The question is about code in a **different repository** (see
  `.opencode/repositories.yml` for registered repos).
- You want the answer to reflect the **target repo's own conventions/agents**.
- You want to keep this session's context lean.

Do NOT use this for the **current** repository — use `/explain` or the local
agents.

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

Example task:
> "Read-only investigation in the <repo> repo: trace how <Event> is published
> and consumed. Name the publisher class/method, the consumer class/method, the
> topic, and the payload fields. Return file paths and symbols as evidence."

## Safety model (what actually enforces read-only)

- The tool resolves `repo` **only** through the registry by default and
  validates `agent` against the read-only allowlist — it will not delegate to a
  write-capable agent.
- By default the child run gets **no** auto-approve flag, so it is bounded by
  the target repo's own permission config. The word "read-only" in the prompt is
  a convention, not a control.
- `autoApprovePermissions=true` passes the auto-approve flag to the child. Only
  enable it when the target repo's agents are already read-only-scoped, and only
  with explicit user approval.

## Interpreting the result

- On success: the target repo's final answer, prefixed with
  `[delegate_to_repo: <repo> @ <path>]`. Treat it as the target's report — it
  should cite files/symbols. Verify anything surprising before acting.
- On failure the tool says which kind: unresolvable repo, missing path, unknown
  agent, timeout, launch failure, or non-zero exit. For a repo/alias error,
  check `.opencode/repositories.yml` and retry with a corrected `repo`.

## Notes

- One delegation = one focused question. If the answer spans multiple repos,
  delegate to each separately.
- This complements (does not replace) the `code-investigator` agent, which can
  also grep registered repos directly from this instance.
