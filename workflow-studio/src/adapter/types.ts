// OpenCodeAdapter — the single decoupling point between the workflow engine
// and the transport (SDK or CLI). The engine talks ONLY to this interface;
// swapping SDK <-> CLI never touches the engine. (Proven in the PoC.)

export type ComponentKind = "agent" | "command";

export interface ComponentInfo {
  kind: ComponentKind;
  name: string;
  description?: string;
  /** For commands: the agent that runs under the hood (avoid duplicate execution). */
  agent?: string;
  /** True when the component is allowed to modify files (drives the pre-run warning). */
  canEdit?: boolean;
  builtIn?: boolean;
  /** Source file the metadata was parsed from (for warnings on missing metadata). */
  sourceFile?: string;
  /** Fields that were expected but missing (surfaced as warnings, never guessed). */
  warnings?: string[];
}

export type StepStatus =
  | "pending"
  | "running"
  | "attention" // blocked waiting for a permission/approval the user must answer
  | "success"
  | "failure"
  | "timeout"
  | "cancelled";

export interface StepEvent {
  type: "status" | "permission" | "log" | "error" | "done";
  status?: StepStatus;
  permissionId?: string;
  permissionTitle?: string;
  message?: string;
}

export interface StepRequest {
  kind: ComponentKind;
  /** Agent name (kind=agent) or command name (kind=command). */
  ref: string;
  /** Prompt text for an agent, or the argument string for a command. */
  input: string;
  timeoutMs: number;
  /** Project directory to run in. */
  directory: string;
  onEvent?: (e: StepEvent) => void;
}

export interface StepResult {
  status: StepStatus;
  /** Final text output (empty string when there is none). Never fabricated. */
  output: string;
  error?: string;
  durationMs: number;
  exitCode?: number;
  /** True when the step stopped because it is waiting on an approval. */
  permissionPending?: boolean;
}

export interface StepHandle {
  readonly id: string;
  readonly promise: Promise<StepResult>;
  /** Abort the running step (kills the process tree / aborts the session). */
  cancel(): Promise<void>;
  /** Answer a pending permission request surfaced via a "permission" event. */
  respondPermission(
    permissionId: string,
    response: "once" | "always" | "reject",
  ): Promise<void>;
}

export interface OpenCodeAdapter {
  readonly transport: "sdk" | "cli";
  listAgents(): Promise<ComponentInfo[]>;
  listCommands(): Promise<ComponentInfo[]>;
  runStep(req: StepRequest): StepHandle;
  close(): Promise<void>;
}
