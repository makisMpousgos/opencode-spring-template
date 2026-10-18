// Execution engine — runs a workflow's stages/components strictly sequentially,
// passes outputs between steps, halts on failure/timeout/missing-output, and
// supports cancellation. It writes runs/steps to the history store and emits
// live events to subscribers (SSE). The engine talks only to the OpenCodeAdapter.

import type { OpenCodeAdapter, StepHandle, StepEvent, StepStatus } from "../adapter/types.ts";
import type { Workflow } from "../schema/workflow.ts";
import { createRun, finishRun, createStep, finishStep } from "../store/history.ts";

export type RunStatus = "running" | "success" | "failure" | "timeout" | "cancelled";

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

export interface ActiveRun {
  runId: string;
  workflowId: string;
  status: RunStatus;
  cancelled: boolean;
  handle: StepHandle | null;
  listeners: Set<(e: RunEvent) => void>;
}

const activeRuns = new Map<string, ActiveRun>();

export function getActiveRun(runId: string): ActiveRun | undefined {
  return activeRuns.get(runId);
}

export function subscribe(runId: string, listener: (e: RunEvent) => void): () => void {
  const run = activeRuns.get(runId);
  if (run) run.listeners.add(listener);
  return () => {
    run?.listeners.delete(listener);
  };
}

function emit(run: ActiveRun, e: Omit<RunEvent, "runId">): void {
  const evt: RunEvent = { ...e, runId: run.runId };
  for (const l of run.listeners) {
    try {
      l(evt);
    } catch {
      /* listener error must not break the run */
    }
  }
}

export interface StartResult {
  runId: string;
  done: Promise<RunStatus>;
}

export function startRun(
  adapter: OpenCodeAdapter,
  workflow: Workflow,
  directory: string,
  initialPrompt?: string,
): StartResult {
  const runId = createRun(workflow.id, workflow.name, workflow.schemaVersion);
  const run: ActiveRun = {
    runId,
    workflowId: workflow.id,
    status: "running",
    cancelled: false,
    handle: null,
    listeners: new Set(),
  };
  activeRuns.set(runId, run);
  emit(run, { type: "run", status: "running" });

  const done = execute(adapter, workflow, directory, run, initialPrompt)
    .then((status) => {
      cleanup(run);
      return status;
    })
    .catch((e) => {
      const msg = (e as Error).message;
      finishRun(runId, "failure", msg);
      emit(run, { type: "done", status: "failure", error: msg });
      cleanup(run);
      return "failure" as RunStatus;
    });

  return { runId, done };
}

export function cancelRun(runId: string): boolean {
  const run = activeRuns.get(runId);
  if (!run || run.status !== "running") return false;
  run.cancelled = true;
  if (run.handle) void run.handle.cancel();
  return true;
}

function cleanup(run: ActiveRun): void {
  activeRuns.delete(run.runId);
}

function isFirstComponent(workflow: Workflow, stageId: string, componentId: string): boolean {
  const first = workflow.stages[0];
  return !!first && first.id === stageId && first.components[0]?.id === componentId;
}

async function execute(
  adapter: OpenCodeAdapter,
  workflow: Workflow,
  directory: string,
  run: ActiveRun,
  initialPrompt?: string,
): Promise<RunStatus> {
  const outputs = new Map<string, string>();

  outer: for (const stage of workflow.stages) {
    for (const comp of stage.components) {
      if (run.cancelled) break outer;

      // Build the prompt: base prompt + injected inputs from prior steps.
      let prompt = comp.prompt ?? "";
      if (isFirstComponent(workflow, stage.id, comp.id) && initialPrompt) {
        prompt = prompt ? `${prompt}\n\n## Task\n${initialPrompt}` : initialPrompt;
      }
      if (comp.inputs.length > 0) {
        const sections: string[] = [];
        for (const inp of comp.inputs) {
          const out = outputs.get(inp.from);
          if (out === undefined) {
            const err = `missing output for input "${inp.name}" (from "${inp.from}")`;
            finishRun(run.runId, "failure", err);
            emit(run, { type: "done", status: "failure", error: err });
            return "failure";
          }
          sections.push(`### ${inp.name}\n${out}`);
        }
        prompt = prompt ? `${prompt}\n\n## Inputs\n${sections.join("\n\n")}` : `## Inputs\n${sections.join("\n\n")}`;
      }

      const stepId = createStep(run.runId, stage.id, comp.id, comp.ref, comp.type, prompt);
      emit(run, { type: "step", stepId, componentId: comp.id, stageId: stage.id, status: "running" });

      const handle = adapter.runStep({
        kind: comp.type,
        ref: comp.ref,
        input: prompt,
        timeoutMs: comp.timeoutMs ?? 300000,
        directory,
        onEvent: (e: StepEvent) => {
          if (e.type === "permission") {
            emit(run, {
              type: "permission",
              stepId,
              componentId: comp.id,
              stageId: stage.id,
              status: "attention",
              permissionId: e.permissionId,
              message: e.permissionTitle,
            });
          } else if (e.type === "log" && e.message) {
            emit(run, { type: "log", stepId, componentId: comp.id, message: e.message });
          }
        },
      });
      run.handle = handle;

      const result = await handle.promise;
      run.handle = null;

      if (run.cancelled) {
        finishStep(stepId, result.status, result.output, result.error);
        finishRun(run.runId, "cancelled", "cancelled by user");
        emit(run, { type: "step", stepId, componentId: comp.id, stageId: stage.id, status: "cancelled" });
        emit(run, { type: "done", status: "cancelled" });
        return "cancelled";
      }

      if (result.status === "success") {
        outputs.set(comp.id, result.output);
        finishStep(stepId, "success", result.output);
        emit(run, { type: "step", stepId, componentId: comp.id, stageId: stage.id, status: "success", output: result.output });
      } else {
        const status: RunStatus = result.status === "timeout" ? "timeout" : "failure";
        finishStep(stepId, result.status, result.output, result.error);
        finishRun(run.runId, status, result.error);
        emit(run, { type: "step", stepId, componentId: comp.id, stageId: stage.id, status: result.status, output: result.output, error: result.error });
        emit(run, { type: "done", status, error: result.error });
        return status;
      }
    }
  }

  if (run.cancelled) {
    finishRun(run.runId, "cancelled", "cancelled by user");
    emit(run, { type: "done", status: "cancelled" });
    return "cancelled";
  }

  finishRun(run.runId, "success");
  emit(run, { type: "done", status: "success" });
  return "success";
}
