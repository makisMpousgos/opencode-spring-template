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
separate opencode process that loads its own `AGENTS.md`, agents, skills, and
guidelines, does the investigation in its own context window, and returns only
the final answer. This keeps **this** session's context small and uses the
target repo's own expertise.

## When to use

- The question is about code that lives in a **different repository** than the
  current one (see `.opencode/repositories.yml` for registered repos).
- You want the answer to reflect the **target repo's own conventions/agents**
  (e.g. its `explainer` or `debugger`), not just raw file grepping.
- You want to keep this session's context window lean by pushing the heavy
  exploration to another process.

Do NOT use this for the **current** repository — use `/explain` or the local
agents for that.

## Registered repositories

Read `.opencode/repositories.yml`. It maps aliases to absolute paths. Use
whatever is actually registered there; do not assume a fixed set.

## How to call the tool

Pass:
- `repo`: the alias (from `.opencode/repositories.yml`) or an absolute path.
- `task`: a **specific, self-contained, read-only** question. Include the
  concrete identifiers (class names, endpoints, events, topics, tables) and the
  expected vs observed behaviour. The target repo has no memory of this
  conversation, so the task must stand on its own.
- `agent` (optional): a read-only agent in the target repo, e.g. `explainer`
  for "how does X work" or `debugger` for "why does X fail".
- `timeoutSeconds` (optional): raise it (e.g. 600) for deep investigations.

Example task:
> "Read-only investigation in the <repo> repo: trace how <Event> is published
> and consumed. Name the publisher class/method, the consumer class/method, the
> topic, and the payload fields. Return file paths and symbols as evidence."

## Interpreting the result

- The tool returns the target repo's final answer, prefixed with
  `[delegate_to_repo: <repo> @ <path>]`.
- Treat it as the target repo's report: it should cite files/symbols. Verify
  anything surprising against the current repo before acting on it.
- If it reports a failure (path not found, opencode error), check the alias in
  `.opencode/repositories.yml` and retry with a corrected `repo` or `task`.

## Notes

- Read-only by design: always frame the task as a read-only investigation.
  The delegated run auto-approves permissions that are not explicitly denied,
  so keep the task scoped to reading/analyzing (no edits).
- One delegation = one focused question. If the answer spans multiple repos,
  delegate to each separately.
- This complements (does not replace) the `code-investigator` agent, which can
  also grep registered repos directly from this instance.
