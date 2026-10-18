// GET /api/components — the palette of agents + commands available to build
// workflows from. Uses file-based discovery directly (transport-agnostic), so
// it does not need a live OpenCode server.

import type { FastifyInstance } from "fastify";
import { discoverAgents, discoverCommands } from "../discovery.ts";
import { projectDir } from "../config.ts";
import type { ComponentInfo } from "../adapter/types.ts";

export async function componentsRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/components", async (req, reply) => {
    try {
      const agents = await discoverAgents(projectDir);
      const commands = await discoverCommands(projectDir);
      const withWarnings: Array<ComponentInfo & { warnings: string[] }> = [
        ...agents,
        ...commands,
      ].map((c) => ({ ...c, warnings: c.warnings ?? [] }));
      return {
        agents,
        commands,
        warnings: withWarnings.filter((c) => c.warnings.length > 0),
      };
    } catch (e) {
      req.log.error(e);
      return reply.code(500).send({ error: (e as Error).message });
    }
  });
}
