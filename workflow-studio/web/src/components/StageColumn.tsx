import { SortableContext, verticalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { StageDraft } from "../types.ts";
import { ComponentCard } from "./ComponentCard.tsx";

interface Props {
  stage: StageDraft;
  selected: boolean;
  selectedComponentId: string | null;
  onSelect: () => void;
  onRemoveStage: () => void;
  onRenameStage: (name: string) => void;
  onSetMode: (mode: StageDraft["mode"]) => void;
  onSelectComponent: (componentId: string) => void;
  onRemoveComponent: (componentId: string) => void;
}

export function StageColumn({
  stage,
  selected,
  selectedComponentId,
  onSelect,
  onRemoveStage,
  onRenameStage,
  onSetMode,
  onSelectComponent,
  onRemoveComponent,
}: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `stage|${stage.id}`,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const cardIds = stage.components.map((c) => `card|${stage.id}|${c.id}`);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`stage ${selected ? "stage--selected" : ""} ${isDragging ? "stage--dragging" : ""}`}
    >
      <div className="stage__head" onClick={onSelect}>
        <span className="stage__grip" title="Drag to reorder stage" {...attributes} {...listeners}>
          ⠿
        </span>
        <input
          className="stage__name"
          value={stage.name}
          onChange={(e) => onRenameStage(e.target.value)}
          onClick={(e) => e.stopPropagation()}
        />
        <select
          className="stage__mode"
          value={stage.mode}
          onChange={(e) => onSetMode(e.target.value as StageDraft["mode"])}
          onClick={(e) => e.stopPropagation()}
          title="Execution mode (MVP runs sequentially)"
        >
          <option value="sequential">sequential</option>
          <option value="parallel">parallel</option>
        </select>
        <button
          className="stage__remove"
          title="Remove stage"
          onClick={(e) => {
            e.stopPropagation();
            onRemoveStage();
          }}
        >
          ×
        </button>
      </div>
      <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
        <div className="stage__body">
          {stage.components.map((c) => (
            <ComponentCard
              key={c.id}
              stageId={stage.id}
              comp={c}
              selected={selectedComponentId === c.id}
              onSelect={() => onSelectComponent(c.id)}
              onRemove={() => onRemoveComponent(c.id)}
            />
          ))}
          {stage.components.length === 0 ? <div className="stage__empty">Add components here</div> : null}
        </div>
      </SortableContext>
    </div>
  );
}
