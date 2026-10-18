import type { Selection, WorkflowDraft, WorkflowInput } from "../types.ts";
import { allComponentIds, type Action } from "../state/workflow.ts";

interface Props {
  draft: WorkflowDraft | null;
  selection: Selection;
  dispatch: (a: Action) => void;
}

export function SettingsPanel({ draft, selection, dispatch }: Props) {
  if (!draft) {
    return (
      <aside className="settings">
        <h2>Settings</h2>
        <p className="settings__hint">Create or open a workflow to start editing.</p>
      </aside>
    );
  }

  if (selection?.kind === "component") {
    const stage = draft.stages.find((s) => s.id === selection.stageId);
    const comp = stage?.components.find((c) => c.id === selection.componentId);
    if (!stage || !comp) return <aside className="settings"><h2>Settings</h2></aside>;
    const stageId = stage.id;
    const compId = comp.id;
    const allIds = [...allComponentIds(draft)].filter((id) => id !== compId);
    const setInputs = (inputs: WorkflowInput[]) =>
      dispatch({ type: "updateComponent", stageId, componentId: compId, patch: { inputs } });

    return (
      <aside className="settings">
        <h2>Component</h2>
        <label>
          Ref
          <input disabled value={comp.ref} />
        </label>
        <label>
          Type
          <input disabled value={comp.type} />
        </label>
        <label>
          Prompt / argument
          <textarea
            rows={4}
            placeholder="What this step should do…"
            value={comp.prompt ?? ""}
            onChange={(e) => dispatch({ type: "updateComponent", stageId, componentId: compId, patch: { prompt: e.target.value } })}
          />
        </label>
        <label>
          Timeout (ms, optional)
          <input
            type="number"
            min={0}
            placeholder="e.g. 120000"
            value={comp.timeoutMs ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              dispatch({
                type: "updateComponent",
                stageId,
                componentId: compId,
                patch: { timeoutMs: v === "" ? undefined : Math.max(0, Number(v)) },
              });
            }}
          />
        </label>

        <div className="settings__inputs">
          <h3>Inputs (pass output from another step)</h3>
          {comp.inputs.map((inp, i) => (
            <div key={i} className="settings__input-row">
              <input
                placeholder="name"
                value={inp.name}
                onChange={(e) => setInputs(comp.inputs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
              />
              <select
                value={allIds.includes(inp.from) ? inp.from : ""}
                onChange={(e) => setInputs(comp.inputs.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))}
              >
                <option value="">← from…</option>
                {allIds.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
              <button title="Remove input" onClick={() => setInputs(comp.inputs.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          ))}
          <button
            className="settings__add"
            onClick={() => setInputs([...comp.inputs, { name: "", from: allIds[0] ?? "", output: "output" }])}
          >
            + Add input
          </button>
        </div>
      </aside>
    );
  }

  if (selection?.kind === "stage") {
    const stage = draft.stages.find((s) => s.id === selection.stageId);
    if (!stage) return <aside className="settings"><h2>Settings</h2></aside>;
    return (
      <aside className="settings">
        <h2>Stage</h2>
        <label>
          Name
          <input value={stage.name} onChange={(e) => dispatch({ type: "renameStage", stageId: stage.id, name: e.target.value })} />
        </label>
        <label>
          Mode
          <select
            value={stage.mode}
            onChange={(e) => dispatch({ type: "setStageMode", stageId: stage.id, mode: e.target.value as "sequential" | "parallel" })}
          >
            <option value="sequential">sequential</option>
            <option value="parallel">parallel</option>
          </select>
        </label>
        <p className="settings__hint">MVP executes stages and cards strictly sequentially. Parallel is stored but not yet run.</p>
      </aside>
    );
  }

  return (
    <aside className="settings">
      <h2>Workflow</h2>
      <label>
        Name
        <input value={draft.name} onChange={(e) => dispatch({ type: "setName", name: e.target.value })} />
      </label>
      <label>
        Description
        <textarea
          rows={3}
          value={draft.description ?? ""}
          onChange={(e) => dispatch({ type: "setDescription", description: e.target.value })}
        />
      </label>
      <p className="settings__hint">
        Select a card or a stage header to edit its settings. Add components by clicking or dragging from the catalog.
      </p>
    </aside>
  );
}
