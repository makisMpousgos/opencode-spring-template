import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { ComponentDraft } from "../types.ts";

interface Props {
  stageId: string;
  comp: ComponentDraft;
  selected: boolean;
  onSelect: () => void;
  onRemove: () => void;
}

export function ComponentCard({ stageId, comp, selected, onSelect, onRemove }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `card|${stageId}|${comp.id}`,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`card card--${comp.type} ${selected ? "card--selected" : ""} ${isDragging ? "card--dragging" : ""}`}
      {...attributes}
      {...listeners}
      onClick={onSelect}
    >
      <div className="card__head">
        <span className={`badge badge--${comp.type}`}>{comp.type}</span>
        <span className="card__ref">{comp.ref}</span>
      </div>
      {comp.prompt ? <div className="card__prompt">{comp.prompt}</div> : null}
      {comp.inputs.length > 0 ? (
        <div className="card__inputs">{comp.inputs.map((i) => `${i.name} ← ${i.from}`).join(" · ")}</div>
      ) : null}
      <button
        className="card__remove"
        title="Remove component"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
      >
        ×
      </button>
    </div>
  );
}
