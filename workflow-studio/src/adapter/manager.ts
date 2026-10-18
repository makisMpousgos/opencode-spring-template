// Lazy adapter singleton. Creating the SDK adapter spawns an `opencode serve`
// process; we create it once on first use and reuse it across runs (each run
// creates its own session). Closed on server shutdown.

import { createAdapter, type OpenCodeAdapter, type Transport } from "./index.ts";
import { projectDir } from "../config.ts";

let cached: OpenCodeAdapter | null = null;

export async function getAdapter(transport: Transport = "sdk"): Promise<OpenCodeAdapter> {
  if (!cached) {
    cached = await createAdapter(projectDir, transport);
  }
  return cached;
}

export async function closeAdapter(): Promise<void> {
  if (cached) {
    await cached.close();
    cached = null;
  }
}
