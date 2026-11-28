import type { RunEvent } from "@agentflow/engine/types";
import { useState } from "react";
import type { Issue } from "../lib/api";
import { preview } from "../lib/model";

export interface LogEntry {
  event: RunEvent;
  /** Milliseconds since the run started, measured in the browser. */
  t: number;
}

interface Props {
  log: LogEntry[];
  issues: Issue[];
  error: string | null;
  labels: Record<string, string>;
  onFocus: (nodeId: string) => void;
}

export function RunPanel({ log, issues, error, labels, onFocus }: Props) {
  const [tab, setTab] = useState<"outputs" | "log">("outputs");
  const events = log.map((l) => l.event);
  const end = [...events].reverse().find((e) => e.type === "run_end");
  const name = (id: string) => labels[id] ?? id;

  return (
    <section className="runpanel" aria-label="Run results">
      <header>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "outputs"} onClick={() => setTab("outputs")}>
            Outputs
          </button>
          <button role="tab" aria-selected={tab === "log"} onClick={() => setTab("log")}>
            Log {events.length > 0 && <span className="count">{events.length}</span>}
          </button>
        </div>
        {end?.type === "run_end" && (
          <span className={`pill run-${end.status}`}>
            {end.status} in {(end.ms / 1000).toFixed(2)} s
          </span>
        )}
      </header>

      <div className="runbody">
        {issues.length > 0 && (
          <ul className="issues">
            {issues.map((issue, i) => (
              <li key={i} onClick={() => issue.nodeId && onFocus(issue.nodeId)}>
                {issue.message}
              </li>
            ))}
          </ul>
        )}
        {error && <p className="issues">{error}</p>}

        {tab === "outputs" &&
          (end?.type === "run_end" && Object.keys(end.outputs).length ? (
            <div className="outputs">
              {Object.entries(end.outputs).map(([label, value]) => (
                <article key={label}>
                  <h3>{label}</h3>
                  <pre>{preview(value)}</pre>
                </article>
              ))}
            </div>
          ) : (
            !issues.length &&
            !error && <p className="muted">{events.length ? "Running…" : "Run the workflow to see its outputs here."}</p>
          ))}

        {tab === "log" && (
          <ol className="log">
            {log.map(({ event, t }, i) => (
              <li key={i} className={`ev-${event.type}`}>
                <time>+{(t / 1000).toFixed(2)}s</time>
                {describe(event, name)}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function describe(e: RunEvent, name: (id: string) => string) {
  switch (e.type) {
    case "run_start":
      return <span>Run started, order: {e.order.map(name).join(" → ")}</span>;
    case "node_start":
      return <span>▶ {name(e.nodeId)}</span>;
    case "node_end":
      return (
        <span>
          ✓ {name(e.nodeId)} <em>{e.ms} ms</em>
          {typeof e.meta?.model === "string" && <em> · {e.meta.model}</em>}
        </span>
      );
    case "node_skip":
      return (
        <span>
          ↷ {name(e.nodeId)} <em>skipped, {e.reason}</em>
        </span>
      );
    case "node_error":
      return (
        <span>
          ✕ {name(e.nodeId)}: {e.error}
        </span>
      );
    case "run_end":
      return (
        <span>
          Run {e.status} in {e.ms} ms
        </span>
      );
  }
}
