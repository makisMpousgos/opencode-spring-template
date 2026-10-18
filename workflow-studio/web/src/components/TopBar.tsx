import type { WorkflowMeta } from "../types.ts";

interface Props {
  view: "edit" | "run";
  workflows: WorkflowMeta[];
  activeId: string | null;
  name: string;
  dirty: boolean;
  saving: boolean;
  canRun: boolean;
  runStatus?: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onSave: () => void;
  onValidate: () => void;
  onDelete: () => void;
  onRun: () => void;
  onBackToEdit: () => void;
}

export function TopBar({
  view,
  workflows,
  activeId,
  name,
  dirty,
  saving,
  canRun,
  runStatus,
  onOpen,
  onNew,
  onSave,
  onValidate,
  onDelete,
  onRun,
  onBackToEdit,
}: Props) {
  if (view === "run") {
    return (
      <header className="topbar">
        <div className="topbar__brand">Workflow Studio</div>
        <span className={`runstatus runstatus--${runStatus ?? "running"}`}>{runStatus ?? "running"}</span>
        <div className="topbar__actions">
          <button className="btn" onClick={onBackToEdit}>
            Back to editor
          </button>
        </div>
      </header>
    );
  }

  return (
    <header className="topbar">
      <div className="topbar__brand">Workflow Studio</div>
      <select className="topbar__select" value={activeId ?? ""} onChange={(e) => e.target.value && onOpen(e.target.value)}>
        <option value="">— open a workflow —</option>
        {workflows.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name} ({w.id})
          </option>
        ))}
      </select>
      <button className="btn" onClick={onNew}>
        New
      </button>
      <div className="topbar__name" title={name}>
        {name || "Untitled"}
        {dirty ? <span className="topbar__dirty" title="Unsaved changes">●</span> : null}
      </div>
      <div className="topbar__actions">
        <button className="btn btn--primary" onClick={onSave} disabled={saving || !name}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button className="btn" onClick={onValidate} disabled={saving || !name}>
          Validate
        </button>
        <button className="btn btn--danger" onClick={onDelete} disabled={!activeId}>
          Delete
        </button>
        <button className="btn btn--run" onClick={onRun} disabled={saving || !canRun}>
          ▶ Run
        </button>
      </div>
    </header>
  );
}
