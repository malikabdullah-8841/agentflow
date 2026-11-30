import { topologicalOrder, validateWorkflow, WorkflowValidationError } from "./graph.js";
import { RefusalError, sleep, type LlmProvider, type ProviderId } from "./providers.js";
import { render, stringify } from "./template.js";
import { calculate, httpGet, jsonPick, ToolError } from "./tools.js";
import {
  WorkflowSchema,
  type RunEvent,
  type Workflow,
  type WorkflowEdge,
  type WorkflowInput,
  type WorkflowNode,
} from "./types.js";

export interface RunOptions {
  /** Values for input nodes, keyed by node id or input name. Missing ones use the node's default. */
  inputs?: Record<string, string>;
  providers: Partial<Record<ProviderId, LlmProvider>>;
  signal?: AbortSignal;
  /** Per-node time limit. LLM calls can be slow, so the default is generous. */
  nodeTimeoutMs?: number;
  /** Extra attempts for transient failures (network tools, mock or custom providers). */
  retries?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

interface NodeResult {
  output: unknown;
  meta?: Record<string, unknown>;
}

const RETRYABLE_KINDS = new Set(["llm", "tool"]);

/**
 * Runs a workflow and streams what happens as events.
 *
 * Nodes run in topological order. A node runs when at least one incoming edge
 * is active; edges leaving a condition are active only on the branch that
 * matched, so the other branch is skipped. The run stops at the first error.
 */
export async function* runWorkflow(input: WorkflowInput | Workflow, options: RunOptions): AsyncGenerator<RunEvent> {
  const now = options.now ?? Date.now;
  const started = now();
  const workflow = WorkflowSchema.parse(input);
  const issues = validateWorkflow(workflow);
  if (issues.length) throw new WorkflowValidationError(issues);

  const order = topologicalOrder(workflow.nodes, workflow.edges);
  const nodes = new Map(workflow.nodes.map((n) => [n.id, n]));
  const incoming = groupBy(workflow.edges, (e) => e.target);
  const outgoing = groupBy(workflow.edges, (e) => e.source);
  const activeEdges = new Set<string>();
  const context: Record<string, unknown> = {};
  const outputs: Record<string, unknown> = {};

  yield { type: "run_start", runId: randomId(), order, at: started };

  for (const id of order) {
    const node = nodes.get(id)!;
    if (options.signal?.aborted) {
      yield { type: "run_end", status: "aborted", outputs, ms: now() - started };
      return;
    }

    const inEdges = incoming.get(id) ?? [];
    if (inEdges.length && !inEdges.some((e) => activeEdges.has(e.id))) {
      yield { type: "node_skip", nodeId: id, reason: "no active incoming branch" };
      continue;
    }

    yield { type: "node_start", nodeId: id, at: now() };
    const t0 = now();
    try {
      // LLM text arrives through a callback while the node is still running. Queue it and
      // hand it out as node_delta events until the node settles.
      const pending: RunEvent[] = [];
      let wake: (() => void) | undefined;
      let settled = false;
      const task = withRetries(
        (attempt) =>
          runNode(node, context, options, (text) => {
            pending.push({ type: "node_delta", nodeId: id, text, attempt });
            wake?.();
          }),
        RETRYABLE_KINDS.has(node.type) ? (options.retries ?? 1) : 0,
        options.signal,
      );
      const done = () => {
        settled = true;
        wake?.();
      };
      task.then(done, done);
      while (!settled || pending.length) {
        if (pending.length) {
          yield pending.shift()!;
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
          if (settled || pending.length) resolve();
        });
        wake = undefined;
      }
      const result = await task;
      context[id] = result.output;
      if (node.type === "input") context[node.data.name] = result.output;
      if (node.type === "output") outputs[node.label || node.id] = result.output;

      for (const edge of outgoing.get(id) ?? []) {
        const branchOk = node.type !== "condition" || edge.sourceHandle === String(result.output);
        if (branchOk) activeEdges.add(edge.id);
      }
      yield { type: "node_end", nodeId: id, output: result.output, ms: now() - t0, ...(result.meta ? { meta: result.meta } : {}) };
    } catch (err) {
      if (options.signal?.aborted) {
        yield { type: "node_error", nodeId: id, error: "run was stopped", ms: now() - t0 };
        yield { type: "run_end", status: "aborted", outputs, ms: now() - started };
        return;
      }
      yield { type: "node_error", nodeId: id, error: errorMessage(err), ms: now() - t0 };
      yield { type: "run_end", status: "error", outputs, ms: now() - started };
      return;
    }
  }

  yield { type: "run_end", status: "success", outputs, ms: now() - started };
}

/** Convenience wrapper for callers that only want the final result. */
export async function runToCompletion(input: WorkflowInput | Workflow, options: RunOptions) {
  const events: RunEvent[] = [];
  for await (const event of runWorkflow(input, options)) events.push(event);
  const end = events.at(-1);
  if (!end || end.type !== "run_end") throw new Error("run ended without a run_end event");
  return { status: end.status, outputs: end.outputs, events };
}

async function runNode(
  node: WorkflowNode,
  ctx: Record<string, unknown>,
  opts: RunOptions,
  onText: (text: string) => void,
): Promise<NodeResult> {
  const signal = nodeSignal(opts.signal, opts.nodeTimeoutMs ?? 90_000);
  switch (node.type) {
    case "input": {
      const value = opts.inputs?.[node.id] ?? opts.inputs?.[node.data.name] ?? node.data.defaultValue;
      return { output: value };
    }
    case "llm": {
      const provider = opts.providers[node.data.provider];
      if (!provider) {
        throw new Error(
          node.data.provider === "claude"
            ? "Claude is not configured on the server (set ANTHROPIC_API_KEY) - switch this node to the mock provider to try it offline"
            : `provider "${node.data.provider}" is not available`,
        );
      }
      const result = await provider.complete({
        system: render(node.data.system, ctx) || undefined,
        prompt: render(node.data.prompt, ctx),
        model: node.data.model,
        effort: node.data.effort,
        maxTokens: node.data.maxTokens,
        signal,
        onText,
      });
      return {
        output: result.text,
        meta: { model: result.model, inputTokens: result.inputTokens, outputTokens: result.outputTokens },
      };
    }
    case "tool": {
      const rendered = render(node.data.input, ctx);
      switch (node.data.tool) {
        case "calculator":
          return { output: calculate(rendered) };
        case "json_pick":
          return { output: jsonPick(rendered, node.data.path) };
        case "http_get": {
          const page = await httpGet(rendered, { signal, fetchImpl: opts.fetchImpl });
          return { output: page, meta: { status: page.status, truncated: page.truncated } };
        }
      }
      throw new Error("unknown tool");
    }
    case "condition": {
      const value = render(node.data.value, ctx);
      const compareTo = render(node.data.compareTo, ctx);
      const a = node.data.caseSensitive ? value : value.toLowerCase();
      const b = node.data.caseSensitive ? compareTo : compareTo.toLowerCase();
      let matched: boolean;
      switch (node.data.operator) {
        case "contains":
          matched = a.includes(b);
          break;
        case "equals":
          matched = a.trim() === b.trim();
          break;
        case "matches":
          try {
            matched = new RegExp(compareTo, node.data.caseSensitive ? "" : "i").test(value);
          } catch {
            throw new Error(`invalid regular expression: ${compareTo}`);
          }
          break;
        case "not_empty":
          matched = value.trim().length > 0;
          break;
      }
      return { output: matched, meta: { value } };
    }
    case "template":
      return { output: render(node.data.template, ctx) };
    case "output":
      return { output: render(node.data.value, ctx) };
  }
}

async function withRetries<T>(fn: (attempt: number) => Promise<T>, retries: number, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      const permanent = err instanceof ToolError || err instanceof RefusalError || signal?.aborted;
      if (permanent || attempt >= retries) throw err;
      await sleep(250 * 2 ** attempt, signal);
    }
  }
}

function nodeSignal(parent: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

function groupBy(edges: WorkflowEdge[], key: (e: WorkflowEdge) => string): Map<string, WorkflowEdge[]> {
  const map = new Map<string, WorkflowEdge[]>();
  for (const e of edges) map.set(key(e), [...(map.get(key(e)) ?? []), e]);
  return map;
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError") return "node timed out";
    return err.message;
  }
  return stringify(err);
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}
