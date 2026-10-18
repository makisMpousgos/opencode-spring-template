// Thin API client. Uses relative /api URLs: the Vite dev server proxies them
// to the Fastify backend, and in production the backend serves the frontend
// from the same origin.

import type { ComponentInfo, WorkflowDraft, WorkflowMeta } from "./types.ts";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { "content-type": "application/json" }, ...init });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const b = body as { error?: string; errors?: string[] } | null;
    const msg = b?.error ?? (b?.errors?.length ? b.errors.join(", ") : undefined) ?? `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return body as T;
}

export interface ComponentsResponse {
  agents: ComponentInfo[];
  commands: ComponentInfo[];
  warnings: ComponentInfo[];
}

export interface LoadResult {
  ok: boolean;
  workflow?: WorkflowDraft;
  errors: string[];
  raw?: string;
  file?: string;
}

export interface ValidateResult {
  ok: boolean;
  schemaErrors: string[];
  unknownRefs: Array<{ stage: string; component: string; ref: string; type: string }>;
}

export interface RunEvent {
  type: "run" | "step" | "log" | "permission" | "done";
  runId: string;
  stepId?: string;
  componentId?: string;
  stageId?: string;
  status?: string;
  message?: string;
  permissionId?: string;
  output?: string;
  error?: string;
}

export interface StepState {
  id: string;
  stage_id: string;
  component_id: string;
  component_ref: string;
  kind: string;
  status: string;
  input: string | null;
  output: string | null;
  error: string | null;
  duration_ms: number | null;
}

export interface RunState {
  run: {
    id: string;
    workflow_id: string;
    workflow_name: string;
    schema_version: number;
    status: string;
    started_at: number;
    finished_at: number | null;
    error: string | null;
  };
  steps: StepState[];
  active: boolean;
}

export const api = {
  components: () => req<ComponentsResponse>("/api/components"),
  listWorkflows: () => req<WorkflowMeta[]>("/api/workflows"),
  loadWorkflow: (id: string) => req<LoadResult>(`/api/workflows/${encodeURIComponent(id)}`),
  createWorkflow: (wf: WorkflowDraft) =>
    req<{ ok: boolean; file?: string }>(`/api/workflows`, { method: "POST", body: JSON.stringify(wf) }),
  updateWorkflow: (id: string, wf: WorkflowDraft) =>
    req<{ ok: boolean; file?: string }>(`/api/workflows/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(wf) }),
  deleteWorkflow: (id: string) =>
    req<{ ok: boolean }>(`/api/workflows/${encodeURIComponent(id)}`, { method: "DELETE" }),
  validate: (id: string) =>
    req<ValidateResult>(`/api/workflows/${encodeURIComponent(id)}/validate`, { method: "POST", body: "{}" }),
  startRun: (workflowId: string, prompt?: string) =>
    req<{ runId: string }>(`/api/workflows/${encodeURIComponent(workflowId)}/run`, {
      method: "POST",
      body: JSON.stringify({ prompt: prompt ?? "" }),
    }),
  getRun: (runId: string) => req<RunState>(`/api/runs/${encodeURIComponent(runId)}`),
  cancelRun: (runId: string) => req<{ ok: boolean }>(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST", body: "{}" }),
  respondPermission: (runId: string, permissionId: string, response: "once" | "always" | "reject") =>
    req<{ ok: boolean }>(`/api/runs/${encodeURIComponent(runId)}/permissions/${encodeURIComponent(permissionId)}`, {
      method: "POST",
      body: JSON.stringify({ response }),
    }),
};

/** Open the live SSE stream for a run. Returns an unsubscribe function. */
export function openRunEvents(runId: string, onEvent: (e: RunEvent) => void): () => void {
  const es = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`);
  es.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data) as RunEvent;
      onEvent(data);
      if (data.type === "done") es.close();
    } catch {
      /* ignore malformed frame */
    }
  };
  es.onerror = () => {
    // A clean end (run finished) closes the stream; EventSource would otherwise
    // retry. We rely on the "done" event to close; if the socket dies mid-run the
    // browser auto-reconnects and re-subscribes.
  };
  return () => es.close();
}
