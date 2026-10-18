// Adapter factory — the workflow engine (Step 4) calls createAdapter() and
// never touches the SDK or CLI directly. The SDK is the default transport
// (see poc-report.md); the CLI is a swappable fallback.

import type { OpenCodeAdapter } from "./types.ts";
import { SdkAdapter } from "./sdk.ts";
import { CliAdapter } from "./cli.ts";

export type { OpenCodeAdapter, StepRequest, StepResult, StepHandle, StepEvent, StepStatus, ComponentInfo, ComponentKind } from "./types.ts";

export type Transport = "sdk" | "cli";

export async function createAdapter(projectDir: string, transport: Transport = "sdk"): Promise<OpenCodeAdapter> {
  if (transport === "cli") return new CliAdapter(projectDir);
  return SdkAdapter.create(projectDir);
}
