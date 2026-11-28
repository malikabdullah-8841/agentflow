import type { NodeKind } from "@agentflow/engine/types";
import { KIND_ORDER, KINDS } from "../lib/model";

interface Props {
  onAdd: (kind: NodeKind) => void;
}

/** Click a block to add it, or drag it onto the canvas. */
export function Palette({ onAdd }: Props) {
  return (
    <aside className="palette" aria-label="Add a node">
      <h2>Blocks</h2>
      {KIND_ORDER.map((kind) => {
        const info = KINDS[kind];
        return (
          <button
            key={kind}
            className="pal-item"
            style={{ ["--kind" as string]: info.color }}
            onClick={() => onAdd(kind)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("application/agentflow-kind", kind);
              e.dataTransfer.effectAllowed = "move";
            }}
          >
            <span className="pal-icon" aria-hidden="true">{info.icon}</span>
            <span>
              <strong>{info.title}</strong>
              <small>{info.blurb}</small>
            </span>
          </button>
        );
      })}
      <p className="hint">
        Connect blocks by dragging from a dot on the right to a dot on the left. Use <code>{"{{id}}"}</code> in any text to insert an earlier
        result.
      </p>
    </aside>
  );
}
