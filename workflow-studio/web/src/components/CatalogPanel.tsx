import { useDraggable } from "@dnd-kit/core";
import type { ComponentInfo } from "../types.ts";

function CatalogItem({ comp, onAdd }: { comp: ComponentInfo; onAdd: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `catalog|${comp.kind}|${comp.name}`,
    data: { comp },
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`catalog__item ${isDragging ? "catalog__item--dragging" : ""}`}
      onClick={onAdd}
      title={comp.description || comp.name}
    >
      <div className="catalog__item-head">
        <span className={`badge badge--${comp.kind}`}>{comp.kind}</span>
        <span className="catalog__item-name">{comp.name}</span>
        {comp.canEdit ? <span className="catalog__edit" title="Can modify files">✎</span> : null}
      </div>
      {comp.description ? <div className="catalog__item-desc">{comp.description}</div> : null}
      {comp.warnings && comp.warnings.length > 0 ? (
        <div className="catalog__warn">⚠ {comp.warnings.join(", ")}</div>
      ) : null}
    </div>
  );
}

interface Props {
  agents: ComponentInfo[];
  commands: ComponentInfo[];
  query: string;
  onQuery: (q: string) => void;
  onAdd: (comp: ComponentInfo) => void;
}

export function CatalogPanel({ agents, commands, query, onQuery, onAdd }: Props) {
  const q = query.trim().toLowerCase();
  const match = (c: ComponentInfo) =>
    !q || c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q);
  const fa = agents.filter(match);
  const fc = commands.filter(match);

  return (
    <aside className="catalog">
      <h2>Components</h2>
      <input
        className="catalog__search"
        placeholder="Search agents & commands…"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
      />
      <h3>Agents ({fa.length})</h3>
      <div className="catalog__list">
        {fa.map((c) => (
          <CatalogItem key={c.name} comp={c} onAdd={() => onAdd(c)} />
        ))}
        {fa.length === 0 ? <div className="catalog__none">no matches</div> : null}
      </div>
      <h3>Commands ({fc.length})</h3>
      <div className="catalog__list">
        {fc.map((c) => (
          <CatalogItem key={c.name} comp={c} onAdd={() => onAdd(c)} />
        ))}
        {fc.length === 0 ? <div className="catalog__none">no matches</div> : null}
      </div>
      <p className="catalog__hint">Click to add to the selected stage, or drag onto a stage.</p>
    </aside>
  );
}
