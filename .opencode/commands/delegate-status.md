---
description: Show which registered repositories (and the current repo) have a running opencode server and on which port
agent: build
---
Show the opencode server status for the repositories: $ARGUMENTS

- If $ARGUMENTS is a repository alias (or an absolute path), call the
  `delegate_status` tool with `repo: <alias>`.
- If $ARGUMENTS is empty, call the `delegate_status` tool with no args.

Present the table the tool returns to the user as-is.

Reading the result:
- 🟢 `running on :<port>` — delegating to that repo will use the fast HTTP path.
- 🟡 `pinned :<port>, not responding` — the repo pins a port but no server answers
  there; open a TUI (opencode) in that repo, then re-check.
- 🔴 `not running` — delegating will start a new server for the repo (one cold
  start, ~10–30s); the server is kept running for reuse afterwards.
- ⚪ `path missing` — the registered path does not exist; fix
  `.opencode/repositories.yml`.

Rules:
- Read-only: this command only reports status, it starts nothing.
