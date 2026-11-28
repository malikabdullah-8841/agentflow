import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { clip, KINDS, preview, summarize, type FlowNode } from "../lib/model";

const STATUS_TEXT = { idle: "", running: "running", done: "done", skipped: "skipped", error: "error" } as const;

function AgentNodeView({ id, data, selected }: NodeProps<FlowNode>) {
  const info = KINDS[data.kind];
  const status = data.run?.status ?? "idle";
  const out = data.run?.status === "done" ? preview(data.run.output) : "";

  return (
    <div className={`fnode s-${status}${selected ? " is-selected" : ""}`} style={{ ["--kind" as string]: info.color }}>
      {data.kind !== "input" && <Handle type="target" position={Position.Left} />}

      <div className="fnode-head">
        <span className="fnode-icon" aria-hidden="true">{info.icon}</span>
        <span className="fnode-kind">{info.title}</span>
        {status !== "idle" && <span className={`fnode-status st-${status}`}>{STATUS_TEXT[status]}</span>}
      </div>
      <div className="fnode-title">{data.label}</div>
      <div className="fnode-sub">{summarize(data.kind, data.config)}</div>
      <code className="fnode-id">{`{{${id}}}`}</code>

      {out && <pre className="fnode-out">{clip(out, 180)}</pre>}
      {data.run?.status === "error" && <div className="fnode-err">{data.run.error}</div>}
      {data.run?.ms !== undefined && status !== "running" && <div className="fnode-ms">{formatMs(data.run.ms)}</div>}

      {data.kind === "condition" ? (
        <>
          <Handle id="true" type="source" position={Position.Right} style={{ top: "38%" }} className="h-true" />
          <span className="branch b-true">yes</span>
          <Handle id="false" type="source" position={Position.Right} style={{ top: "72%" }} className="h-false" />
          <span className="branch b-false">no</span>
        </>
      ) : (
        data.kind !== "output" && <Handle type="source" position={Position.Right} />
      )}
    </div>
  );
}

function formatMs(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export const AgentNode = memo(AgentNodeView);
