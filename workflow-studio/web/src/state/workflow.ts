// Workflow draft state + reducer. The editor mutates an in-memory draft; the
// user explicitly saves it to YAML. All id generation happens here (pure).

import type { ComponentDraft, StageDraft, WorkflowDraft } from "../types.ts";

export type Action =
  | { type: "load"; workflow: WorkflowDraft }
  | { type: "new"; workflow: WorkflowDraft }
  | { type: "setName"; name: string }
  | { type: "setDescription"; description: string }
  | { type: "addStage" }
  | { type: "renameStage"; stageId: string; name: string }
  | { type: "setStageMode"; stageId: string; mode: StageDraft["mode"] }
  | { type: "removeStage"; stageId: string }
  | { type: "moveStage"; from: number; to: number }
  | { type: "addComponent"; stageId: string; component: Omit<ComponentDraft, "id"> }
  | { type: "updateComponent"; stageId: string; componentId: string; patch: Partial<Omit<ComponentDraft, "id">> }
  | { type: "removeComponent"; stageId: string; componentId: string }
  | { type: "moveComponent"; fromStageId: string; fromIndex: number; toStageId: string; toIndex: number };

export function slugify(s: string): string {
  const slug = s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "workflow";
}

export function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function allComponentIds(draft: WorkflowDraft): Set<string> {
  const s = new Set<string>();
  for (const st of draft.stages) for (const c of st.components) s.add(c.id);
  return s;
}

export function emptyWorkflow(id: string, name: string): WorkflowDraft {
  return {
    schemaVersion: 1,
    id,
    name,
    stages: [{ id: "stage-1", name: "Stage 1", mode: "sequential", components: [] }],
  };
}

export function workflowReducer(draft: WorkflowDraft | null, action: Action): WorkflowDraft | null {
  if (action.type === "load" || action.type === "new") return action.workflow;
  if (!draft) return draft;

  switch (action.type) {
    case "setName":
      return { ...draft, name: action.name };
    case "setDescription":
      return { ...draft, description: action.description || undefined };
    case "addStage": {
      const stageIds = new Set(draft.stages.map((s) => s.id));
      const id = uniqueId("stage", stageIds);
      return {
        ...draft,
        stages: [...draft.stages, { id, name: `Stage ${draft.stages.length + 1}`, mode: "sequential", components: [] }],
      };
    }
    case "renameStage":
      return { ...draft, stages: draft.stages.map((s) => (s.id === action.stageId ? { ...s, name: action.name } : s)) };
    case "setStageMode":
      return { ...draft, stages: draft.stages.map((s) => (s.id === action.stageId ? { ...s, mode: action.mode } : s)) };
    case "removeStage":
      return { ...draft, stages: draft.stages.filter((s) => s.id !== action.stageId) };
    case "moveStage": {
      if (action.from === action.to) return draft;
      const stages = [...draft.stages];
      const [moved] = stages.splice(action.from, 1);
      stages.splice(action.to, 0, moved);
      return { ...draft, stages };
    }
    case "addComponent": {
      const taken = allComponentIds(draft);
      const id = uniqueId(action.component.ref, taken);
      const comp: ComponentDraft = { ...action.component, id };
      return {
        ...draft,
        stages: draft.stages.map((s) => (s.id === action.stageId ? { ...s, components: [...s.components, comp] } : s)),
      };
    }
    case "updateComponent":
      return {
        ...draft,
        stages: draft.stages.map((s) =>
          s.id !== action.stageId
            ? s
            : { ...s, components: s.components.map((c) => (c.id === action.componentId ? { ...c, ...action.patch } : c)) },
        ),
      };
    case "removeComponent":
      return {
        ...draft,
        stages: draft.stages.map((s) =>
          s.id !== action.stageId ? s : { ...s, components: s.components.filter((c) => c.id !== action.componentId) },
        ),
      };
    case "moveComponent": {
      const stages = draft.stages.map((s) => ({ ...s, components: [...s.components] }));
      const src = stages.find((s) => s.id === action.fromStageId);
      const dst = stages.find((s) => s.id === action.toStageId);
      if (!src || !dst) return draft;
      const [moved] = src.components.splice(action.fromIndex, 1);
      let toIndex = action.toIndex;
      if (src.id === dst.id && action.fromIndex < action.toIndex) toIndex -= 1;
      dst.components.splice(toIndex, 0, moved);
      return { ...draft, stages };
    }
    default:
      return draft;
  }
}
