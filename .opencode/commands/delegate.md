---
description: Delegate a read-only code question to another repository's own opencode instance (keeps this session's context small)
agent: build
---
Delegate this read-only question to another repository's opencode instance: $ARGUMENTS

Argument format: `<repo> <question>` (or `<repo> --agent <agent> <question>`,
optionally with `--require-running`)

- `<repo>` is an alias from `.opencode/repositories.yml` (or an absolute path).
- `<question>` is a specific, self-contained, read-only investigation question.
  The target repo has no memory of this conversation, so include the concrete
  identifiers (classes, endpoints, events, topics, tables) and the expected vs
  observed behaviour.

Examples:
- `/delegate designs how is <Event> published and consumed`
- `/delegate shared --agent explainer what validates the shared DTO contract`

## Steps

1. If the argument is empty, ask the user which repository and what to
   investigate, then stop.
2. Read `.opencode/repositories.yml`. If `<repo>` is not a registered alias and
   is not an absolute path, report the available aliases and WAIT for the user
   to correct it.
3. Call the `delegate_to_repo` tool with:
    - `repo`: the alias or path.
    - `task`: the question, framed as a read-only investigation.
    - `agent`: only if `--agent <name>` was given.
    - `requireRunning`: `true` only if `--require-running` was given (refuse to
      delegate when no opencode instance is running in the target repo).
4. Present the tool's returned answer to the user as-is (it is the target
   repo's report, prefixed with `[delegate_to_repo: <repo> @ <path>]`).
5. If the tool reports a failure (path not found, opencode error), show the
   error and ask the user how to proceed.

Rules:
- Read-only: do not modify any repository.
- Only delegate to repositories registered in `.opencode/repositories.yml` (or
  an explicit absolute path the user provided).
- For the CURRENT repository, do not delegate — use `/explain` or the local
  agents instead.
- For a narrow symbol/contract lookup, prefer `/code-investigate` (direct grep)
  over delegating — it is faster.
