import { references } from "./template.js";
import type { Workflow, WorkflowEdge, WorkflowNode } from "./types.js";

export interface ValidationIssue {
  nodeId?: string;
  edgeId?: string;
  message: string;
}

export class WorkflowValidationError extends Error {
  constructor(public readonly issues: ValidationIssue[]) {
    super(issues.map((i) => i.message).join("; "));
    this.name = "WorkflowValidationError";
  }
}

/** Every template string a node renders, so references can be checked up front. */
export function templatesOf(node: WorkflowNode): string[] {
  switch (node.type) {
    case "llm":
      return [node.data.system, node.data.prompt];
    case "tool":
      return [node.data.input];
    case "condition":
      return [node.data.value, node.data.compareTo];
    case "template":
      return [node.data.template];
    case "output":
      return [node.data.value];
    case "input":
      return [];
  }
}

/**
 * Kahn's algorithm. Returns node ids in an order where every node comes after
 * the nodes it depends on. Ties keep the order the nodes were declared in, so
 * runs are deterministic.
 */
export function topologicalOrder(nodes: WorkflowNode[], edges: WorkflowEdge[]): string[] {
  const indegree = new Map(nodes.map((n) => [n.id, 0]));
  const next = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (!indegree.has(e.source) || !indegree.has(e.target)) continue;
    indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
    next.get(e.source)!.push(e.target);
  }
  const ready = nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
  const order: string[] = [];
  while (ready.length) {
    const id = ready.shift()!;
    order.push(id);
    for (const t of next.get(id)!) {
      const d = (indegree.get(t) ?? 0) - 1;
      indegree.set(t, d);
      if (d === 0) ready.push(t);
    }
  }
  if (order.length !== nodes.length) {
    const stuck = nodes.filter((n) => !order.includes(n.id)).map((n) => n.id);
    throw new WorkflowValidationError([{ message: `cycle detected between: ${stuck.join(", ")}` }]);
  }
  return order;
}

/** Collects every problem instead of stopping at the first one, so the editor can show them all. */
export function validateWorkflow(workflow: Workflow): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const byId = new Map<string, WorkflowNode>();
  for (const node of workflow.nodes) {
    if (byId.has(node.id)) issues.push({ nodeId: node.id, message: `duplicate node id "${node.id}"` });
    byId.set(node.id, node);
  }
  const inputNames = new Set(
    workflow.nodes.flatMap((n) => (n.type === "input" ? [n.data.name] : [])),
  );

  const edgeKeys = new Set<string>();
  for (const edge of workflow.edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source) issues.push({ edgeId: edge.id, message: `edge ${edge.id} starts at unknown node "${edge.source}"` });
    if (!target) issues.push({ edgeId: edge.id, message: `edge ${edge.id} ends at unknown node "${edge.target}"` });
    if (edge.source === edge.target) issues.push({ edgeId: edge.id, message: `node "${edge.source}" is connected to itself` });
    if (target?.type === "input") issues.push({ edgeId: edge.id, message: `input node "${target.id}" cannot have incoming edges` });
    if (source?.type === "output") issues.push({ edgeId: edge.id, message: `output node "${source.id}" cannot have outgoing edges` });
    if (source?.type === "condition" && !edge.sourceHandle)
      issues.push({ edgeId: edge.id, message: `edge from condition "${source.id}" must use the true or false branch` });
    if (source && source.type !== "condition" && edge.sourceHandle)
      issues.push({ edgeId: edge.id, message: `only condition nodes have true/false branches (edge ${edge.id})` });
    const key = `${edge.source}:${edge.sourceHandle ?? ""}->${edge.target}`;
    if (edgeKeys.has(key)) issues.push({ edgeId: edge.id, message: `duplicate edge ${edge.source} -> ${edge.target}` });
    edgeKeys.add(key);
  }

  for (const node of workflow.nodes) {
    for (const ref of templatesOf(node).flatMap(references)) {
      if (!byId.has(ref) && !inputNames.has(ref)) {
        issues.push({ nodeId: node.id, message: `node "${node.id}" references unknown "{{${ref}}}"` });
      }
    }
  }

  if (!issues.length) {
    try {
      topologicalOrder(workflow.nodes, workflow.edges);
    } catch (err) {
      if (err instanceof WorkflowValidationError) issues.push(...err.issues);
      else throw err;
    }
  }
  return issues;
}
