import type { Edge, Node } from "@xyflow/react";
import type { NodeKind, NodeStatus, WorkflowInput } from "@agentflow/engine/types";

export interface RunState {
  status: NodeStatus;
  output?: unknown;
  error?: string;
  ms?: number;
  meta?: Record<string, unknown>;
  /** Text an LLM node has streamed so far, while it is still running. */
  partial?: string;
  /** Which retry the partial text belongs to; a new attempt starts the text again. */
  attempt?: number;
}

export type NodeData = {
  kind: NodeKind;
  label: string;
  config: Record<string, unknown>;
  run?: RunState;
};

export type FlowNode = Node<NodeData, "agent">;
export type FlowEdge = Edge;

export interface KindInfo {
  title: string;
  blurb: string;
  color: string;
  group: "Data" | "AI" | "Logic";
}

export const KINDS: Record<NodeKind, KindInfo> = {
  input: { title: "Input", blurb: "A value you enter before the run", color: "#5B9DFF", group: "Data" },
  llm: { title: "LLM", blurb: "Prompt Claude or the offline mock", color: "#9B87F5", group: "AI" },
  tool: { title: "Tool", blurb: "Fetch a page, calculate, read JSON", color: "#E8A33D", group: "AI" },
  condition: { title: "Condition", blurb: "Split the run into yes and no", color: "#E5679A", group: "Logic" },
  template: { title: "Template", blurb: "Compose text from earlier results", color: "#3FB98A", group: "Logic" },
  output: { title: "Output", blurb: "A final result of the run", color: "#2BB5C4", group: "Data" },
};

export const KIND_ORDER: NodeKind[] = ["input", "llm", "tool", "condition", "template", "output"];

export function defaultConfig(kind: NodeKind, id: string): Record<string, unknown> {
  switch (kind) {
    case "input":
      return { name: id, defaultValue: "" };
    case "llm":
      return { provider: "mock", system: "", prompt: "Answer in one sentence: ", effort: "medium", maxTokens: 1024 };
    case "tool":
      return { tool: "calculator", input: "2 + 2", path: "" };
    case "condition":
      return { value: "", operator: "contains", compareTo: "", caseSensitive: false };
    case "template":
      return { template: "" };
    case "output":
      return { value: "" };
  }
}

/** Short line shown under a node's title on the canvas. */
export function summarize(kind: NodeKind, c: Record<string, unknown>): string {
  const s = (v: unknown) => String(v ?? "");
  switch (kind) {
    case "input":
      return s(c.defaultValue) ? `“${clip(s(c.defaultValue), 40)}”` : "empty";
    case "llm":
      return `${c.provider === "claude" ? "Claude" : "Mock"} · effort ${s(c.effort)}`;
    case "tool":
      return `${s(c.tool)}: ${clip(s(c.input), 34)}`;
    case "condition":
      return c.operator === "not_empty" ? "is not empty" : `${s(c.operator).replace("_", " ")} “${clip(s(c.compareTo), 24)}”`;
    case "template":
    case "output":
      return clip(s(kind === "template" ? c.template : c.value), 46) || "empty";
  }
}

export function clip(text: string, n: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}

export function preview(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "text" in value && "title" in value) {
    const page = value as { title: string; text: string };
    return `${page.title}\n${page.text}`;
  }
  return JSON.stringify(value, null, 2);
}

export function toWorkflow(name: string, nodes: FlowNode[], edges: FlowEdge[]): WorkflowInput {
  return {
    name,
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.data.kind,
      label: n.data.label,
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      data: n.data.config,
    })) as WorkflowInput["nodes"],
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      ...(e.sourceHandle === "true" || e.sourceHandle === "false" ? { sourceHandle: e.sourceHandle } : {}),
    })),
  };
}

export function fromWorkflow(wf: WorkflowInput): { name: string; nodes: FlowNode[]; edges: FlowEdge[] } {
  const nodes: FlowNode[] = wf.nodes.map((n, i) => ({
    id: n.id,
    type: "agent",
    position: n.position ?? { x: i * 300, y: 120 },
    data: { kind: n.type, label: n.label || KINDS[n.type].title, config: { ...(n.data as Record<string, unknown>) } },
  }));
  const edges: FlowEdge[] = (wf.edges ?? []).map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle ?? null,
    ...(e.sourceHandle ? { label: e.sourceHandle === "true" ? "yes" : "no" } : {}),
  }));
  return { name: wf.name ?? "Untitled workflow", nodes, edges };
}

export function nextId(kind: NodeKind, nodes: FlowNode[]): string {
  const taken = new Set(nodes.map((n) => n.id));
  for (let i = 1; ; i++) {
    const id = `${kind}_${i}`;
    if (!taken.has(id)) return id;
  }
}
