import type { RunEvent } from "@agentflow/engine/types";
import { useState } from "react";
import type { Issue, RunSummary } from "../lib/api";
import { preview } from "../lib/model";
import { Icon } from "./Icon";

export interface LogEntry {
  event: RunEvent;
  /** Milliseconds since the run started, measured in the browser. */
  t: number;
}

type Tab = "outputs" | "log" | "history";

interface Props {
  log: LogEntry[];
  issues: Issue[];
  error: string | null;
  labels: Record<string, string>;
  runs: RunSummary[];
  replaying: boolean;
  open: boolean;
  onToggle: () => void;
  onFocus: (nodeId: string) => void;
  onReplay: (id: string) => void;
  onDeleteRun: (id: string) => void;
  onRefreshRuns: () => void;
}

export function RunPanel({ log, issues, error, labels, runs, replaying, open, onToggle, onFocus, onReplay, onDeleteRun, onRefreshRuns }: Props) {
  const [tab, setTab] = useState<Tab>("outputs");
  const events = log.map((l) => l.event);
  const end = [...events].reverse().find((e) => e.type === "run_end");
  const running = events.length > 0 && !end && !replaying;
  const name = (id: string) => labels[id] ?? id;
  const problems = issues.length + (error ? 1 : 0);
  const pick = (t: Tab) => {
    setTab(t);
    if (t === "history") onRefreshRuns();
    if (!open) onToggle();
  };

  return (
    <section className={`runpanel${open ? "" : " closed"}`} aria-label="Run results">
      <header>
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === "outputs"} onClick={() => pick("outputs")}>
            Outputs
          </button>
          <button role="tab" aria-selected={tab === "log"} onClick={() => pick("log")}>
            Logs {events.length > 0 && <span className="count">{events.length}</span>}
          </button>
          <button role="tab" aria-selected={tab === "history"} onClick={() => pick("history")}>
            History
          </button>
        </div>
        {replaying && (
          <span className="pill run-running">
            <span className="spinner" /> Replaying
          </span>
        )}
        {running && (
          <span className="pill run-running">
            <span className="spinner" /> Running
          </span>
        )}
        {!replaying && end?.type === "run_end" && (
          <span className={`pill run-${end.status}`}>
            {end.status === "success" ? "Succeeded" : end.status === "error" ? "Failed" : "Stopped"} · {(end.ms / 1000).toFixed(2)} s
          </span>
        )}
        {problems > 0 && !end && !running && (
          <span className="pill run-error">
            {problems} problem{problems > 1 ? "s" : ""}
          </span>
        )}
        <button className="icon-btn collapse" onClick={onToggle} aria-label={open ? "Collapse panel" : "Expand panel"} aria-expanded={open}>
          <Icon name="chevron" size={16} />
        </button>
      </header>

      {open && (
        <div className="runbody">
          {issues.length > 0 && (
            <ul className="issues">
              {issues.map((issue, i) => (
                <li key={i}>
                  <button onClick={() => issue.nodeId && onFocus(issue.nodeId)}>{issue.message}</button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="err-box">{error}</p>}

          {tab === "outputs" &&
            (end?.type === "run_end" && Object.keys(end.outputs).length ? (
              <div className="outputs">
                {Object.entries(end.outputs).map(([label, value]) => (
                  <article key={label}>
                    <header>
                      <h3>{label}</h3>
                      <button className="icon-btn" title="Copy" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard?.writeText(preview(value))}>
                        <Icon name="copy" size={13} />
                      </button>
                    </header>
                    <pre>{preview(value)}</pre>
                  </article>
                ))}
              </div>
            ) : (
              !issues.length &&
              !error && <p className="muted center">{running ? "Waiting for outputs…" : "Run the workflow to see its outputs here."}</p>
            ))}

          {tab === "log" &&
            (log.length ? (
              <ol className="log">
                {log.map(({ event, t }, i) => (
                  <li key={i} className={`ev-${event.type}`}>
                    <time>{(t / 1000).toFixed(2)}s</time>
                    {describe(event, name)}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted center">No events yet.</p>
            ))}

          {tab === "history" &&
            (runs.length ? (
              <ol className="history">
                {runs.map((r) => (
                  <li key={r.id}>
                    <button className="hrow" onClick={() => onReplay(r.id)} title="Load this run and replay it" disabled={replaying}>
                      <span className={`dot st-${r.status}`} />
                      <span className="hname">{r.name}</span>
                      <span className="hmeta">
                        {r.nodeCount} block{r.nodeCount === 1 ? "" : "s"}
                        {r.ms != null && <> · {(r.ms / 1000).toFixed(2)} s</>} · {timeAgo(r.startedAt)}
                      </span>
                      <Icon name="play" size={11} className="hplay" />
                    </button>
                    <button className="icon-btn" aria-label={`Delete run of ${r.name}`} title="Delete this run" onClick={() => onDeleteRun(r.id)}>
                      <Icon name="trash" size={13} />
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted center">Finished runs are kept here. Run the workflow to record one.</p>
            ))}
        </div>
      )}
    </section>
  );
}

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
}

function describe(e: RunEvent, name: (id: string) => string) {
  switch (e.type) {
    case "run_start":
      return <span>Run started · {e.order.length} blocks</span>;
    case "node_start":
      return <span>Started {name(e.nodeId)}</span>;
    case "node_end":
      return (
        <span>
          Finished {name(e.nodeId)} <em>{e.ms} ms</em>
          {typeof e.meta?.model === "string" && <em> · {e.meta.model}</em>}
        </span>
      );
    case "node_skip":
      return (
        <span>
          Skipped {name(e.nodeId)} <em>no active branch</em>
        </span>
      );
    case "node_error":
      return (
        <span>
          Failed {name(e.nodeId)}: {e.error}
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
