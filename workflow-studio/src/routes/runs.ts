// Run routes — start a workflow run, stream its live status (SSE), cancel it,
// and answer permission prompts. The engine (src/engine/runs.ts) does the work;
// these routes are the HTTP surface.

import type { FastifyInstance } from "fastify";
import { loadWorkflow } from "../store/workflows.ts";
import { discoverAgents, discoverCommands } from "../discovery.ts";
import { projectDir } from "../config.ts";
import { getAdapter } from "../adapter/manager.ts";
import { startRun, cancelRun, getActiveRun, subscribe } from "../engine/runs.ts";
import { getRun, listRuns } from "../store/history.ts";
import type { Workflow } from "../schema/workflow.ts";

async function unknownRefs(wf: Workflow): Promise<string[]> {
  const [agents, commands] = await Promise.all([discoverAgents(projectDir), discoverCommands(projectDir)]);
  const a = new Set(agents.map((x) => x.name));
  const c = new Set(commands.map((x) => x.name));
  const bad: string[] = [];
  for (const stage of wf.stages) {
    for (const comp of stage.components) {
      const known = comp.type === "agent" ? a : c;
      if (!known.has(comp.ref)) bad.push(`${comp.type} "${comp.ref}"`);
    }
  }
  return bad;
}

export async function runRoutes(app: FastifyInstance): Promise<void> {
  // Start a run. Validates the workflow (schema + refs) before launching.
  app.post("/api/workflows/:id/run", async (req, reply) => {
    const { id } = req.params as { id: string };
    const loaded = loadWorkflow(id);
    if (!loaded.ok || !loaded.workflow) {
      return reply.code(400).send({ error: loaded.errors[0] ?? "invalid workflow" });
    }
    const bad = await unknownRefs(loaded.workflow);
    if (bad.length > 0) {
      return reply.code(400).send({ error: `unknown components: ${bad.join(", ")}` });
    }
    const adapter = await getAdapter();
    const body = (req.body ?? {}) as { prompt?: string };
    const { runId } = startRun(adapter, loaded.workflow, projectDir, body.prompt);
    return reply.code(202).send({ runId });
  });

  // Current run state (history + whether it is still active in memory).
  app.get("/api/runs", async (req) => {
    const limit = Number((req.query as { limit?: string })?.limit ?? 50);
    return listRuns(Number.isFinite(limit) ? limit : 50);
  });

  app.get("/api/runs/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const hist = getRun(id);
    if (!hist) return reply.code(404).send({ error: `run "${id}" not found` });
    return { ...hist, active: getActiveRun(id) !== undefined };
  });

  // Live status stream (Server-Sent Events).
  app.get("/api/runs/:id/events", (req, reply) => {
    const { id } = req.params as { id: string };
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    const send = (e: unknown) => raw.write(`data: ${JSON.stringify(e)}\n\n`);

    const run = getActiveRun(id);
    if (!run) {
      // Already finished (or unknown): replay final state from history, then close.
      const hist = getRun(id);
      if (!hist) {
        send({ type: "done", runId: id, status: "failure", error: "run not found" });
        raw.end();
        return;
      }
      send({ type: "run", runId: id, status: hist.run.status });
      for (const s of hist.steps) {
        send({ type: "step", runId: id, stepId: s.id, componentId: s.component_id, stageId: s.stage_id, status: s.status });
      }
      send({ type: "done", runId: id, status: hist.run.status, error: hist.run.error ?? undefined });
      raw.end();
      return;
    }

    send({ type: "run", runId: id, status: "running" });
    const unsubscribe = subscribe(id, (e) => {
      send(e);
      if (e.type === "done") {
        unsubscribe();
        raw.end();
      }
    });
    req.raw.on("close", () => unsubscribe());
  });

  // Cancel an active run.
  app.post("/api/runs/:id/cancel", async (req, reply) => {
    const { id } = req.params as { id: string };
    const ok = cancelRun(id);
    if (!ok) return reply.code(409).send({ error: "run is not active" });
    return { ok: true };
  });

  // Answer a permission prompt for the active step (SDK transport).
  app.post("/api/runs/:id/permissions/:permissionId", async (req, reply) => {
    const { id, permissionId } = req.params as { id: string; permissionId: string };
    const run = getActiveRun(id);
    if (!run) return reply.code(404).send({ error: "run not active" });
    if (!run.handle) return reply.code(409).send({ error: "no active step to answer" });
    const body = (req.body ?? {}) as { response?: string };
    const response = body.response === "always" || body.response === "reject" ? body.response : "once";
    await run.handle.respondPermission(permissionId, response);
    return { ok: true };
  });
}
