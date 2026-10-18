// Workflow CRUD + validation. Bodies may be a parsed workflow object or a raw
// YAML string. Every save is schema-validated; the validate endpoint also
// cross-checks each component ref against the discovered agents/commands.

import type { FastifyInstance } from "fastify";
import {
  listWorkflows,
  loadWorkflow,
  saveWorkflow,
  deleteWorkflow,
} from "../store/workflows.ts";
import { parseWorkflow, workflowSchema, type Workflow } from "../schema/workflow.ts";
import { discoverAgents, discoverCommands } from "../discovery.ts";
import { projectDir } from "../config.ts";

async function knownRefs(): Promise<{ agents: Set<string>; commands: Set<string> }> {
  const [agents, commands] = await Promise.all([discoverAgents(projectDir), discoverCommands(projectDir)]);
  return {
    agents: new Set(agents.map((a) => a.name)),
    commands: new Set(commands.map((c) => c.name)),
  };
}

/** Accept either a raw YAML string or a parsed object. Returns a Workflow or null. */
function toWorkflow(body: unknown): Workflow | null {
  if (typeof body === "string") return parseWorkflow(body).workflow ?? null;
  if (body && typeof body === "object") {
    return workflowSchema.safeParse(body).success ? (body as Workflow) : null;
  }
  return null;
}

export async function workflowRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/workflows", async () => listWorkflows());

  app.get("/api/workflows/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const res = loadWorkflow(id);
    if (!res.ok) return reply.code(404).send({ error: res.errors[0] ?? "not found" });
    return res;
  });

  app.post("/api/workflows", async (req, reply) => {
    const wf = toWorkflow(req.body);
    if (!wf) return reply.code(400).send({ error: "invalid workflow body (expected object or YAML string)" });
    const res = saveWorkflow(wf);
    if (!res.ok) return reply.code(400).send({ errors: res.errors });
    return reply.code(201).send({ ok: true, file: res.file, id: wf.id });
  });

  app.put("/api/workflows/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const wf = toWorkflow(req.body);
    if (!wf) return reply.code(400).send({ error: "invalid workflow body (expected object or YAML string)" });
    if (wf.id !== id) return reply.code(400).send({ error: `id mismatch: body id "${wf.id}" != path id "${id}"` });
    const res = saveWorkflow(wf);
    if (!res.ok) return reply.code(400).send({ errors: res.errors });
    return { ok: true, file: res.file };
  });

  app.delete("/api/workflows/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const res = deleteWorkflow(id);
    if (!res.ok) return reply.code(404).send({ error: res.error });
    return { ok: true };
  });

  // Cross-check refs against discovered components + schema validation.
  app.post("/api/workflows/:id/validate", async (req, reply) => {
    const { id } = req.params as { id: string };
    const loaded = loadWorkflow(id);
    const wf = loaded.workflow ?? toWorkflow(req.body);
    if (!wf) return reply.code(400).send({ errors: loaded.errors.length ? loaded.errors : ["invalid workflow"] });

    const { agents, commands } = await knownRefs();
    const unknown: Array<{ stage: string; component: string; ref: string; type: string }> = [];
    for (const stage of wf.stages) {
      for (const c of stage.components) {
        const known = c.type === "agent" ? agents : commands;
        if (!known.has(c.ref)) unknown.push({ stage: stage.id, component: c.id, ref: c.ref, type: c.type });
      }
    }
    return { ok: unknown.length === 0, schemaErrors: loaded.errors, unknownRefs: unknown };
  });
}
