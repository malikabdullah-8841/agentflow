import { describe, expect, it } from "vitest";
import { examples } from "../src/examples.js";
import { topologicalOrder, validateWorkflow } from "../src/graph.js";
import { WorkflowSchema, type WorkflowInput } from "../src/types.js";

const parse = (w: WorkflowInput) => WorkflowSchema.parse(w);

describe("validateWorkflow", () => {
  it("accepts every bundled example", () => {
    for (const [key, wf] of Object.entries(examples)) {
      expect(validateWorkflow(parse(wf)), key).toEqual([]);
    }
  });

  it("finds cycles", () => {
    const wf = parse({
      nodes: [
        { id: "a", type: "template", data: { template: "x" } },
        { id: "b", type: "template", data: { template: "y" } },
      ],
      edges: [
        { id: "1", source: "a", target: "b" },
        { id: "2", source: "b", target: "a" },
      ],
    });
    expect(validateWorkflow(wf).map((i) => i.message)).toEqual(["cycle detected between: a, b"]);
  });

  it("reports broken edges, branch misuse and unknown references together", () => {
    const wf = parse({
      nodes: [
        { id: "in", type: "input", data: { name: "q" } },
        { id: "check", type: "condition", data: { value: "{{q}}", operator: "not_empty" } },
        { id: "out", type: "output", data: { value: "{{nope}}" } },
      ],
      edges: [
        { id: "1", source: "in", target: "check", sourceHandle: "true" },
        { id: "2", source: "check", target: "out" },
        { id: "3", source: "out", target: "ghost" },
      ],
    });
    const messages = validateWorkflow(wf).map((i) => i.message);
    expect(messages).toContain("only condition nodes have true/false branches (edge 1)");
    expect(messages).toContain("edge from condition \"check\" must use the true or false branch");
    expect(messages).toContain('edge 3 ends at unknown node "ghost"');
    expect(messages).toContain('output node "out" cannot have outgoing edges');
    expect(messages).toContain('node "out" references unknown "{{nope}}"');
  });
});

describe("topologicalOrder", () => {
  it("puts dependencies first and keeps declaration order for ties", () => {
    const wf = parse(examples["order-total"]!);
    const order = topologicalOrder(wf.nodes, wf.edges);
    expect(order.slice(0, 3)).toEqual(["qty", "price", "total"]);
    expect(order.indexOf("big")).toBeLessThan(order.indexOf("msg_big"));
  });
});
