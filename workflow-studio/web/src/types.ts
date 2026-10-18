// Shared types for the frontend. Mirrors the backend shapes (see src/schema
// and src/adapter/types.ts in the parent project).

export type ComponentKind = "agent" | "command";

export interface ComponentInfo {
  kind: ComponentKind;
  name: string;
  description?: string;
  /** For commands: the agent that runs under the hood. */
  agent?: string;
  canEdit?: boolean;
  builtIn?: boolean;
  sourceFile?: string;
  warnings?: string[];
}

export interface WorkflowMeta {
  id: string;
  name: string;
  description?: string;
  file: string;
  stageCount: number;
  componentCount: number;
}

export interface WorkflowInput {
  name: string;
  from: string;
  output: "output";
}

export interface ComponentDraft {
  id: string;
  type: ComponentKind;
  ref: string;
  prompt?: string;
  timeoutMs?: number;
  inputs: WorkflowInput[];
}

export interface StageDraft {
  id: string;
  name: string;
  mode: "sequential" | "parallel";
  components: ComponentDraft[];
}

export interface WorkflowDraft {
  schemaVersion: 1;
  id: string;
  name: string;
  description?: string;
  stages: StageDraft[];
}

export type Selection =
  | { kind: "workflow" }
  | { kind: "stage"; stageId: string }
  | { kind: "component"; stageId: string; componentId: string }
  | null;
