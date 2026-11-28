import type { NodeKind } from "@agentflow/engine/types";
import { useMemo, useState } from "react";
import { KIND_ORDER, KINDS } from "../lib/model";
import { Icon } from "./Icon";

interface Props {
  onAdd: (kind: NodeKind) => void;
}

const GROUPS = ["Data", "AI", "Logic"] as const;

/** Click a block to add it at the centre, or drag it to a spot on the canvas. */
export function Palette({ onAdd }: Props) {
  const [query, setQuery] = useState("");
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return KIND_ORDER.filter((k) => !q || `${KINDS[k].title} ${KINDS[k].blurb}`.toLowerCase().includes(q));
  }, [query]);

  return (
    <aside className="sidebar" aria-label="Blocks">
      <div className="search">
        <Icon name="search" size={14} />
        <input placeholder="Search blocks" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search blocks" />
      </div>

      {GROUPS.map((group) => {
        const kinds = matches.filter((k) => KINDS[k].group === group);
        if (!kinds.length) return null;
        return (
          <section key={group} className="group">
            <h3>{group}</h3>
            {kinds.map((kind) => (
              <button
                key={kind}
                className="block"
                style={{ ["--kind" as string]: KINDS[kind].color }}
                onClick={() => onAdd(kind)}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/agentflow-kind", kind);
                  e.dataTransfer.effectAllowed = "move";
                }}
              >
                <span className="node-chip">
                  <Icon name={kind} size={14} />
                </span>
                <span className="block-text">
                  <strong>{KINDS[kind].title}</strong>
                  <small>{KINDS[kind].blurb}</small>
                </span>
              </button>
            ))}
          </section>
        );
      })}
      {!matches.length && <p className="sidebar-note">No block matches “{query}”.</p>}

      <p className="sidebar-note">
        Drag from a handle on the right of a block to the left of another to connect them. Type <code>{"{{id}}"}</code> in any field to use
        an earlier result.
      </p>
    </aside>
  );
}
