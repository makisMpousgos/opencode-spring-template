import { SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import type { Selection, StageDraft, WorkflowDraft } from "../types.ts";
import { StageColumn } from "./StageColumn.tsx";

interface Props {
  draft: WorkflowDraft | null;
  selection: Selection;
  onAddStage: () => void;
  onSelectStage: (id: string) => void;
  onSelectComponent: (stageId: string, componentId: string) => void;
  onRemoveStage: (id: string) => void;
  onRenameStage: (id: string, name: string) => void;
  onSetMode: (id: string, mode: StageDraft["mode"]) => void;
  onRemoveComponent: (stageId: string, componentId: string) => void;
}

export function EditorCanvas({
  draft,
  selection,
  onAddStage,
  onSelectStage,
  onSelectComponent,
  onRemoveStage,
  onRenameStage,
  onSetMode,
  onRemoveComponent,
}: Props) {
  if (!draft) {
    return <main className="canvas canvas--empty"><p>No workflow loaded. Create or open one above.</p></main>;
  }

  const selectedStageId =
    selection?.kind === "stage" ? selection.stageId : selection?.kind === "component" ? selection.stageId : null;
  const selectedComponentId = selection?.kind === "component" ? selection.componentId : null;
  const stageIds = draft.stages.map((s) => `stage|${s.id}`);

  return (
    <main className="canvas">
      <SortableContext items={stageIds} strategy={horizontalListSortingStrategy}>
        <div className="canvas__stages">
          {draft.stages.map((stage) => (
            <StageColumn
              key={stage.id}
              stage={stage}
              selected={selectedStageId === stage.id}
              selectedComponentId={selectedStageId === stage.id ? selectedComponentId : null}
              onSelect={() => onSelectStage(stage.id)}
              onRemoveStage={() => onRemoveStage(stage.id)}
              onRenameStage={(name) => onRenameStage(stage.id, name)}
              onSetMode={(mode) => onSetMode(stage.id, mode)}
              onSelectComponent={(cid) => onSelectComponent(stage.id, cid)}
              onRemoveComponent={(cid) => onRemoveComponent(stage.id, cid)}
            />
          ))}
        </div>
      </SortableContext>
      <button className="btn canvas__addstage" onClick={onAddStage}>
        + Add stage
      </button>
    </main>
  );
}
