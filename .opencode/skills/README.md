# Skills

A skill is a step-by-step workflow for a **repeated project task**
(e.g. "add a new Flyway migration", "add a new REST resource",
"add a new scheduled job").

The agents discover skills automatically: every flow reads the frontmatter
of all `SKILL.md` files and loads the one that matches the task.

## Anatomy

```
.opencode/skills/<skill-name>/SKILL.md
```

```markdown
---
name: <kebab-case-name>
description: >
  Use this skill when <what the task is>.
  Triggers on: <comma-separated phrases users/agents might say>.
---

# <Skill title>

## When to Use This Skill
- <bullet cases>

## When NOT to Use This Skill
- <bullet cases>

## Inputs
1. <what the agent needs to know before starting>

## Workflow
### Phase 1 — <step>
**Location**: <concrete file/directory paths>
<instructions, code templates, examples>
```

## How to add one

1. Pick a task your team repeats (check git history for patterns).
2. Create `.opencode/skills/<kebab-case-name>/SKILL.md`.
3. Write the `description` with trigger phrases — this is what the agent
   matches against.
4. Write the workflow as numbered phases with **concrete file locations**
   and code templates.
5. Test: ask opencode to do that task and verify it loads the skill.

## Rule of thumb

| Concept | What it is |
|---|---|
| **Guideline** | A constraint/convention (always applies to a task type) |
| **Skill** | A repeatable multi-step task with project-specific locations |
| **Agent** | A role (who does the work) |
| **Command** | A flow (sequence of roles) |
