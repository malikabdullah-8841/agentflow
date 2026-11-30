import { z } from "zod";

/** Where a node sits on the canvas. The engine ignores it; the editor uses it. */
const Position = z.object({ x: z.number(), y: z.number() });

const base = {
  id: z
    .string()
    .min(1)
    .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/, "ids start with a letter and use letters, numbers, _ or -"),
  label: z.string().optional(),
  position: Position.optional(),
};

export const InputNodeSchema = z.object({
  ...base,
  type: z.literal("input"),
  data: z.object({
    /** Lets templates use {{name}} as well as {{id}}. */
    name: z.string().default("input"),
    defaultValue: z.string().default(""),
  }),
});

export const LlmNodeSchema = z.object({
  ...base,
  type: z.literal("llm"),
  data: z.object({
    provider: z.enum(["claude", "mock"]).default("mock"),
    model: z.string().optional(),
    system: z.string().default(""),
    prompt: z.string().min(1, "prompt is required"),
    effort: z.enum(["low", "medium", "high"]).default("medium"),
    maxTokens: z.number().int().positive().max(64000).default(2048),
  }),
});

export const ToolNodeSchema = z.object({
  ...base,
  type: z.literal("tool"),
  data: z.object({
    tool: z.enum(["http_get", "calculator", "json_pick"]),
    /** Template rendered before the tool runs: a URL, an expression or a JSON string. */
    input: z.string().min(1, "tool input is required"),
    /** Only for json_pick, e.g. "items.0.title". */
    path: z.string().optional(),
  }),
});

export const ConditionNodeSchema = z.object({
  ...base,
  type: z.literal("condition"),
  data: z.object({
    value: z.string().min(1),
    operator: z.enum(["contains", "equals", "matches", "not_empty"]).default("contains"),
    compareTo: z.string().default(""),
    caseSensitive: z.boolean().default(false),
  }),
});

export const TemplateNodeSchema = z.object({
  ...base,
  type: z.literal("template"),
  data: z.object({ template: z.string() }),
});

export const OutputNodeSchema = z.object({
  ...base,
  type: z.literal("output"),
  data: z.object({ value: z.string() }),
});

export const WorkflowNodeSchema = z.discriminatedUnion("type", [
  InputNodeSchema,
  LlmNodeSchema,
  ToolNodeSchema,
  ConditionNodeSchema,
  TemplateNodeSchema,
  OutputNodeSchema,
]);

export const EdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  /** Set on edges leaving a condition node: which branch the edge belongs to. */
  sourceHandle: z.enum(["true", "false"]).nullish(),
});

export const WorkflowSchema = z.object({
  name: z.string().default("Untitled workflow"),
  description: z.string().optional(),
  nodes: z.array(WorkflowNodeSchema).min(1, "a workflow needs at least one node"),
  edges: z.array(EdgeSchema).default([]),
});

export type NodeKind = z.infer<typeof WorkflowNodeSchema>["type"];
export type WorkflowNode = z.infer<typeof WorkflowNodeSchema>;
export type WorkflowEdge = z.infer<typeof EdgeSchema>;
export type Workflow = z.infer<typeof WorkflowSchema>;
/** What callers may send: defaults not filled in yet. */
export type WorkflowInput = z.input<typeof WorkflowSchema>;

export type NodeStatus = "idle" | "running" | "done" | "skipped" | "error";

export type RunEvent =
  | { type: "run_start"; runId: string; order: string[]; at: number }
  | { type: "node_start"; nodeId: string; at: number }
  /**
   * Text an LLM node has produced so far, sent as it arrives. `attempt` starts at 0 and goes up
   * when the node is retried, so a listener knows to throw away text from the failed attempt.
   */
  | { type: "node_delta"; nodeId: string; text: string; attempt: number }
  | { type: "node_end"; nodeId: string; output: unknown; ms: number; meta?: Record<string, unknown> }
  | { type: "node_skip"; nodeId: string; reason: string }
  | { type: "node_error"; nodeId: string; error: string; ms: number }
  | {
      type: "run_end";
      status: "success" | "error" | "aborted";
      outputs: Record<string, unknown>;
      ms: number;
    };
