import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { Icon } from "../components/Icon";
import { clip, KINDS, preview, summarize, type FlowNode } from "../lib/model";

const STATUS_ICON = { running: null, done: "check", skipped: "skip", error: "x" } as const;

function AgentNodeView({ id, data, selected }: NodeProps<FlowNode>) {
  const info = KINDS[data.kind];
  const status = data.run?.status ?? "idle";
  const out = data.run?.status === "done" ? preview(data.run.output) : "";
  const streaming = status === "running" && data.run?.partial ? data.run.partial : "";

  return (
    <div className={`node s-${status}${selected ? " is-selected" : ""}`} style={{ ["--kind" as string]: info.color }}>
      {data.kind !== "input" && <Handle type="target" position={Position.Left} />}

      <div className="node-head">
        <span className="node-chip">
          <Icon name={data.kind} size={14} />
        </span>
        <div className="node-titles">
          <div className="node-title">{data.label}</div>
          <div className="node-kind">
            {info.title} · <code>{id}</code>
          </div>
        </div>
        {status !== "idle" && (
          <span className={`node-status st-${status}`} title={status}>
            {status === "running" ? <span className="spinner" /> : <Icon name={STATUS_ICON[status]} size={12} />}
          </span>
        )}
      </div>

      <div className="node-body">{summarize(data.kind, data.config)}</div>

      {out && <pre className="node-out">{clip(out, 160)}</pre>}
      {streaming && (
        <pre className="node-out is-streaming" aria-live="polite">
          {tail(streaming, 160)}
        </pre>
      )}
      {data.run?.status === "error" && <div className="node-err">{data.run.error}</div>}
      {data.run?.ms !== undefined && status !== "running" && <div className="node-ms">{formatMs(data.run.ms)}</div>}

      {data.kind === "condition" ? (
        <>
          <Handle id="true" type="source" position={Position.Right} style={{ top: "40%" }} className="h-yes" />
          <span className="branch b-yes">Yes</span>
          <Handle id="false" type="source" position={Position.Right} style={{ top: "72%" }} className="h-no" />
          <span className="branch b-no">No</span>
        </>
      ) : (
        data.kind !== "output" && <Handle type="source" position={Position.Right} />
      )}
    </div>
  );
}

/** The last n characters on one line, so the newest streamed words stay visible. */
function tail(text: string, n: number): string {
  const one = text.replace(/\s+/g, " ").trimStart();
  return one.length > n ? `…${one.slice(-(n - 1))}` : one;
}

function formatMs(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export const AgentNode = memo(AgentNodeView);
