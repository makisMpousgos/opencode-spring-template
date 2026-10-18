// Zod schema for workflow YAML files (plan §7). Strictly validated before
// every run. The shape mirrors the plan's example:
//
//   schemaVersion: 1
//   id: java-feature
//   name: Java Feature
//   stages:
//     - id: planning
//       name: Planning
//       mode: sequential
//       components:
//         - id: plan
//           type: agent
//           ref: planner
//     - id: implementation
//       components:
//         - id: implement
//           type: agent
//           ref: developer
//           inputs:
//             - name: plan
//               from: plan
//               output: output

import { z } from "zod";
import { parse as parseYaml } from "yaml";

const kebab = z
  .string()
  .min(1)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be kebab-case (a-z, 0-9, single hyphens)");

export const inputSchema = z.object({
  /** Name the value is bound to in this component's prompt. */
  name: z.string().min(1),
  /** Id of the component whose output feeds this input. */
  from: kebab,
  /** Which output of that component to use. MVP: "output" (final text). */
  output: z.literal("output"),
});

export const componentSchema = z.object({
  id: kebab,
  type: z.enum(["agent", "command"]),
  /** Agent name (type=agent) or command name (type=command). */
  ref: z.string().min(1),
  /** Optional literal prompt/argument text (agent) or command argument. */
  prompt: z.string().optional(),
  /** Optional per-step timeout override (ms). */
  timeoutMs: z.number().int().positive().optional(),
  inputs: z.array(inputSchema).default([]),
});

export const stageSchema = z.object({
  id: kebab,
  name: z.string().min(1),
  mode: z.enum(["sequential", "parallel"]).default("sequential"),
  components: z.array(componentSchema).min(1),
});

export const workflowSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: kebab,
    name: z.string().min(1),
    description: z.string().optional(),
    stages: z.array(stageSchema).min(1),
  })
  .superRefine((wf, ctx) => {
    // Unique component ids across the whole workflow (inputs reference them).
    const ids = new Set<string>();
    for (const stage of wf.stages) {
      for (const c of stage.components) {
        if (ids.has(c.id)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stages"], message: `duplicate component id "${c.id}"` });
        }
        ids.add(c.id);
      }
    }
    // Unique stage ids.
    const stageIds = new Set<string>();
    for (const s of wf.stages) {
      if (stageIds.has(s.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stages"], message: `duplicate stage id "${s.id}"` });
      }
      stageIds.add(s.id);
    }
    // Every input "from" must reference an existing component id.
    for (const stage of wf.stages) {
      for (const c of stage.components) {
        for (const inp of c.inputs) {
          if (!ids.has(inp.from)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["stages"],
              message: `component "${c.id}" input "${inp.name}" references unknown component "${inp.from}"`,
            });
          }
        }
      }
    }
  });

export type Workflow = z.infer<typeof workflowSchema>;
export type Stage = z.infer<typeof stageSchema>;
export type Component = z.infer<typeof componentSchema>;
export type WorkflowInput = z.infer<typeof inputSchema>;

export interface ParseResult {
  ok: boolean;
  workflow?: Workflow;
  errors: string[];
}

/** Parse a YAML string into a validated Workflow. Never throws. */
export function parseWorkflow(yamlText: string): ParseResult {
  let data: unknown;
  try {
    data = parseYaml(yamlText);
  } catch (e) {
    return { ok: false, errors: [`YAML parse error: ${(e as Error).message}`] };
  }
  const res = workflowSchema.safeParse(data);
  if (!res.success) {
    return {
      ok: false,
      errors: res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  return { ok: true, workflow: res.data, errors: [] };
}
