---
description: Fetch and extract the structured details of a specific Jira issue (read-only)
agent: jira-fetcher
---
Fetch and extract the details of Jira issue: $ARGUMENTS

$ARGUMENTS must be a Jira issue key (e.g. `EUIPOBO-37735`). If the argument is
empty or malformed, ask the user for a valid Jira key and stop.

## Task

Run the jira-fetcher flow and present the resulting evidence package to the user:
identity, full description, acceptance criteria, linked keys, comments, extracted
identifiers, verbatim error messages, service/component names, and environment
mentions.

Rules: read-only — do not modify anything, do not query logs, do not search
similar issues, do not store anything.
