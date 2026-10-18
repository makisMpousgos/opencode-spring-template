import { useCallback, useEffect, useReducer, useState } from "react";
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import { api } from "./api.ts";
import type { ComponentInfo, Selection, WorkflowMeta } from "./types.ts";
import { emptyWorkflow, workflowReducer, type Action } from "./state/workflow.ts";
import { TopBar } from "./components/TopBar.tsx";
import { CatalogPanel } from "./components/CatalogPanel.tsx";
import { EditorCanvas } from "./components/EditorCanvas.tsx";
import { SettingsPanel } from "./components/SettingsPanel.tsx";
import { RunMonitor } from "./components/RunMonitor.tsx";

interface Status {
  kind: "ok" | "err" | "info";
  text: string;
}

const newId = () => `workflow-${Date.now().toString(36)}`;

export default function App() {
  const [components, setComponents] = useState<{ agents: ComponentInfo[]; commands: ComponentInfo[] }>({
    agents: [],
    commands: [],
  });
  const [workflows, setWorkflows] = useState<WorkflowMeta[]>([]);
  const [draft, rawDispatch] = useReducer(workflowReducer, null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [activeDrag, setActiveDrag] = useState<string | null>(null);
  const [view, setView] = useState<"edit" | "run">("edit");
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<string | null>(null);

  const dispatch = useCallback(
    (a: Action) => {
      rawDispatch(a);
      if (a.type === "load" || a.type === "new") setDirty(false);
      else setDirty(true);
    },
    [],
  );

  useEffect(() => {
    (async () => {
      try {
        const [comp, list] = await Promise.all([api.components(), api.listWorkflows()]);
        setComponents({ agents: comp.agents, commands: comp.commands });
        setWorkflows(list);
        if (list.length > 0) {
          const res = await api.loadWorkflow(list[0].id);
          if (res.workflow) {
            dispatch({ type: "load", workflow: res.workflow });
            setActiveId(list[0].id);
            setSelection({ kind: "workflow" });
          }
        } else {
          dispatch({ type: "new", workflow: emptyWorkflow("my-workflow", "My Workflow") });
        }
      } catch (e) {
        setStatus({ kind: "err", text: `Failed to load: ${(e as Error).message}` });
      }
    })();
  }, [dispatch]);

  const refreshList = useCallback(async () => {
    try {
      setWorkflows(await api.listWorkflows());
    } catch {
      /* ignore */
    }
  }, []);

  const onNew = () => {
    dispatch({ type: "new", workflow: emptyWorkflow(newId(), "Untitled Workflow") });
    setActiveId(null);
    setSelection({ kind: "workflow" });
    setStatus({ kind: "info", text: "New workflow. Save to persist." });
  };

  const onOpen = async (id: string) => {
    try {
      const res = await api.loadWorkflow(id);
      if (res.workflow) {
        dispatch({ type: "load", workflow: res.workflow });
        setActiveId(id);
        setSelection({ kind: "workflow" });
        setStatus({ kind: "ok", text: `Opened ${id}` });
      } else {
        setStatus({ kind: "err", text: res.errors.join(", ") });
      }
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    }
  };

  const persist = async (): Promise<string> => {
    if (!draft) throw new Error("no draft");
    if (activeId) {
      await api.updateWorkflow(activeId, draft);
      return activeId;
    }
    await api.createWorkflow(draft);
    setActiveId(draft.id);
    return draft.id;
  };

  const onSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const id = await persist();
      await refreshList();
      setDirty(false);
      setStatus({ kind: "ok", text: `Saved ${id}.yaml` });
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const onValidate = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const id = await persist();
      const v = await api.validate(id);
      if (v.ok) setStatus({ kind: "ok", text: "Valid: schema OK, all refs resolve." });
      else {
        const issues = [...v.schemaErrors, ...v.unknownRefs.map((r) => `${r.type} "${r.ref}" not found`)];
        setStatus({ kind: "err", text: `Issues: ${issues.join("; ")}` });
      }
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async () => {
    if (!activeId) return;
    if (!window.confirm(`Delete workflow "${activeId}"?`)) return;
    try {
      await api.deleteWorkflow(activeId);
      await refreshList();
      dispatch({ type: "new", workflow: emptyWorkflow(newId(), "Untitled Workflow") });
      setActiveId(null);
      setSelection({ kind: "workflow" });
      setStatus({ kind: "ok", text: `Deleted ${activeId}` });
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    }
  };

  const canRun = !!draft && draft.stages.some((s) => s.components.length > 0);

  const onRun = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const id = await persist();
      await refreshList();
      setDirty(false);

      const canEditAgents = new Set(components.agents.filter((a) => a.canEdit).map((a) => a.name));
      const isMutating = (c: { type: string; ref: string }): boolean => {
        if (c.type === "agent") return canEditAgents.has(c.ref);
        // A command runs under an agent; it is mutating when that agent can edit.
        const cmd = components.commands.find((x) => x.name === c.ref);
        return !!cmd?.agent && canEditAgents.has(cmd.agent);
      };
      const mutatingRefs = draft.stages.flatMap((s) => s.components).filter(isMutating).map((c) => c.ref);
      if (mutatingRefs.length > 0 && !window.confirm(`This workflow can modify files (${[...new Set(mutatingRefs)].join(", ")}). Continue?`)) {
        return;
      }

      const task = window.prompt("Optional task/instruction for the first step (leave empty to use the step's prompt):", "") ?? "";
      const { runId } = await api.startRun(id, task || undefined);
      setActiveRunId(runId);
      setRunStatus("running");
      setView("run");
      setStatus({ kind: "info", text: `Run ${runId} started.` });
    } catch (e) {
      setStatus({ kind: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const onBackToEdit = () => {
    setView("edit");
    setActiveRunId(null);
    setRunStatus(null);
  };

  const targetStageId = useCallback((): string | null => {
    if (!draft) return null;
    if (selection?.kind === "stage") return selection.stageId;
    if (selection?.kind === "component") return selection.stageId;
    return draft.stages[0]?.id ?? null;
  }, [draft, selection]);

  const addCatalogComp = useCallback(
    (comp: ComponentInfo, stageId?: string) => {
      let sid = stageId ?? targetStageId();
      if (!sid) {
        rawDispatch({ type: "addStage" });
        sid = "stage-1";
      }
      rawDispatch({
        type: "addComponent",
        stageId: sid,
        component: { type: comp.kind, ref: comp.name, prompt: "", inputs: [] },
      });
      setDirty(true);
      setSelection({ kind: "stage", stageId: sid });
    },
    [targetStageId],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const onDragStart = (e: DragStartEvent) => setActiveDrag(String(e.active.id));

  const onDragEnd = (e: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = e;
    if (!over || !draft) return;
    const aId = String(active.id);
    const oId = String(over.id);

    if (aId.startsWith("catalog|")) {
      const comp = active.data.current?.comp as ComponentInfo | undefined;
      if (!comp) return;
      const target = oId.startsWith("stage|")
        ? oId.slice("stage|".length)
        : oId.startsWith("card|")
          ? oId.split("|")[1]
          : null;
      if (target) addCatalogComp(comp, target);
      return;
    }

    if (aId.startsWith("card|")) {
      const [, fromStage, fromComp] = aId.split("|");
      const fromIndex = draft.stages.find((s) => s.id === fromStage)?.components.findIndex((c) => c.id === fromComp) ?? 0;
      let toStage: string;
      let toIndex: number;
      if (oId.startsWith("card|")) {
        const [, toS, toC] = oId.split("|");
        toStage = toS;
        toIndex = draft.stages.find((s) => s.id === toS)?.components.findIndex((c) => c.id === toC) ?? 0;
      } else if (oId.startsWith("stage|")) {
        toStage = oId.slice("stage|".length);
        toIndex = draft.stages.find((s) => s.id === toStage)?.components.length ?? 0;
      } else {
        return;
      }
      rawDispatch({ type: "moveComponent", fromStageId: fromStage, fromIndex, toStageId: toStage, toIndex });
      setDirty(true);
      return;
    }

    if (aId.startsWith("stage|") && oId.startsWith("stage|")) {
      const from = draft.stages.findIndex((s) => s.id === aId.slice("stage|".length));
      const to = draft.stages.findIndex((s) => s.id === oId.slice("stage|".length));
      if (from !== -1 && to !== -1 && from !== to) {
        rawDispatch({ type: "moveStage", from, to });
        setDirty(true);
      }
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveDrag(null)}
    >
      <div className="app">
        <TopBar
          view={view}
          workflows={workflows}
          activeId={activeId}
          name={draft?.name ?? ""}
          dirty={dirty}
          saving={saving}
          canRun={canRun}
          runStatus={runStatus}
          onOpen={onOpen}
          onNew={onNew}
          onSave={onSave}
          onValidate={onValidate}
          onDelete={onDelete}
          onRun={onRun}
          onBackToEdit={onBackToEdit}
        />
        {status ? <div className={`statusbar statusbar--${status.kind}`}>{status.text}</div> : null}
        {view === "run" && activeRunId && draft ? (
          <RunMonitor
            runId={activeRunId}
            workflow={draft}
            onBack={onBackToEdit}
            onStatus={(s) => setRunStatus(s)}
          />
        ) : (
          <div className="main">
            <CatalogPanel
              agents={components.agents}
              commands={components.commands}
              query={query}
              onQuery={setQuery}
              onAdd={(c) => addCatalogComp(c)}
            />
            <EditorCanvas
              draft={draft}
              selection={selection}
              onAddStage={() => dispatch({ type: "addStage" })}
              onSelectStage={(id) => setSelection({ kind: "stage", stageId: id })}
              onSelectComponent={(sid, cid) => setSelection({ kind: "component", stageId: sid, componentId: cid })}
              onRemoveStage={(id) => dispatch({ type: "removeStage", stageId: id })}
              onRenameStage={(id, name) => dispatch({ type: "renameStage", stageId: id, name })}
              onSetMode={(id, mode) => dispatch({ type: "setStageMode", stageId: id, mode })}
              onRemoveComponent={(sid, cid) => dispatch({ type: "removeComponent", stageId: sid, componentId: cid })}
            />
            <SettingsPanel draft={draft} selection={selection} dispatch={dispatch} />
          </div>
        )}
      </div>
    </DndContext>
  );
}
