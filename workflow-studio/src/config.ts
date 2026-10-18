// Central paths and server config. The app is a local-only tool: it binds to
// 127.0.0.1 and never exposes to the network by default (plan §8).

import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)); // workflow-studio/src

/** The OpenCode project this dashboard drives (the repo root). */
export const projectDir = resolve(here, "..", "..");
/** Workflows are saved as YAML inside the project, per plan §7. */
export const workflowsDir = resolve(projectDir, ".opencode", "workflows");
/** App-local data (SQLite history), kept out of the project tree. */
export const dataDir = resolve(here, "..", "data");
export const historyDbPath = resolve(dataDir, "history.db");
/** Built frontend (produced by `cd web && npm run build`). Served by the API. */
export const webDistDir = resolve(here, "..", "web", "dist");

export const host = "127.0.0.1";
export const port = Number(process.env.WORKFLOW_STUDIO_PORT ?? 4173);
