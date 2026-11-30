import { describe, expect, it } from "vitest";
import { examples } from "../src/examples.js";
import { runToCompletion, runWorkflow } from "../src/executor.js";
import { WorkflowValidationError } from "../src/graph.js";
import { MockProvider, mockReply, type LlmProvider } from "../src/providers.js";
import type { RunEvent } from "../src/types.js";

const providers = { mock: new MockProvider(0) };
const triage = examples["support-triage"]!;

const statusOf = (events: RunEvent[]) => {
  const map: Record<string, string> = {};
  for (const e of events) {
    if (e.type === "node_end") map[e.nodeId] = "done";
    if (e.type === "node_skip") map[e.nodeId] = "skipped";
    if (e.type === "node_error") map[e.nodeId] = "error";
  }
  return map;
};

describe("runWorkflow", () => {
  it("follows the true branch of a condition and skips the other", async () => {
    const { status, outputs, events } = await runToCompletion(triage, { providers });
    expect(status).toBe("success");
    expect(Object.keys(outputs)).toEqual(["Engineering"]);
    expect(outputs.Engineering).toContain("Label: bug");
    expect(statusOf(events)).toMatchObject({ escalate: "done", out_eng: "done", reply: "skipped", out_customer: "skipped" });
  });

  it("takes the false branch when inputs change", async () => {
    const { outputs } = await runToCompletion(triage, {
      providers,
      inputs: { ticket: "Please add a dark mode, it would be a great feature." },
    });
    expect(Object.keys(outputs)).toEqual(["Customer reply"]);
  });

  it("runs the calculator example end to end without any provider", async () => {
    const { outputs } = await runToCompletion(examples["order-total"]!, { providers: {} });
    expect(outputs).toEqual({ "Free shipping message": "Total 85.995. Shipping is free." });
  });

  it("emits events in a usable order", async () => {
    const types: string[] = [];
    for await (const e of runWorkflow(examples["order-total"]!, { providers: {} })) types.push(e.type);
    expect(types[0]).toBe("run_start");
    expect(types.at(-1)).toBe("run_end");
    expect(types.filter((t) => t === "node_start").length).toBe(types.filter((t) => t === "node_end").length);
  });

  it("stops at the first failing node and reports it", async () => {
    const wf = {
      nodes: [
        { id: "a", type: "tool" as const, data: { tool: "calculator" as const, input: "1 / 0" } },
        { id: "b", type: "output" as const, data: { value: "{{a}}" } },
      ],
      edges: [{ id: "1", source: "a", target: "b" }],
    };
    const { status, events } = await runToCompletion(wf, { providers });
    expect(status).toBe("error");
    expect(events.find((e) => e.type === "node_error")).toMatchObject({ nodeId: "a", error: "division by zero" });
    expect(events.some((e) => e.type === "node_start" && e.nodeId === "b")).toBe(false);
  });

  it("retries a flaky provider before giving up", async () => {
    let calls = 0;
    const flaky: LlmProvider = {
      id: "mock",
      async complete() {
        calls++;
        if (calls === 1) throw new Error("temporary network error");
        return { text: "ok", model: "flaky" };
      },
    };
    const wf = {
      nodes: [
        { id: "ask", type: "llm" as const, data: { provider: "mock" as const, prompt: "hello" } },
        { id: "out", type: "output" as const, data: { value: "{{ask}}" } },
      ],
      edges: [{ id: "1", source: "ask", target: "out" }],
    };
    const { outputs } = await runToCompletion(wf, { providers: { mock: flaky }, retries: 1 });
    expect(calls).toBe(2);
    expect(outputs.out).toBe("ok");
  });

  it("streams LLM text as node_delta events that add up to the output", async () => {
    const { events } = await runToCompletion(triage, { providers, inputs: { ticket: "Please add a dark mode, it would be a great feature." } });
    const deltas = events.filter((e) => e.type === "node_delta" && e.nodeId === "reply");
    const end = events.find((e) => e.type === "node_end" && e.nodeId === "reply");
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.map((e) => (e.type === "node_delta" ? e.text : "")).join("")).toBe(end?.type === "node_end" ? end.output : null);

    const types = events.filter((e) => "nodeId" in e && e.nodeId === "reply").map((e) => e.type);
    expect(types[0]).toBe("node_start");
    expect(types.at(-1)).toBe("node_end");
  });

  it("marks text from a retried attempt so listeners can drop it", async () => {
    let calls = 0;
    const flaky: LlmProvider = {
      id: "mock",
      async complete(req) {
        calls++;
        req.onText?.(calls === 1 ? "half an ans" : "ok");
        if (calls === 1) throw new Error("connection reset");
        return { text: "ok", model: "flaky" };
      },
    };
    const wf = { nodes: [{ id: "ask", type: "llm" as const, data: { provider: "mock" as const, prompt: "hi" } }], edges: [] };
    const { events } = await runToCompletion(wf, { providers: { mock: flaky }, retries: 1 });
    const deltas = events.flatMap((e) => (e.type === "node_delta" ? [[e.attempt, e.text]] : []));
    expect(deltas).toEqual([
      [0, "half an ans"],
      [1, "ok"],
    ]);
  });

  it("explains a missing Claude key instead of crashing", async () => {
    const wf = { nodes: [{ id: "ask", type: "llm" as const, data: { provider: "claude" as const, prompt: "hi" } }], edges: [] };
    const { status, events } = await runToCompletion(wf, { providers, retries: 0 });
    expect(status).toBe("error");
    expect(events.find((e) => e.type === "node_error")).toMatchObject({ error: expect.stringContaining("ANTHROPIC_API_KEY") });
  });

  it("can be stopped mid-run", async () => {
    const controller = new AbortController();
    const slow = new MockProvider(200);
    const seen: RunEvent[] = [];
    for await (const e of runWorkflow(triage, { providers: { mock: slow }, signal: controller.signal })) {
      seen.push(e);
      if (e.type === "node_start" && e.nodeId === "classify") controller.abort();
    }
    expect(seen.at(-1)).toMatchObject({ type: "run_end", status: "aborted" });
  });

  it("rejects invalid workflows before running anything", async () => {
    const wf = { nodes: [{ id: "x", type: "output" as const, data: { value: "{{ghost}}" } }], edges: [] };
    await expect(runToCompletion(wf, { providers })).rejects.toBeInstanceOf(WorkflowValidationError);
  });
});

describe("mockReply", () => {
  it("classifies using the options line", () => {
    expect(mockReply("Label it.\nOptions: bug, billing, other\n\nI was charged twice on my billing page")).toBe("billing");
    expect(mockReply("Options: yes, no\n\nnothing matches")).toBe("yes");
  });
  it("summarizes the text after the instruction", () => {
    expect(mockReply("Summarize this.\n\nOne. Two. Three.")).toBe("One. Two.");
  });
});

describe("mockReply for reply prompts", () => {
  it("writes a short customer reply that quotes the message", () => {
    const text = mockReply("Write a short, friendly reply to this customer.\n\nCould you add dark mode? Thanks!");
    expect(text).toContain('You wrote: "Could you add dark mode?"');
    expect(text).toMatch(/^Hi, thanks for reaching out\./);
  });
});
