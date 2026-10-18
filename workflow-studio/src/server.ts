// Workflow Studio server entry. Local-only: binds to 127.0.0.1 (plan §8).
// Serves the API plus the built frontend (web/dist) when present, with an SPA
// fallback. Step 4 (execution) and the monitoring screen plug into this app.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { host, port, webDistDir } from "./config.ts";
import { componentsRoutes } from "./routes/components.ts";
import { workflowRoutes } from "./routes/workflows.ts";
import { historyRoutes } from "./routes/history.ts";
import { runRoutes } from "./routes/runs.ts";
import { closeDb } from "./store/history.ts";
import { closeAdapter } from "./adapter/manager.ts";

async function main(): Promise<void> {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

  app.get("/api/health", async () => ({ ok: true, service: "opencode-workflow-studio" }));

  await app.register(componentsRoutes);
  await app.register(workflowRoutes);
  await app.register(historyRoutes);
  await app.register(runRoutes);

  const indexHtmlPath = join(webDistDir, "index.html");
  if (existsSync(indexHtmlPath)) {
    const indexHtml = readFileSync(indexHtmlPath, "utf8");
    await app.register(fastifyStatic, { root: webDistDir, index: "index.html" });
    // SPA fallback: non-API, non-asset routes return the app shell.
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.url.startsWith("/assets/")) {
        return reply.code(404).send({ error: "not found" });
      }
      return reply.type("text/html").send(indexHtml);
    });
  } else {
    app.get("/", async () => ({
      service: "opencode-workflow-studio",
      message: "Frontend not built. Run: cd web && npm install && npm run build, then restart.",
      api: "/api/health",
    }));
  }

  app.addHook("onClose", async () => {
    closeDb();
    await closeAdapter();
  });

  try {
    await app.listen({ host, port });
    app.log.info(`Workflow Studio listening on http://${host}:${port}`);
  } catch (e) {
    app.log.error(e);
    process.exit(1);
  }
}

main();
