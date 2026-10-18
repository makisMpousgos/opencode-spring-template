// Execution history (read + delete). Step 4's execution engine writes runs
// and steps; Step 2 exposes the read API for the History screen.

import type { FastifyInstance } from "fastify";
import { listRuns, getRun, deleteRun } from "../store/history.ts";

export async function historyRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/history", async (req) => {
    const limit = Number((req.query as { limit?: string })?.limit ?? 50);
    return listRuns(Number.isFinite(limit) ? limit : 50);
  });

  app.get("/api/history/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const res = getRun(id);
    if (!res) return reply.code(404).send({ error: `run "${id}" not found` });
    return res;
  });

  app.delete("/api/history/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const res = getRun(id);
    if (!res) return reply.code(404).send({ error: `run "${id}" not found` });
    deleteRun(id);
    return { ok: true };
  });
}
