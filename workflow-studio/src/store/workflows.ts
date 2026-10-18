// YAML workflow store. Workflows live in <project>/.opencode/workflows/<id>.yaml
// (plan §7). The id in the file must match the filename base.

import { mkdirSync, readdirSync, readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { join, resolve, relative, sep } from "node:path";
import { stringify } from "yaml";
import { workflowsDir } from "../config.ts";
import { parseWorkflow, type Workflow, type ParseResult } from "../schema/workflow.ts";

// Workflow ids are kebab-case (enforced by the schema). We re-check here so a
// raw id arriving from a URL path can never be used to read/delete a file
// outside .opencode/workflows/ (plan §9: rigorously sanitize path inputs).
const SAFE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function ensureDir(): void {
  if (!existsSync(workflowsDir)) mkdirSync(workflowsDir, { recursive: true });
}

/** Resolve a workflow id to a file path guaranteed to stay inside workflowsDir.
 *  Returns null for any id that is not a safe kebab-case id or that would
 *  escape the directory (path traversal). */
export function resolveWorkflowPath(id: string): string | null {
  if (typeof id !== "string" || !SAFE_ID.test(id)) return null;
  const p = resolve(workflowsDir, `${id}.yaml`);
  const rel = relative(workflowsDir, p);
  if (rel === "" || rel.startsWith("..") || rel.includes(`..${sep}`) || rel.includes(sep)) return null;
  return p;
}

export interface WorkflowMeta {
  id: string;
  name: string;
  description?: string;
  file: string;
  stageCount: number;
  componentCount: number;
}

export function listWorkflows(): WorkflowMeta[] {
  ensureDir();
  const metas: WorkflowMeta[] = [];
  for (const f of readdirSync(workflowsDir).filter((f) => f.endsWith(".yaml")).sort()) {
    const id = f.replace(/\.yaml$/, "");
    try {
      const raw = readFileSync(join(workflowsDir, f), "utf8");
      const { workflow } = parseWorkflow(raw);
      if (!workflow) continue;
      metas.push({
        id: workflow.id,
        name: workflow.name,
        description: workflow.description,
        file: f,
        stageCount: workflow.stages.length,
        componentCount: workflow.stages.reduce((n, s) => n + s.components.length, 0),
      });
    } catch {
      /* skip unreadable files */
    }
  }
  return metas;
}

export interface LoadResult extends ParseResult {
  file?: string;
  raw?: string;
}

export function loadWorkflow(id: string): LoadResult {
  const p = resolveWorkflowPath(id);
  if (!p || !existsSync(p)) return { ok: false, errors: [`workflow "${id}" not found`] };
  const raw = readFileSync(p, "utf8");
  const res = parseWorkflow(raw);
  return { ...res, file: `${id}.yaml`, raw };
}

export interface SaveResult {
  ok: boolean;
  errors: string[];
  file?: string;
}

/** Validate then persist. Refuses to save if the id/filename mismatch. */
export function saveWorkflow(workflow: Workflow): SaveResult {
  const check = workflowSchemaCheck(workflow);
  if (!check.ok) return check;
  const p = resolveWorkflowPath(workflow.id);
  if (!p) return { ok: false, errors: [`invalid workflow id "${workflow.id}"`] };
  ensureDir();
  writeFileSync(p, stringify(workflow, { lineWidth: 0 }), "utf8");
  return { ok: true, errors: [], file: `${workflow.id}.yaml` };
}

// Re-validate through the schema (catches programmatic construction errors).
import { workflowSchema } from "../schema/workflow.ts";
function workflowSchemaCheck(wf: Workflow): SaveResult {
  const res = workflowSchema.safeParse(wf);
  if (!res.success) {
    return { ok: false, errors: res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  }
  return { ok: true, errors: [] };
}

export function deleteWorkflow(id: string): { ok: boolean; error?: string } {
  const p = resolveWorkflowPath(id);
  if (!p) return { ok: false, error: `invalid workflow id "${id}"` };
  if (!existsSync(p)) return { ok: false, error: `workflow "${id}" not found` };
  unlinkSync(p);
  return { ok: true };
}
